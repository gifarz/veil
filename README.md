# Veil — Confidential Multi-Outcome Batch-Odds Prediction Markets on BNB Chain

[![Contracts CI](https://github.com/gifarz/veil/actions/workflows/contracts.yml/badge.svg)](https://github.com/gifarz/veil/actions/workflows/contracts.yml)

> **Zama Track — Confidential Onchain Finance** (BNB Privacy Hackathon)  
> **Live App:** https://veil-markets.pages.dev  
> **BNB Smart Chain Testnet (Chain ID 97)** • **Zama FHEVM** • **OpenZeppelin ERC-7984** • **Chainlink BNB/USD**

**One-liner:** Binary and **multi-outcome (2–8 options)** prediction markets where your choice, stake size, and payout stay encrypted onchain — and odds update only every 3+ trades, so no single trade can be traced or copy-traded.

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
    U["User Browser (@zama-fhe/sdk, lazy-loaded)"] -->|"encOutcomeIndex (euint8) + encAmount (euint64) + proof"| C
    C -->|"Symmetric loop: update ALL N pools & stakes"| P["Encrypted Outcome Pools (2–8)"]
    P -->|"K >= minBatchSize & outside tailBuffer"| S["Frozen Snapshot Handle Array"]
    S -->|"makePubliclyDecryptable -> KMS -> checkSignatures"| O["Verified Batch Odds + Step Chart"]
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
| Live odds inside a batch | **Batch-sealed** | Only updates after `betsSinceSnapshot >= minBatchSize` (`>= 3`) outside `tailBuffer` |
| Payouts, refunds & losing positions | **Encrypted forever** | `euint128`-widened math on ciphertext; losers receive encrypted `0` |
| Aggregate pool totals per option | Public at snapshot / settlement | Frozen handle arrays verified with `FHE.checkSignatures` |

---

## Live Chain 97 Zama KMS End-to-End Verification

Full round-trip verified against **live BNB Smart Chain Testnet (Chain ID 97)** + **real Zama Relayer & KMS** (`web/scripts/live-e2e-test.mjs`, Market **#5**):

| Step | Proof / Tx | Result |
|---|---|---|
| Create 3-outcome test market `#5` | [`0xeef865…c2c3`](https://testnet.bscscan.com/tx/0xeef8652675926dc307e268f10c0d3d6880509bcd1f45af4c0049f78854a6c2c3) | Confirmed |
| Encrypted Bet 1 (Outcome 0, 10 cUSDC) | [`0x86f0a6…2947`](https://testnet.bscscan.com/tx/0x86f0a67612f83b24e0fa659b3547b2036305d25c5bb4d6c390506b48cd852947) | `1,238,663` gas |
| Encrypted Bet 2 (Outcome 1, 15 cUSDC) | [`0x32fc94…32c`](https://testnet.bscscan.com/tx/0x32fc944e4a1c1f4f3aafffc2b9bb718fac87cfad6b1f339540ad4f4475b4232c) | `1,155,957` gas |
| Encrypted Bet 3 (Outcome 0, 5 cUSDC) | [`0x2096a6…8db5`](https://testnet.bscscan.com/tx/0x2096a6f81ce0a610ae08ebf12779c8fb69d11e18a83e826e60d571cd1c598db5) | `1,155,945` gas |
| `requestOddsSnapshot` | [`0x0d5214…82d7`](https://testnet.bscscan.com/tx/0x0d5214163dea919bf1588b10131feb4ae73a0bef35486d9cadfb491c8d9882d7) | 3 handles frozen |
| `decryptPublicValues` encoding check | `VeilMarketV2._encodeUint64Array` vs KMS `abiEncodedClearValues` | **Byte-for-byte exact match (`[15, 15, 0]`)** |
| `finalizeOddsSnapshot` (KMS proof verified!) | [`0x201951…1f14`](https://testnet.bscscan.com/tx/0x201951356a25b2789b4239453728efe81d8c4a8eb28b91d8e299d5bb2ce91f14) | Confirmed on Chain 97 |
| `resolveManual(0)` | [`0x3e3bba…9a6`](https://testnet.bscscan.com/tx/0x3e3bbac0ac58d8ecdc7da37c425b39f9c2d3a4b1e9da6fffcf195ffe1269d9a6) | Settlement handles frozen |
| `finalizeSettlement` (KMS proof verified!) | [`0x1eb297…158e`](https://testnet.bscscan.com/tx/0x1eb2975e1eb8616fb1694d9a2a1fb962b2ee515272d94ae666d189313528158e) | Confirmed on Chain 97 |
| `claim` + EIP-712 `userDecrypt` | [`0x757540…f296`](https://testnet.bscscan.com/tx/0x757540d4002a776641cbe19960969ead9eb6b31af3a7dc4824877cd0ff54f296) | `555,400` gas → **`30.00 cUSDC` exact** |

---

## Security & Cryptographic Invariants

1. **Zero-Leak Symmetric Multi-Outcome Loop:** Single `placeBet` entrypoint loops over all `N` options (`2 <= N <= 8`), unconditionally updating every pool and every user stake slot via `FHE.eq(outcomeIndex, i)` + `FHE.select`.
2. **Out-of-Range Encrypted Index Guard:** If a caller supplies an encrypted `outcomeIndex >= N`, `safeRequested` evaluates to encrypted `0` before `confidentialTransferFrom` — zero funds ever leave the wallet or get trapped.
3. **ERC-7984 Actual-Transferred Defense:** Credits strictly the `euint64` returned by `bettingToken.confidentialTransferFrom(...)`, neutralizing the silent zero-transfer exploit.
4. **K-Anonymous Batch-Decrypted Odds:** Frozen `snapshotHandles[]` decouple KMS decryption from ongoing betting. `minBatchSize >= 3` and pre-deadline `tailBuffer` prevent isolating single trades.
5. **Trustless Chainlink Range Brackets + Staleness Guard:** `ChainlinkBrackets` resolves multi-outcome price ranges against strictly ascending `upperBounds` (`len == N - 1`). Source code & CI enforce `MAX_ORACLE_AGE = 2 hours` on `updatedAt`.
6. **Overflow-Safe Proportional Payouts & Refunds:** Widens `euint64` stakes to `euint128` before dividing by the verified plaintext `winningPool`. Zero-winner or cancelled markets (including permissionless cancel after `resolutionTime + 7 days`) refund the encrypted sum of all user outcome stakes privately.

### Measured HCU Efficiency (Local FHEVM Mock, 10/10 Tests Passing)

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

| ID | Format & Expiry | Question | Live Seeded State |
|---|---|---|---|
| **#0** | 4-outcome Chainlink Bracket (33d) | *Where will BNB/USD close at settlement?* | 5 sealed trades • Batch 1 verified: `[15, 40, 25, 0]` cUSDC ([`0x4113…4cea`](https://testnet.bscscan.com/tx/0x41132f051b6330954ec987c0b2498b32ac9c60554bbda05277c6a98a665c4cea)) • 2/3 in next batch |
| **#1** | Binary Chainlink (33d) | *Will BNB/USD trade at or above $450.00 at settlement?* | 4 sealed trades • Batch 1 verified: `[20, 45]` cUSDC ([`0xaaa7…ded`](https://testnet.bscscan.com/tx/0xaaa73de6edf18298ac6f1bca7d7d7a847a796fa5f4ce9d65ced33969976cfded)) • 1/3 in next batch |
| **#2** | 4-outcome Manual Arbiter (33d) | *Which track leads BNB Privacy Hackathon submissions?* | 5 sealed trades • Batch 1 verified: `[50, 25, 15, 0]` cUSDC ([`0xe6ea…3fb`](https://testnet.bscscan.com/tx/0xe6ea890aa764e34d0b14cfe79bd5bc7e5f2022430236df2a36ba027ddac3e3fb)) • 2/3 in next batch |
| **#5** | 3-outcome Manual Arbiter (E2E proof) | *Live E2E Verification: 3-Outcome KMS Proof Check* | Full lifecycle settled & claimed (`30.00 cUSDC` exact!) |
| **#6** | 3-outcome Chainlink Bracket (60m demo) | *Live Demo: Where will BNB/USD close in 60 minutes?* | Fresh live demo market ([`0x2b28…8a96`](https://testnet.bscscan.com/tx/0x2b28f162f2278beb1380e2a128ecbb032ef3645347ffa90c00d8873b35a18a96)) |

---

## Multi-Page Web App (`veil-markets/web`)

Monochrome Black & White interface with a 60fps 3D dotted particle globe hero, crisp vector token marks (`BNB`, `Chainlink`, `cUSDC`, `Zama FHE`), and **lazy-loaded `@zama-fhe/sdk`** (`index.js` shrunk from `1.18 MB` → `678 kB`, gzip `199 kB`):

- **`#/`** — Animated 3D particle globe hero, **featured live Market #0 card**, **"Try without wallet"** demo entry, and page portal strip
- **`#/markets`** — Explorer with `All / Open / Multi outcome / Settled` filters, search, live batch odds bars, and plain-language privacy cues
- **`#/markets/:id`** — Focused trading terminal featuring:
  - **Your view / Public view toggle** (shows exactly what BscScan sees with redacted handles & BscScan tx links)
  - **Batch Odds Step Chart** (monochrome SVG plotting on-chain `OddsSnapshotFinalized` events)
  - **Live Sealed Trade Activity Feed** (indexes `EncryptedBetPlaced`, `OddsSnapshotFinalized`, `MarketSettled`, `PositionClaimed`, and `MarketCancelled`)
  - Sticky encrypted Order Ticket, 4-step FHE progress indicator, tBNB faucet warning, 1-click batch reveal, and settlement controls
- **`#/shield`** — One-click **"Get started"** setup (`mint` → `wrap` → `setOperator` with live step bar), zero-`tBNB` faucet alert, manual ERC-20 → ERC-7984 controls, and EIP-712 balance reveal
- **`#/portfolio`** — **Your view / Public view toggle**, encrypted per-outcome handles, local EIP-712 reveal, and confidential payout claim
- **`#/create`** — Binary or 2–8 option multi-outcome market builder with ascending Chainlink bracket cutoffs and live card preview
- **`#/privacy`** — BscScan visibility matrix, 4 hardened invariants, verified Chain 97 contract links, session activity log, and threat model FAQ

---

## Quickstart

### 1. Contracts & FHE Test Suite

```bash
cd contracts
npm install
npx hardhat compile
npx hardhat test
```

### 2. Live Chain 97 KMS E2E Test & Market Seeder

```bash
cd web
node scripts/live-e2e-test.mjs                  # Full create -> 3 encrypted bets -> KMS snapshot -> settle -> claim -> userDecrypt
node scripts/seed-crowd-and-demo.mjs --create-demo  # Seed open markets & launch a fresh 60m demo market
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

## Security Threat Model & Mainnet Readiness Checklist

### Threat Model
- **Resolver trust:** `ManualArbiter` markets trust the configured `resolver` address; `ChainlinkBrackets` markets resolve permissionlessly against Chainlink `BNB/USD`. All unresolved markets can be cancelled permissionlessly after `resolutionTime + 7 days`.
- **Network metadata:** FHE hides on-chain state, not the user's IP-to-wallet link at the RPC provider. Future enhancement: route RPC/relayer traffic through Nym mixnet.
- **Small-batch collusion:** If `K - 1` bettors in a batch collude, they can infer the remaining bettor's net contribution.

### Mainnet Readiness Checklist
- [x] Unit & FHEVM mock test suite (`10/10 passing`) + GitHub Actions CI workflow (`.github/workflows/contracts.yml`)
- [x] Live BSC Testnet Zama KMS round-trip verified (`ENCODING EXACT MATCH?: true`, exact `30.00 cUSDC` claim)
- [x] `MAX_ORACLE_AGE = 2 hours` Chainlink staleness guard added in `VeilMarketV2.sol` with unit test *(note: live hackathon deployment `0xAe0D…5072` predates this commit; include in next production redeploy)*
- [ ] External Solidity + cryptographic audit (Zama FHE & ERC-7984 review)
- [ ] Raise `MIN_ALLOWED_BATCH_SIZE` from `3` to `5–10+` on high-liquidity mainnet markets to harden against collusion
- [ ] Move `ManualArbiter` markets behind multisig / DAO resolver governance with dispute window
- [ ] Tune per-feed `maxOracleAge` to match each Chainlink feed's mainnet heartbeat (e.g., `1 hour` for `BNB/USD`)
- [ ] Versioned deployment & migration plan for upgrading from `VeilMarketV2` hackathon contract to audited mainnet release

> **Status:** Unaudited hackathon testnet prototype. Do not use with real mainnet funds before completing the checklist above.
