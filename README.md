# Veil — Confidential Multi-Outcome Batch-Odds Prediction Markets on BNB Chain

> **Zama Track — Confidential Onchain Finance** (BNB Privacy Hackathon)  
> **Live App:** https://veil-markets.pages.dev  
> **BNB Smart Chain Testnet (Chain ID 97)** • **Zama FHEVM** • **OpenZeppelin ERC-7984** • **Chainlink BNB/USD**

**One-liner:** Binary and **multi-outcome (2–8 options)** prediction markets with **K-anonymous batch-decrypted odds** where nobody can see which option any wallet picked, how much they staked, or what they got paid — even after settlement.

---

## Why Standard On-Chain Prediction Markets Leak

- **Public escrow markets** expose every whale's choice, stake size, entry timing, and PnL in real time — enabling copy-trading, front-running, and targeted exit liquidity.
- **Commit-reveal schemes** force users into a second reveal tx and eventually dump every individual position onto the public ledger.
- **Naive FHE markets** still suffer from three subtle exploits:
  1. **Odds-diff leak:** decrypting pools after every trade reveals the trader's exact choice and size from `Δpool`.
  2. **Silent zero-transfer exploit:** ERC-7984 transfers never revert on insufficient balance (they transfer encrypted `0`). Crediting raw user input lets a `0 cUSDC` attacker steal the pool.
  3. **Selector / `SSTORE` side-channel leak:** exposing `betYes()`/`betNo()` or conditionally writing only one pool leaks bet direction even when amounts are encrypted.

Veil eliminates all three by design — across both **binary** and **2–8 option multi-outcome** markets.

---

## Architecture & Lifecycle (`VeilMarketV2`)

```mermaid
flowchart LR
    A["USDCMock (ERC-20)"] -->|"approve + wrap (1:1)"| B["cUSDCMock (ERC-7984)"]
    B -->|"setOperator + confidentialTransferFrom"| C["VeilMarketV2.sol"]
    U["User Browser (@zama-fhe/sdk)"] -->|"encOutcomeIndex (euint8) + encAmount (euint64) + proof"| C
    C -->|"Symmetric loop: update ALL N pools & stakes"| P["Encrypted Outcome Pools (2–8)"]
    P -->|"K >= minBatchSize & outside tailBuffer"| S["Frozen Snapshot Handle Array"]
    S -->|"makePubliclyDecryptable -> KMS -> checkSignatures"| O["Verified Batch Odds Breakdown"]
    P -->|"Chainlink Brackets or Arbiter"| R["Frozen Settlement Handle Array"]
    R -->|"KMS proof -> euint128 mul/div"| W["Confidential Claim (cUSDC)"]
```

---

## What Stays Private vs. What Is Public

| Data | Visibility | Mechanism |
|---|---|---|
| Market question, outcome labels, expiry, oracle feed | Public | On-chain metadata |
| Caller wallet address (`placeBet` / `claim`) | Public | Standard EVM tx sender (pair with Nym mixnet for RPC IP privacy) |
| Chosen outcome index (`0..N-1`) per wallet | **Encrypted forever** | Single `placeBet(id, encOutcomeIndex, encAmount, inputProof)` + symmetric `FHE.select` loop over all `N` slots |
| Bet stake amount per wallet | **Encrypted forever** | `euint64` ciphertext handle; ERC-7984 `transferred` credit only |
| Live odds inside a batch | **Batch-sealed** | Only decrypts after `betsSinceSnapshot >= minBatchSize` (`>= 3`) outside `tailBuffer` |
| Payouts, refunds & losing positions | **Encrypted forever** | `euint128`-widened math on ciphertext; losers receive encrypted `0` |
| Aggregate pool totals per option | Public at snapshot / settlement | Frozen handle arrays verified with `FHE.checkSignatures` |

---

## Security & Cryptographic Invariants

1. **Zero-Leak Symmetric Multi-Outcome Loop:** Single `placeBet` entrypoint loops over all `N` options (`2 <= N <= 8`), unconditionally updating every pool and every user stake slot via `FHE.eq(outcomeIndex, i)` + `FHE.select`.
2. **Out-of-Range Encrypted Index Guard:** If a caller supplies an encrypted `outcomeIndex >= N`, `safeRequested` evaluates to encrypted `0` before `confidentialTransferFrom` — zero funds ever leave the wallet or get trapped.
3. **ERC-7984 Actual-Transferred Defense:** Credits strictly the `euint64` returned by `bettingToken.confidentialTransferFrom(...)`, neutralizing the silent zero-transfer exploit.
4. **K-Anonymous Batch-Decrypted Odds:** Frozen `snapshotHandles[]` decouple KMS decryption from ongoing betting. `minBatchSize >= 3` and pre-deadline `tailBuffer` prevent isolating single trades.
5. **Trustless Chainlink Range Brackets:** `ChainlinkBrackets` resolves multi-outcome price ranges against strictly ascending `upperBounds` (`len == N - 1`) permissionlessly on-chain.
6. **Overflow-Safe Proportional Payouts & Refunds:** Widens `euint64` stakes to `euint128` before dividing by the verified plaintext `winningPool`. Zero-winner or cancelled markets (including permissionless cancel after `resolutionTime + 7 days`) refund the encrypted sum of all user outcome stakes privately.

### Measured HCU Efficiency (Local FHEVM Mock, 9/9 Tests Passing)

| Operation | Measured HCU | Share of 20M HCU Limit |
|---|---:|---:|
| `VeilMarket` v1 binary `placeBet` | **1,344,096** | ~6.7% |
| `VeilMarketV2` 4-outcome `placeBet` | **2,429,096** | ~12.1% |
| `VeilMarketV2` 8-outcome `placeBet` | **4,165,096** | ~20.8% |
| `claim` (v1 & v2, constant O(1)) | **3,497,128** | ~17.5% |

---

## Live Verified BSC Testnet (Chain ID 97) Addresses

| Contract | Address | Notes |
|---|---|---|
| **`VeilMarketV2` (Active)** | [`0xAe0D080d60D3e28AC03118ad609855996F555072`](https://testnet.bscscan.com/address/0xAe0D080d60D3e28AC03118ad609855996F555072) | Multi-outcome 2–8 options + Chainlink brackets ([tx `0xd990…f402`](https://testnet.bscscan.com/tx/0xd990586850352923e67fbcf708a359d306436f9a938811f08e5e0f60edd7f402)) |
| `VeilMarket` v1 (Legacy) | [`0x7a689E6C55Dd83c1f43B60bE05f96E5F253b07D5`](https://testnet.bscscan.com/address/0x7a689E6C55Dd83c1f43B60bE05f96E5F253b07D5) | Binary YES/NO reference deployment |
| `USDCMock` | [`0xf468c93b4f9c5fc72698d0674b7c5c61ced124dc`](https://testnet.bscscan.com/address/0xf468c93b4f9c5fc72698d0674b7c5c61ced124dc) | 6 decimals, open faucet `mint(address,uint256)` |
| `cUSDCMock` (ERC-7984) | [`0xbD875FBC6048461f703691793049Da082CeF9e78`](https://testnet.bscscan.com/address/0xbD875FBC6048461f703691793049Da082CeF9e78) | 6 decimals, 1:1 wrapper (`rate = 1`) |
| Wrappers Registry | [`0x84c5B9669b1BA109D31096c64AFEF1473Ac4Db43`](https://testnet.bscscan.com/address/0x84c5B9669b1BA109D31096c64AFEF1473Ac4Db43) | Deployed proxy |
| Chainlink `BNB / USD` | [`0x2514895c72f50D8bd4B4F9b1110F0D6bD2c97526`](https://testnet.bscscan.com/address/0x2514895c72f50D8bd4B4F9b1110F0D6bD2c97526) | 8 decimals, live feed |
| Zama `ACL` | [`0x9Adac873Ae2f737AF011f0778305Cff0B220ac36`](https://testnet.bscscan.com/address/0x9Adac873Ae2f737AF011f0778305Cff0B220ac36) | Chain 97 host contract |
| Zama `Coprocessor` | [`0x24f6bBCd97E2FE90E43cb9C32B89A9828d8Ece08`](https://testnet.bscscan.com/address/0x24f6bBCd97E2FE90E43cb9C32B89A9828d8Ece08) | Chain 97 host contract |
| Zama `KMSVerifier` | [`0x1F7CAD0c05fDED5F988683AdfDB4F242b310cdcB`](https://testnet.bscscan.com/address/0x1F7CAD0c05fDED5F988683AdfDB4F242b310cdcB) | Chain 97 host contract |

### Seeded Live Markets on `VeilMarketV2`

- **#0** *(4-outcome Chainlink Bracket, 33d)* — *"Where will BNB/USD close at settlement?"* (`Under $400`, `$400 to $450`, `$450 to $500`, `$500 or above`)
- **#1** *(Binary Chainlink, 33d)* — *"Will BNB/USD trade at or above $450.00 at settlement?"* (`NO`, `YES`)
- **#2** *(4-outcome Manual Arbiter, 33d)* — *"Which track leads BNB Privacy Hackathon submissions?"* (`Zama FHE`, `Nym Mixnet`, `AnomaPay`, `Hinkal`)
- **#3** *(Quick Demo 3-outcome Chainlink Bracket, 20m, zero tail buffer)* — *"Quick Demo: BNB/USD price bracket at close?"*

---

## Multi-Page Web App (`veil-markets/web`)

Monochrome Black & White interface with a 60fps 3D dotted particle globe hero, crisp vector token marks (`BNB`, `Chainlink`, `cUSDC`, `Zama FHE`), and dedicated hash-routed pages:

- **`#/`** — Hero showcase with animated 3D particle globe & page portal strip
- **`#/markets`** — Explorer with `All / Open / Multi outcome / Settled` filters, search, live odds bars, and K-batch indicators
- **`#/markets/:id`** — Focused trading terminal with clickable outcome rows, sticky `euint8` Order Ticket, 4-step FHE progress indicator, 1-click batch odds reveal, and Chainlink/arbiter settlement
- **`#/shield`** — Dedicated ERC-20 → ERC-7984 `cUSDCMock` wrapper (faucet, wrap presets, operator approval, EIP-712 balance reveal)
- **`#/portfolio`** — Encrypted per-outcome handle cards, local EIP-712 reveal, and confidential payout claim
- **`#/create`** — Binary or 2–8 option multi-outcome market builder with ascending Chainlink bracket cutoffs and live card preview
- **`#/privacy`** — BscScan visibility matrix, 4 hardened invariants, verified Chain 97 contract links, session activity log, and FAQ

---

## Quickstart

### 1. Contracts & FHE Test Suite

```bash
cd contracts
npm install
npx hardhat compile
npx hardhat test
```

### 2. Deploy `VeilMarketV2` to BSC Testnet (Chain ID 97)

```bash
cd contracts
cp .env.example .env
# Add DEPLOYER_PRIVATE_KEY funded with tBNB
npx ts-node scripts/deploy-v2-bsc-direct.ts
```

### 3. Run or Build Web App

```bash
cd web
npm install
npm run dev      # local Vite server
npm run build    # production build (includes COOP/COEP _headers for Zama WASM)
```

### 4. Deploy to Cloudflare Pages

```bash
cd web
npm run build
npx wrangler pages deploy dist --project-name=veil-markets --branch=main
```

---

## Threat Model & Known Limitations

- **Resolver trust:** `ManualArbiter` markets trust the configured `resolver` address; `ChainlinkBrackets` markets resolve permissionlessly against Chainlink `BNB/USD`. All unresolved markets can be cancelled permissionlessly after `resolutionTime + 7 days`.
- **Network metadata:** FHE hides on-chain state, not the user's IP-to-wallet link at the RPC provider. Future enhancement: route RPC/relayer traffic through Nym mixnet.
- **Small-batch collusion:** If `K - 1` bettors in a batch collude, they can infer the remaining bettor's net contribution. Higher `minBatchSize` (e.g. `5–10`) mitigates this on active mainnet markets.
- **Status:** Hackathon testnet prototype — unaudited. Do not use with real mainnet funds without a full cryptographic and Solidity audit.
