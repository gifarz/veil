import { useState } from "react";
import {
  ShieldCheck,
  Lock,
  Eye,
  ArrowSquareOut,
  CaretDown,
} from "@phosphor-icons/react";
import {
  ADDRESSES,
  ZAMA_BSC_TESTNET_HOST,
  bscScanAddress,
  shortAddr,
} from "../config/contracts";
import type { ActivityLog } from "../types";

interface Props {
  activeVeilAddress: string;
  logs: ActivityLog[];
  onOverrideAddress: (addr: string) => void;
}

const FAQS = [
  {
    q: "How do batch odds stop copy trading without blinding the market?",
    a: "Live pool totals stay encrypted while traders submit orders. Once at least K fresh trades arrive AND the minimum batch time window (minBatchDuration) has elapsed outside the closing tail buffer, Veil freezes snapshot handles and asks the KMS to sign only those aggregate sums. Stronger privacy depends on larger batch sizes and longer time windows; residual trades in the final batch reveal together at settlement.",
  },
  {
    q: "What stops a zero balance wallet from spoofing a huge encrypted bet?",
    a: "ERC 7984 confidential transfers never revert on insufficient balance because reverting would leak balance size. Instead they transfer encrypted zero. Veil credits your position strictly with the ciphertext handle returned by confidentialTransferFrom, never the raw input amount you sent.",
  },
  {
    q: "Can observers guess my direction from gas usage or storage writes?",
    a: "No. Veil exposes a single placeBet entrypoint taking encrypted outcome index and encrypted amount. Every call performs identical homomorphic arithmetic and updates every outcome pool and user stake slot unconditionally using FHE.select.",
  },
  {
    q: "What happens if nobody bets on the winning side, a resolver goes offline, or KMS stalls?",
    a: "If the verified winning pool total is zero, Veil skips division and privately refunds every participant their full summed encrypted stakes. If an Open or stalled Resolving market remains unresolved seven days past its resolution time, anyone can call cancelMarket to unlock private refunds without needing KMS settlement proofs.",
  },
  {
    q: "Does Veil hide my IP address or wallet participation?",
    a: "FHE protects onchain state, not network metadata. Block explorers still see which wallet called placeBet and when, and your RPC node sees your IP address. Pairing Veil with a network privacy layer such as Nym mixnet covers that metadata gap.",
  },
];

export function PrivacyPage({ activeVeilAddress, logs, onOverrideAddress }: Props) {
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [showOverride, setShowOverride] = useState(false);

  const displayedVeil = activeVeilAddress || ADDRESSES.VEIL_MARKET;

  return (
    <div className="page-shell stack-lg page-enter">
      <div className="page-header">
        <span className="badge badge-yes">
          <ShieldCheck size={12} weight="fill" />
          Cryptographic Transparency
        </span>
        <div className="page-header-copy">
          <h1 className="h-page vaultra-gradient-text">Privacy Proof and Security</h1>
          <p className="t-body">
            Honest disclosure of what block explorers can see, verified BNB Smart Chain Testnet
            contracts, transaction activity log, and threat model FAQ.
          </p>
        </div>
      </div>

      {/* Visibility Table */}
      <div className="glass-card data-table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th>Data field</th>
              <th>Visibility</th>
              <th>Enforcement mechanism</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td className="t-sm">Market question, deadline, oracle feed</td>
              <td><span className="badge"><Eye size={12} /> Public</span></td>
              <td className="t-sm muted">Plaintext metadata verified onchain</td>
            </tr>
            <tr>
              <td className="t-sm">Caller wallet address and IP at RPC</td>
              <td><span className="badge"><Eye size={12} /> Public</span></td>
              <td className="t-sm muted">Standard EVM sender metadata (pair with Nym mixnet for IP privacy)</td>
            </tr>
            <tr>
              <td className="t-sm">Chosen outcome (2 to 8 options)</td>
              <td><span className="badge badge-yes"><Lock size={11} weight="fill" /> Sealed forever</span></td>
              <td className="t-sm muted">Encrypted <code className="mono">euint8</code> index + symmetric <code className="mono">FHE.select</code> loop over all N slots</td>
            </tr>
            <tr>
              <td className="t-sm">Individual stake size (cUSDC)</td>
              <td><span className="badge badge-yes"><Lock size={11} weight="fill" /> Sealed forever</span></td>
              <td className="t-sm muted">ERC 7984 actual transferred credit only (neutralizes silent zero exploit)</td>
            </tr>
            <tr>
              <td className="t-sm">Live odds inside current batch</td>
              <td><span className="badge badge-orchid"><Lock size={11} weight="fill" /> Batch sealed</span></td>
              <td className="t-sm muted">Time- and count-gated batch (K ≥ 3 + minBatchDuration) outside tail buffer; privacy depends on crowd size &amp; timing</td>
            </tr>
            <tr>
              <td className="t-sm">Payouts, refunds, and losing positions</td>
              <td><span className="badge badge-yes"><Lock size={11} weight="fill" /> Sealed forever</span></td>
              <td className="t-sm muted"><code className="mono">euint128</code> widened arithmetic; losers receive encrypted zero</td>
            </tr>
          </tbody>
        </table>
      </div>

      {/* Defenses + Live Contracts */}
      <div className="grid-2">
        <div className="glass-card stack-md">
          <h2 className="h-card">Four hardened invariants</h2>
          <div className="stack-sm t-sm muted">
            <div className="inner-panel">
              <strong style={{ color: "#ffffff" }}>1. Silent zero transfer defense</strong>
              <div>Credits strictly the returned ERC 7984 ciphertext, never raw input handles.</div>
            </div>
            <div className="inner-panel">
              <strong style={{ color: "#ffffff" }}>2. Zero selector &amp; index leak</strong>
              <div>Single entrypoint with symmetric loop across all N outcomes; out of range index silently transfers 0.</div>
            </div>
            <div className="inner-panel">
              <strong style={{ color: "#ffffff" }}>3. Overflow safe &amp; KMS-stall safe</strong>
              <div>euint128 math prevents overflow; allowlisted Chainlink feeds + MAX_ORACLE_AGE + 7 day emergency cancel from Open or Resolving.</div>
            </div>
            <div className="inner-panel">
              <strong style={{ color: "#ffffff" }}>4. Measured HCU efficiency (FHEVM mock)</strong>
              <div className="mono t-xs">2-opt: 1.34M • 4-opt: 2.43M • 8-opt: 4.17M • claim: 3.50M</div>
            </div>
          </div>
        </div>

        <div className="glass-card stack-md">
          <div className="row-between">
            <h2 className="h-card">Live Chain 97 contracts</h2>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setShowOverride((s) => !s)}
            >
              Override
            </button>
          </div>

          {showOverride && (
            <div className="stack-xs">
              <label className="t-xs muted" htmlFor="veil-addr-override">
                Custom VeilMarket contract address
              </label>
              <input
                id="veil-addr-override"
                className="input mono"
                value={activeVeilAddress}
                onChange={(e) => onOverrideAddress(e.target.value.trim())}
                placeholder="0x..."
              />
            </div>
          )}

          <div className="data-table-wrap">
            <table className="data-table" style={{ minWidth: 300 }}>
              <tbody>
                <tr>
                  <td className="t-xs muted">VeilMarketV2 (active)</td>
                  <td className="t-xs mono">
                    {displayedVeil ? (
                      <a href={bscScanAddress(displayedVeil)} target="_blank" rel="noreferrer">
                        {shortAddr(displayedVeil)} <ArrowSquareOut size={11} style={{ verticalAlign: "-2px" }} />
                      </a>
                    ) : "Not deployed"}
                  </td>
                </tr>
                <tr>
                  <td className="t-xs muted">cUSDCMock (ERC 7984)</td>
                  <td className="t-xs mono">
                    <a href={bscScanAddress(ADDRESSES.CUSDC_MOCK)} target="_blank" rel="noreferrer">
                      {shortAddr(ADDRESSES.CUSDC_MOCK)} <ArrowSquareOut size={11} style={{ verticalAlign: "-2px" }} />
                    </a>
                  </td>
                </tr>
                <tr>
                  <td className="t-xs muted">USDCMock (ERC 20)</td>
                  <td className="t-xs mono">
                    <a href={bscScanAddress(ADDRESSES.USDC_MOCK)} target="_blank" rel="noreferrer">
                      {shortAddr(ADDRESSES.USDC_MOCK)} <ArrowSquareOut size={11} style={{ verticalAlign: "-2px" }} />
                    </a>
                  </td>
                </tr>
                <tr>
                  <td className="t-xs muted">Chainlink BNB/USD</td>
                  <td className="t-xs mono">
                    <a href={bscScanAddress(ADDRESSES.CHAINLINK_BNB_USD)} target="_blank" rel="noreferrer">
                      {shortAddr(ADDRESSES.CHAINLINK_BNB_USD)} <ArrowSquareOut size={11} style={{ verticalAlign: "-2px" }} />
                    </a>
                  </td>
                </tr>
                <tr>
                  <td className="t-xs muted">Zama ACL</td>
                  <td className="t-xs mono">
                    <a href={bscScanAddress(ZAMA_BSC_TESTNET_HOST.ACL)} target="_blank" rel="noreferrer">
                      {shortAddr(ZAMA_BSC_TESTNET_HOST.ACL)} <ArrowSquareOut size={11} style={{ verticalAlign: "-2px" }} />
                    </a>
                  </td>
                </tr>
                <tr>
                  <td className="t-xs muted">Zama Coprocessor</td>
                  <td className="t-xs mono">
                    <a href={bscScanAddress(ZAMA_BSC_TESTNET_HOST.COPROCESSOR)} target="_blank" rel="noreferrer">
                      {shortAddr(ZAMA_BSC_TESTNET_HOST.COPROCESSOR)} <ArrowSquareOut size={11} style={{ verticalAlign: "-2px" }} />
                    </a>
                  </td>
                </tr>
                <tr>
                  <td className="t-xs muted">Zama KMSVerifier</td>
                  <td className="t-xs mono">
                    <a href={bscScanAddress(ZAMA_BSC_TESTNET_HOST.KMS_VERIFIER)} target="_blank" rel="noreferrer">
                      {shortAddr(ZAMA_BSC_TESTNET_HOST.KMS_VERIFIER)} <ArrowSquareOut size={11} style={{ verticalAlign: "-2px" }} />
                    </a>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Activity Log */}
      <div className="glass-card stack-sm">
        <div className="row-between">
          <h2 className="h-card">Session activity log</h2>
          <span className="t-xs mono muted">{logs.length} event(s)</span>
        </div>
        <div className="log-box mono t-xs">
          {logs.map((l) => (
            <div className="log-row" key={l.id}>
              <span className="subtle">[{l.ts}]</span>{" "}
              <span
                style={{
                  color:
                    l.kind === "error"
                      ? "#d4d4d8"
                      : l.kind === "encrypt"
                      ? "#ffffff"
                      : l.kind === "decrypt"
                      ? "#e4e4e7"
                      : "#a1a1aa",
                  fontWeight: 600,
                }}
              >
                {l.label}:
              </span>{" "}
              <span className="muted">{l.detail}</span>
              {l.txHash && (
                <>
                  {" "}
                  <a
                    href={`https://testnet.bscscan.com/tx/${l.txHash}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    BscScan <ArrowSquareOut size={11} style={{ verticalAlign: "-1px" }} />
                  </a>
                </>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* FAQ */}
      <div className="stack-sm">
        <h2 className="h-section">Frequently asked questions</h2>
        {FAQS.map((item, idx) => {
          const open = openFaq === idx;
          return (
            <div className="faq-item" key={item.q}>
              <button
                type="button"
                className="faq-trigger"
                aria-expanded={open}
                onClick={() => setOpenFaq(open ? null : idx)}
              >
                <span>{item.q}</span>
                <CaretDown
                  size={17}
                  style={{
                    flexShrink: 0,
                    transform: open ? "rotate(180deg)" : "none",
                    transition: "transform 300ms var(--ease-vaultra)",
                  }}
                />
              </button>
              {open && <div className="faq-body">{item.a}</div>}
            </div>
          );
        })}
      </div>
    </div>
  );
}
