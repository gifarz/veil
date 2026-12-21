# Veil — Confidential Batch-Odds Prediction Markets on BNB Chain

> **Zama Track — Confidential Onchain Finance** (BNB Privacy Hackathon)  
> Built on **BNB Smart Chain Testnet (Chain ID 97)** using **Zama FHEVM**, **OpenZeppelin ERC-7984**, and **Chainlink BNB/USD**.

**One-liner:** Prediction markets with **K-anonymous batch-decrypted odds** where nobody can see which side any wallet chose, how much they staked, or what they got paid — even after settlement.

---

## Why Standard On-Chain Prediction Markets Leak

- **Public escrow markets** expose every whale's direction, stake size, entry timing, and PnL in real time — enabling copy-trading, front-running, and targeted exit liquidity.
- **Commit-reveal schemes** force users into a second reveal tx and eventually dump every individual position onto the public ledger.
- **Naive FHE markets** still suffer from three subtle exploits:
  1. **Odds-diff leak:** decrypting `yesPool`/`noPool` after every trade reveals the trader's exact side and size from `ΔyesPool`/`ΔnoPool`.
  2. **Silent zero-transfer exploit:** ERC-7984 transfers never revert on insufficient balance (they transfer encrypted `0`). Crediting raw user input lets a `0 cUSDC` attacker steal the pool.
  3. **Selector / `SSTORE` side-channel leak:** exposing `betYes()`/`betNo()` or conditionally writing only one pool leaks bet direction even when amounts are encrypted.

Veil eliminates all three by design.

---

## Architecture & Lifecycle

```mermaid
flowchart LR
    A["USDCMock (ERC-20)"] -->|"approve + wrap (1:1)"| B["cUSDCMock (ERC-7984)"]
    B -->|"setOperator + confidentialTransferFrom"| C["VeilMarket.sol"]
    U["User Browser (@zama-fhe/sdk)"] -->|"encIsYes + encAmount + inputProof"| C
    C -->|"FHE.select -> update ALL 4 ciphertexts"| P["Encrypted Pools & User Stakes"]
    P -->|"K >= minBatchSize & outside tailBuffer"| S["Frozen Snapshot Handles"]
    S -->|"makePubliclyDecryptable -> KMS -> checkSignatures"| O["Verified Batch Odds Snapshot"]
    P -->|"Chainlink BNB/USD or Arbiter"| R["Frozen Settlement Handles"]
    R -->|"KMS proof -> euint128 mul/div"| W["Confidential Claim (cUSDC)"]
```

---

## What Stays Private vs. What Is Public

| Data | Visibility | Mechanism |
|---|---|---|
| Market question, expiry, resolver, oracle | Public | On-chain metadata |
| Caller wallet address (`placeBet` / `claim`) | Public | Standard EVM tx sender (pair with Nym mixnet for RPC IP privacy) |
| Bet direction (YES vs. NO) per wallet | **Encrypted forever** | Single `placeBet(id, encIsYes, encAmount, inputProof)` + symmetric `SSTORE` |
| Bet stake amount per wallet | **Encrypted forever** | `euint64` ciphertext handle; ERC-7984 `transferred` credit only |
| Live odds inside a batch | **Batch-sealed** | Only decrypts after `betsSinceSnapshot >= minBatchSize` (`>= 3`) outside `tailBuffer` |
| Payouts, refunds & losing positions | **Encrypted forever** | `euint128`-widened math on ciphertext; losers receive encrypted `0` |
| Aggregate YES/NO pool totals | Public at snapshot / settlement | Frozen handles verified with `FHE.checkSignatures` |

---

## Security & Cryptographic Invariants

1. **Zero-Leak Dual Encryption:** Single `placeBet` entrypoint always updates `yesPool`, `noPool`, `pos.yesStake`, and `pos.noStake` using `FHE.select` and refreshes ACL permissions (`FHE.allowThis` / `FHE.allow`).
2. **ERC-7984 Actual-Transferred Defense:** Credits strictly the `euint64` returned by `bettingToken.confidentialTransferFrom(...)`, neutralizing the silent zero-transfer exploit.
3. **K-Anonymous Batch-Decrypted Odds:** Frozen `snapshotYesHandle`/`snapshotNoHandle` decouple KMS decryption from ongoing betting. `minBatchSize >= 3` and pre-deadline `tailBuffer` prevent isolating single trades.
4. **Overflow-Safe Proportional Payouts:** Widens `euint64` stakes to `euint128` before dividing by the verified plaintext `winningPool` — mathematically impossible to overflow `euint128` for any `uint64` stakes, and floor division guarantees solvency.
5. **Zero-Winner & Emergency Timeout Refunds:** If `winningPool == 0` or the market is cancelled (by resolver anytime while Open, or permissionlessly after `resolutionTime + 7 days`), every bettor recovers `yesStake + noStake` privately.
6. **Verified HCU Efficiency (Local FHEVM Mock):**
   - `placeBet`: **1,344,096 HCU**
   - `claim`: **3,497,128 HCU**

---

## Live Verified BSC Testnet (Chain ID 97) Addresses

All addresses below were probed live on BSC Testnet (block `149773308`):

| Contract | Address | Notes |
|---|---|---|
| `USDCMock` | `0xf468c93b4f9c5fc72698d0674b7c5c61ced124dc` | 6 decimals, symbol `USDCMock` |
| `cUSDCMock` (ERC-7984) | `0xbD875FBC6048461f703691793049Da082CeF9e78` | 6 decimals, 1:1 wrapper (`rate = 1`) |
| Wrappers Registry | `0x84c5B9669b1BA109D31096c64AFEF1473Ac4Db43` | Deployed (176B proxy) |
| Chainlink `BNB / USD` | `0x2514895c72f50D8bd4B4F9b1110F0D6bD2c97526` | 8 decimals, live feed |
| Zama `ACL` | `0x9Adac873Ae2f737AF011f0778305Cff0B220ac36` | Chain 97 host contract |
| Zama `Coprocessor` | `0x24f6bBCd97E2FE90E43cb9C32B89A9828d8Ece08` | Chain 97 host contract |
| Zama `KMSVerifier` | `0x1F7CAD0c05fDED5F988683AdfDB4F242b310cdcB` | Chain 97 host contract |
| `VeilMarket` | `0x7a689E6C55Dd83c1f43B60bE05f96E5F253b07D5` | Live on BSC Testnet ([tx `0x820f…2a2b`](https://testnet.bscscan.com/tx/0x820f775c5cac792a9ee5b3a31b4856e5a437e7eceb83f5c92b6297ce0ea02a2b)) |

---

## Quickstart

### 1. Contracts & FHE Test Suite

```bash
cd veil-markets/contracts
npm install
npx hardhat compile
npx hardhat test
```

Test coverage (`5 passing`):
- Full happy path: K-anonymous batch odds snapshot, concurrent bet while snapshot decrypts, ACL isolation (snooping denied), settlement, private claims, double-claim revert.
- ERC-7984 silent zero-transfer exploit blocked (10 cUSDC attacker attempting 1,000,000 cUSDC fake bet).
- K-anonymity batch threshold, `tailBuffer` enforcement, and tampered KMS signature rejection.
- Chainlink price-feed resolution with 50M cUSDC stakes (proving zero `euint64` overflow via `euint128`).
- Zero-winner refund and emergency timeout cancellation refund.

### 2. Probe Live BSC Testnet Contracts

```bash
cd veil-markets/contracts
npx ts-node scripts/verify-bsc-testnet.ts
```

### 3. Deploy `VeilMarket` to BSC Testnet (Chain ID 97)

```bash
cd veil-markets/contracts
cp .env.example .env
# Fill DEPLOYER_PRIVATE_KEY (funded with testnet tBNB)
npm run deploy:bsc
```

### 4. Launch Web App

```bash
cd veil-markets/web
npm install
npm run dev
```

When `VITE_VEIL_MARKET_ADDRESS` is empty, the app runs in **Interactive FHE Simulator Mode** mirroring `VeilMarket.sol` line-for-line so reviewers can step through minting, wrapping, zero-leak betting, K-anonymous batch snapshots, oracle settlement, EIP-712 handle decryption, and silent zero-transfer protection immediately. Once `npm run deploy:bsc` populates `web/src/config/deployments.json`, live Chain 97 mode activates automatically.

---

## Threat Model & Known Limitations

- **Resolver trust:** `ManualArbiter` markets trust the configured `resolver` address; `ChainlinkAboveOrEqual` markets resolve permissionlessly against Chainlink `BNB/USD` (`0x2514…7526`). All unresolved markets can be cancelled permissionlessly after `resolutionTime + 7 days`.
- **Network metadata:** FHE hides on-chain state, not the user's IP-to-wallet link at the RPC provider. Future enhancement: route RPC/relayer traffic through Nym mixnet.
- **Timing / participation graph:** Which wallets participated and when is still visible on-chain; K-anonymous batches (`minBatchSize >= 3`) prevent isolating any single trade's side/size from pool deltas.
- **Small-batch collusion:** If `K - 1` bettors in a batch collude, they can infer the remaining bettor's net contribution. Higher `minBatchSize` (e.g. `5–10`) mitigates this on active mainnet markets.
- **Status:** Hackathon MVP — unaudited. Do not use with real mainnet funds without a full cryptographic and Solidity audit.
