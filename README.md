# Veil — Confidential Multi-Outcome Batch-Odds Prediction Markets on BNB Chain

[![CI](https://github.com/gifarz/veil/actions/workflows/contracts.yml/badge.svg)](https://github.com/gifarz/veil/actions/workflows/contracts.yml)
[![License: BSD-3-Clause-Clear](https://img.shields.io/badge/License-BSD--3--Clause--Clear-blue.svg)](LICENSE)

> **Zama Track — Confidential Onchain Finance** (BNB Privacy Hackathon)  
> **Live App:** https://veil-markets.pages.dev  
> **BNB Smart Chain Testnet (Chain ID 97)** • **Zama FHEVM** • **OpenZeppelin ERC-7984** • **Allowlisted Chainlink BNB/USD**

**One-liner:** Binary and **multi-outcome (2–8 options)** prediction markets where individual choices, stakes, and payouts stay encrypted onchain — with **time- and count-gated batch-sealed odds** that reveal only aggregate pool totals once both `minBatchSize` and `minBatchDuration` are satisfied.

---

## 60-Second Judge Path

1. Open **https://veil-markets.pages.dev** (fast landing page with lazy-loaded `@zama-fhe/sdk`; click **Try without wallet** anytime for instant browser simulation).
2. Click **Shield** → connect MetaMask on BSC Testnet (Chain 97) → click **Get started** (runs `mint` → `wrap` → `setOperator` in one flow; faucet link appears automatically if `tBNB == 0`).
3. Open **Market #0** (4-outcome 48h Chainlink bracket) → pick an outcome → **Place encrypted bet** (takes ~15–30s to encrypt in-browser on Zama FHE).
4. Toggle **Your view → Public view** → click **View tx on BscScan** to verify only opaque ciphertext handles appear onchain while **Sealed trade activity** and the **Batch odds step chart** show aggregate updates.
5. Open **Markets → Settled → Market #4 (`E2E Proof`)** to inspect the complete live Chain 97 KMS settlement and exact `30.00 cUSDC` confidential claim (`0x3157a7…8d3a`).

---

## Why Standard On-Chain Prediction Markets Leak

- **Public escrow markets** expose every whale's choice, stake size, entry timing, and PnL in real time — enabling copy-trading, front-running, and targeted exit liquidity.
- **Commit-reveal schemes** force users into a second reveal tx and eventually dump every individual position onto the public ledger.
- **Naive FHE markets** still suffer from three subtle exploits:
  1. **Per-trade odds-diff leak:** decrypting pools after every trade reveals the trader's exact choice and size from `Δpool`.
  2. **Silent zero-transfer exploit:** ERC-7984 transfers never revert on insufficient balance (they transfer encrypted `0`). Crediting raw user input lets a `0 cUSDC` attacker steal the pool.
  3. **Selector / `SSTORE` side-channel leak:** exposing `betYes()`/`betNo()` or conditionally writing only one pool leaks bet direction even when amounts are encrypted.

Veil eliminates all three at the smart contract level — across both **binary** and **2–8 option multi-outcome** markets.

---

## Architecture & Lifecycle (`VeilMarketV2`)

```mermaid
flowchart LR
    A["USDCMock (ERC-20)"] -->|"approve + wrap (1:1)"| B["cUSDCMock (ERC-7984)"]
    B -->|"setOperator + confidentialTransferFrom"| C["VeilMarketV2.sol"]
    U["User Browser (@zama-fhe/sdk, lazy-loaded)"] -->|"encOutcomeIndex (euint8) + encAmount (euint64) + proof"| C
    C -->|"Symmetric loop: update ALL N pools & stakes"| P["Encrypted Outcome Pools (2–8)"]
    P -->|"K >= minBatchSize & batchDuration elapsed"| S["Frozen Snapshot Handle Array"]
    S -->|"makePubliclyDecryptable -> KMS -> checkSignatures"| O["Verified Batch Odds + Step Chart"]
    P -->|"Allowlisted Chainlink (staleness-checked) or Arbiter"| R["Frozen Settlement Handle Array"]
    R -->|"KMS proof -> euint128 mul/div"| W["Confidential Claim (cUSDC)"]
    R -.->|"Stalled > 7d emergency escape"| X["Permissionless Cancel -> Private Refund"]
```

---

## What Stays Private vs. What Is Public

| Data | Visibility | Mechanism |
|---|---|---|
| Market question, outcome labels, expiry, oracle feed | Public | On-chain metadata (Chainlink feeds verified against allowlist) |
| Caller wallet address (`placeBet` / `claim`) | Public | Standard EVM tx sender (pair with Nym mixnet for RPC IP privacy) |
| Chosen outcome index (`0..N-1`) per wallet | **Encrypted forever** | Single `placeBet(id, encOutcomeIndex, encAmount, inputProof)` + symmetric `FHE.select` loop over all `N` slots |
| Bet stake amount per wallet | **Encrypted forever** | `euint64` ciphertext handle; ERC-7984 `transferred` credit only |
| Live odds inside a batch | **Batch-sealed** | Requires **both** `betsSinceSnapshot >= minBatchSize` (`>= 3`) **and** `block.timestamp >= batchOpenedAt + minBatchDuration`, outside `tailBuffer` *(privacy depends on crowd size & timing)* |
| Payouts, refunds & losing positions | **Encrypted forever** | `euint128`-widened math on ciphertext; losers receive encrypted `0` |
| Aggregate pool totals per option | Public at snapshot / settlement | Frozen handle arrays verified with `FHE.checkSignatures` |

---

## Live Chain 97 Zama KMS End-to-End Verification

Full round-trip verified against **live BNB Smart Chain Testnet (Chain ID 97)** + **real Zama Relayer & KMS** (`web/scripts/live-e2e-test.mjs`) on the **current hardened `VeilMarketV2` (`0x3cAEF27f1b2277b8680cbE408D85225bE08d5162`)**, Market **#4**:

| Step | Proof / Tx | Result |
|---|---|---|
| Deploy hardened `VeilMarketV2` | [`0x35443d…043a`](https://testnet.bscscan.com/tx/0x35443d3007907208a4ee86a49ed9d88f0ae2479d880321eb6e72bea24e80043a) | Block **`149952065`** |
| Create E2E market `#4` (`minBatchDuration=60s`) | [`0xe9ecfe…dd95`](https://testnet.bscscan.com/tx/0xe9ecfe3327e77197238d40663e92fc167ed9a34356f4378e7729ec11bf4ddd95) | Confirmed |
| Encrypted Bet 1 (Outcome 0, 10 cUSDC) | [`0x8d91f6…dbdc`](https://testnet.bscscan.com/tx/0x8d91f6f903837a9e7b7d377dab88f62941b991cde1c7ced4bec3a0be4819dbdc) | `1,264,091` gas |
| Encrypted Bet 2 (Outcome 1, 15 cUSDC) | [`0xd83477…0a0f`](https://testnet.bscscan.com/tx/0xd83477b0bcb7f1f4148d55bb8d2d0a863090b2bca563050d2a8d7a593a540a0f) | `1,155,984` gas |
| Encrypted Bet 3 (Outcome 0, 5 cUSDC) | [`0xba9054…8b25`](https://testnet.bscscan.com/tx/0xba90545009d39d9660cac3f8888506dc03eec10323aa1bab1956abab8e028b25) | `1,155,960` gas |
| `requestOddsSnapshot` (after 60s gate) | [`0x87878c…0e48`](https://testnet.bscscan.com/tx/0x87878ceb9f6d733693125731d8b894df2abbb885a34105310ef685e9fa390e48) | 3 handles frozen |
| `decryptPublicValues` encoding check | `_encodeUint64Array` vs KMS `abiEncodedClearValues` | **Byte-for-byte exact match (`[15, 15, 0]`)** |
| `finalizeOddsSnapshot` (KMS proof verified) | [`0xe6c27f…ed9b`](https://testnet.bscscan.com/tx/0xe6c27f0eabf3738bd7abc0af5e33f502ebecf6e2d52264ea64bcfcb70b9aed9b) | Confirmed on Chain 97 |
| `resolveManual(0)` | [`0x5f0501…31f0`](https://testnet.bscscan.com/tx/0x5f05010d80d9b938cabb17575031cd82c3bc7be0f22861907c0584eb018031f0) | Settlement handles frozen |
| `finalizeSettlement` (KMS proof verified) | [`0xf406b6…f777`](https://testnet.bscscan.com/tx/0xf406b6f5b3eeed67dbcef3378f1bb9719910edc54fa2fd814d65ee1629b9f777) | Confirmed on Chain 97 |
| `claim` + EIP-712 `userDecrypt` | [`0x3157a7…8d3a`](https://testnet.bscscan.com/tx/0x3157a78633ff8913a52da7105275632975642c7b284c411734dff65344eb8d3a) | `555,372` gas → **`30.00 cUSDC` exact** |

---

## Security & Cryptographic Invariants

1. **Zero-Leak Symmetric Multi-Outcome Loop:** Single `placeBet` entrypoint loops over all `N` options (`2 <= N <= 8`), unconditionally updating every pool and every user stake slot via `FHE.eq(outcomeIndex, i)` + `FHE.select`.
2. **Out-of-Range Encrypted Index Guard:** Invalid `encOutcomeIndex >= N` resolves `safeRequested` to encrypted `0` before `confidentialTransferFrom` — zero funds leave the wallet or get trapped.
3. **ERC-7984 Actual-Transferred Defense:** Credits strictly the `euint64` returned by `confidentialTransferFrom(...)`, neutralizing the silent zero-transfer exploit.
4. **Time- & Count-Gated Batch Snapshots:** `requestOddsSnapshot` enforces both `betsSinceSnapshot >= minBatchSize` (`>= 3`) **and** `block.timestamp >= batchOpenedAt + minBatchDuration`, outside `tailBuffer`. Pending snapshots clear cleanly upon market resolution or cancellation.
5. **Allowlisted Chainlink Feeds + Staleness Guard:** `ChainlinkBrackets` markets accept only `feedAdmin`-allowlisted Chainlink feeds and reject answers older than `MAX_ORACLE_AGE = 2 hours`.
6. **Overflow-Safe Payouts & Stalled-KMS Escape Hatch:** `euint128`-widened payout math prevents overflow. Both `Open` and stalled `Resolving` markets can be permissionlessly cancelled after `EMERGENCY_CANCEL_GRACE = 7 days` to unlock full encrypted stake refunds without requiring KMS settlement proofs.
7. **Replay Protection:** Both `finalizeOddsSnapshot` and `finalizeSettlement` consume their pending state immediately, rejecting replayed decryption proofs.

### Measured HCU Efficiency (Local FHEVM Mock, 13/13 Tests Passing)

| Operation | Measured HCU | Share of 20M HCU Limit |
|---|---:|---:|
| `VeilMarket` v1 binary `placeBet` | **1,344,096** | ~6.7% |
| `VeilMarketV2` 4-outcome `placeBet` | **2,429,096** | ~12.1% |
| `VeilMarketV2` 8-outcome `placeBet` | **4,165,096** | ~20.8% |
| `claim` (v1 & v2, constant O(1)) | **3,497,128** | ~17.5% |

---

## Live Verified BSC Testnet (Chain ID 97) Addresses

> **Source matches live deployment 100%** (compiled from `contracts/contracts/VeilMarketV2.sol`, deployed at block `149952065`).

| Contract | Address | Notes |
|---|---|---|
| **`VeilMarketV2` (Active)** | [`0x3cAEF27f1b2277b8680cbE408D85225bE08d5162`](https://testnet.bscscan.com/address/0x3cAEF27f1b2277b8680cbE408D85225bE08d5162) | Hardened multi-outcome V2: `minBatchDuration`, `Resolving` emergency cancel, feed allowlist, `MAX_ORACLE_AGE` ([tx `0x3544…043a`](https://testnet.bscscan.com/tx/0x35443d3007907208a4ee86a49ed9d88f0ae2479d880321eb6e72bea24e80043a)) |
| `VeilMarketV2` (Previous) | [`0xAe0D080d60D3e28AC03118ad609855996F555072`](https://testnet.bscscan.com/address/0xAe0D080d60D3e28AC03118ad609855996F555072) | Earlier hackathon deployment |
| `VeilMarket` v1 (Legacy) | [`0x7a689E6C55Dd83c1f43B60bE05f96E5F253b07D5`](https://testnet.bscscan.com/address/0x7a689E6C55Dd83c1f43B60bE05f96E5F253b07D5) | Binary YES/NO reference deployment |
| `USDCMock` | [`0xf468c93b4f9c5fc72698d0674b7c5c61ced124dc`](https://testnet.bscscan.com/address/0xf468c93b4f9c5fc72698d0674b7c5c61ced124dc) | 6 decimals, open faucet `mint(address,uint256)` |
| `cUSDCMock` (ERC-7984) | [`0xbD875FBC6048461f703691793049Da082CeF9e78`](https://testnet.bscscan.com/address/0xbD875FBC6048461f703691793049Da082CeF9e78) | 6 decimals, 1:1 wrapper (`rate = 1`) |
| Wrappers Registry | [`0x84c5B9669b1BA109D31096c64AFEF1473Ac4Db43`](https://testnet.bscscan.com/address/0x84c5B9669b1BA109D31096c64AFEF1473Ac4Db43) | Deployed proxy |
| Chainlink `BNB / USD` | [`0x2514895c72f50D8bd4B4F9b1110F0D6bD2c97526`](https://testnet.bscscan.com/address/0x2514895c72f50D8bd4B4F9b1110F0D6bD2c97526) | 8 decimals, allowlisted live feed |
| Zama `ACL` | [`0x9Adac873Ae2f737AF011f0778305Cff0B220ac36`](https://testnet.bscscan.com/address/0x9Adac873Ae2f737AF011f0778305Cff0B220ac36) | Chain 97 host contract |
| Zama `Coprocessor` | [`0x24f6bBCd97E2FE90E43cb9C32B89A9828d8Ece08`](https://testnet.bscscan.com/address/0x24f6bBCd97E2FE90E43cb9C32B89A9828d8Ece08) | Chain 97 host contract |
| Zama `KMSVerifier` | [`0x1F7CAD0c05fDED5F988683AdfDB4F242b310cdcB`](https://testnet.bscscan.com/address/0x1F7CAD0c05fDED5F988683AdfDB4F242b310cdcB) | Chain 97 host contract |

### Seeded Live Markets on `VeilMarketV2`

| ID | Format & Expiry | Question | Live Seeded State |
|---|---|---|---|
| **#0** | 4-outcome Chainlink Bracket (**48h**) | *Where will BNB/USD close in 48 hours?* | 5 sealed trades • Batch 1 verified: `[15, 40, 25, 0]` cUSDC ([`0xbee0…9625`](https://testnet.bscscan.com/tx/0xbee0dbe9e7e8867e0e3ec28dff4145572fff204a6bd3f84c5abbf0ea432b9625)) • `2/3` in next batch |
| **#1** | Binary Chainlink (30d) | *Will BNB/USD trade at or above $450.00 at settlement?* | 4 sealed trades • Batch 1 verified: `[20, 45]` cUSDC ([`0xfacd…5eff`](https://testnet.bscscan.com/tx/0xfacd16e668a7a243aae020688c42cf8c4ae2da7eba236a4be35171ea07595eff)) • `1/3` in next batch |
| **#2** | 4-outcome Manual Arbiter (30d) | *Which track leads BNB Privacy Hackathon submissions?* | 5 sealed trades • Batch 1 verified: `[50, 25, 15, 0]` cUSDC ([`0xcc86…c4a3`](https://testnet.bscscan.com/tx/0xcc86a2a6224a23f6f23188933a045e26f2d58089efdf4ac3e6a85dc5d6e6c4a3)) • `2/3` in next batch |
| **#3** | 3-outcome Chainlink Bracket (**48h** demo) | *Judge Demo: BNB/USD 48h price bracket* | 4 sealed trades • Batch 1 verified: `[10, 30, 15]` cUSDC ([`0xc438…61c1`](https://testnet.bscscan.com/tx/0xc438e0e0810511e9cb518f3e46ad1b929f5bb6ed3757dd9337dfc783b20361c1)) • `1/3` in next batch |
| **#4** | 3-outcome Manual Arbiter (`E2E Proof`) | *Live E2E Verification: 3-Outcome KMS Proof Check* | Settled & claimed (`30.00 cUSDC` exact, [`0x3157…8d3a`](https://testnet.bscscan.com/tx/0x3157a78633ff8913a52da7105275632975642c7b284c411734dff65344eb8d3a)) |

---

## Built During This Hackathon vs. Mocked / Reused

- **Built from scratch:** `VeilZamaConfig.sol` (Chain 97 host config), `VeilMarket.sol` (v1), `VeilMarketV2.sol` (hardened multi-outcome market with time- & count-gated batching, feed allowlist, staleness guard, and `Resolving` escape hatch), 13-test Hardhat/FHEVM suite, live KMS E2E & market-seeding scripts, CI pipeline (contracts + web), and the entire monochrome multi-page web app (`web/`).
- **Reused canonical testnet infrastructure:** Zama Chain 97 host contracts (`ACL`, `Coprocessor`, `KMSVerifier`), canonical `USDCMock` / `cUSDCMock` (ERC-7984) wrapper, and Chainlink `BNB/USD` testnet feed.
- **Seeded / simulated:** Markets `#0–#3` were seeded with real onchain encrypted trades from the deployer wallet so judges see live odds and filling batches immediately; **Demo mode** (`Try without wallet`) simulates FHE state locally in browser memory (`web/src/lib/simulator.ts`).

---

## Quickstart

### 1. Contracts & FHE Test Suite

```bash
cd contracts
npm install
npx hardhat compile
npx hardhat test
```

### 2. Deploy, Verify Live KMS E2E & Seed Markets

```bash
cd contracts
cp .env.example .env  # Add DEPLOYER_PRIVATE_KEY funded with tBNB
npx ts-node scripts/deploy-v2-bsc-direct.ts

cd ../web
node scripts/live-e2e-test.mjs
node scripts/seed-crowd-and-demo.mjs
```

### 3. Run or Build Web App

```bash
cd web
npm install
npm run dev      # local Vite server
npm run typecheck
npm run build    # production build (includes COOP/COEP _headers for Zama WASM)
```

---

## Threat Model & Mainnet Readiness Checklist

### Honest Threat Model
- **Zero-padding / Sybil batch-trigger attack:** Because `transferred == 0` is encrypted, branching on it to skip incrementing `betsSinceSnapshot` would leak whether a user's bet succeeded. An attacker could therefore place `minBatchSize - 1` tiny or zero-value bets to try to flush a batch containing a victim. **`minBatchDuration`** mitigates rapid flushing by enforcing a mandatory time window between snapshots, but high-value mainnet markets should also raise `minBatchSize` (e.g., `10–25+`) and `minBatchDuration` (e.g., `15–60 min`) or move to fixed keeper/VRF epochs.
- **Final tail batch disclosure:** Trades placed after the last snapshot before betting closes are decrypted in aggregate at settlement. If few trades occur in that final window, individual positions can be inferred.
- **Resolver trust:** `ManualArbiter` markets trust the configured `resolver` address; `ChainlinkBrackets` markets use only `feedAdmin`-allowlisted Chainlink feeds with a `MAX_ORACLE_AGE` check. Both `Open` and stalled `Resolving` markets unlock permissionless cancellation after `resolutionTime + 7 days`.
- **Network metadata:** FHE hides on-chain state, not the user's IP-to-wallet link at the RPC provider. Future work: route RPC/relayer traffic through Nym mixnet.

### Mainnet Readiness Checklist
- [x] 13/13 Hardhat/FHEVM unit & security tests + GitHub Actions CI (`hardhat-test` + `web-build`)
- [x] Hardened `VeilMarketV2` deployed on BSC Testnet matching repo 100% (`0x3cAEF27f1b2277b8680cbE408D85225bE08d5162`)
- [x] Time- and count-gated snapshots (`minBatchDuration` + `minBatchSize`), feed allowlist, `MAX_ORACLE_AGE`, and `Resolving` emergency cancel
- [x] Live BSC Testnet Zama KMS round-trip verified (`ENCODING EXACT MATCH?: true`, exact `30.00 cUSDC` claim)
- [x] Repository license added (`BSD-3-Clause-Clear`)
- [ ] External Solidity + cryptographic audit (Zama FHE & ERC-7984 review)
- [ ] Raise `MIN_ALLOWED_BATCH_SIZE` (`10+`) and enforce a non-zero floor on `minBatchDuration` for mainnet
- [ ] Move `feedAdmin` and `ManualArbiter` resolution behind multisig / DAO governance with dispute window
- [ ] Tune per-feed `maxOracleAge` to each Chainlink feed's mainnet heartbeat (e.g., `1 hour` for `BNB/USD`)

---

## Submission Assets (Deadline: Jan 15, 2027, 23:59 UTC)

- [x] Live BSC Testnet deployment + web demo (`https://veil-markets.pages.dev`)
- [x] Open-source contracts, frontend, tests, CI, and documentation
- [ ] **3-minute demo video:** *(link TBD)*
- [ ] **X thread / launch article:** *(link TBD)*

> **Status:** Unaudited hackathon testnet prototype. Do not use with real mainnet funds before completing the mainnet readiness checklist.
