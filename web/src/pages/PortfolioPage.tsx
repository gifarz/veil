import { useState } from "react";
import {
  Lock,
  LockOpen,
  Gift,
  CheckCircle,
  ArrowRight,
  Eye,
  ArrowSquareOut,
} from "@phosphor-icons/react";
import {
  ADDRESSES,
  bscScanAddress,
  bscScanTx,
  formatUsdc,
  shortHandle,
} from "../config/contracts";
import type { MarketData, PositionHandles, DecryptedPosition } from "../types";

interface Props {
  markets: MarketData[];
  handlesByMarket: Record<number, PositionHandles>;
  decryptedByMarket: Record<number, DecryptedPosition>;
  lastTxByMarket: Record<number, string>;
  walletAddress: string | null;
  busy: boolean;
  onDecryptPosition: (marketId: number) => Promise<void>;
  onClaim: (marketId: number) => Promise<void>;
  onOpenMarket: (marketId: number) => void;
  onBrowseMarkets: () => void;
}

export function PortfolioPage({
  markets,
  handlesByMarket,
  decryptedByMarket,
  lastTxByMarket,
  walletAddress,
  busy,
  onDecryptPosition,
  onClaim,
  onOpenMarket,
  onBrowseMarkets,
}: Props) {
  const [viewMode, setViewMode] = useState<"private" | "public">("private");
  const activeMarkets = markets.filter((m) => handlesByMarket[m.id]?.hasPosition);
  const claimableCount = activeMarkets.filter(
    (m) => (m.status === "Settled" || m.status === "Cancelled") && !handlesByMarket[m.id]?.claimed
  ).length;
  const revealedCount = activeMarkets.filter((m) => Boolean(decryptedByMarket[m.id])).length;

  return (
    <div className="page-shell stack-lg page-enter">
      <div className="row-between">
        <div className="page-header">
          <span className="badge badge-orchid">
            <Lock size={12} weight="fill" />
            Owner Only Decryption
          </span>
          <div className="page-header-copy">
            <h1 className="h-page vaultra-gradient-text">Private Portfolio</h1>
            <p className="t-body">
              View your encrypted positions privately, or switch to Public view to see exactly what
              BscScan sees.
            </p>
          </div>
        </div>

        <div className="row" style={{ gap: 10 }}>
          <div className="tab-bar" role="tablist" aria-label="Portfolio visibility view">
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === "private"}
              className={`tab-btn ${viewMode === "private" ? "is-active" : ""}`}
              onClick={() => setViewMode("private")}
            >
              <Lock size={13} weight="fill" /> Your view
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === "public"}
              className={`tab-btn ${viewMode === "public" ? "is-active" : ""}`}
              onClick={() => setViewMode("public")}
            >
              <Eye size={13} /> Public view
            </button>
          </div>

          <button type="button" className="btn btn-pill btn-glass" onClick={onBrowseMarkets}>
            Explore markets <ArrowRight size={14} />
          </button>
        </div>
      </div>

      {viewMode === "public" && (
        <div className="banner banner-orchid">
          <Eye size={16} style={{ flexShrink: 0, marginTop: 2 }} />
          <div className="row-between" style={{ flex: 1, gap: 12 }}>
            <span>
              <strong>Public view (what BscScan sees):</strong> Your wallet participation is visible,
              but every stake and payout stays sealed as opaque ciphertext handles.
            </span>
            {walletAddress && (
              <a
                className="btn btn-pill btn-sm"
                href={bscScanAddress(walletAddress)}
                target="_blank"
                rel="noreferrer"
              >
                View wallet on BscScan <ArrowSquareOut size={12} />
              </a>
            )}
          </div>
        </div>
      )}

      {/* KPIs */}
      <div className="grid-3">
        <div className="glass-card stack-xs">
          <span className="t-xs muted">Active positions</span>
          <span className="h-section mono">{activeMarkets.length}</span>
        </div>
        <div className="glass-card stack-xs">
          <span className="t-xs muted">Claimable payouts</span>
          <span
            className="h-section mono"
            style={{ color: claimableCount > 0 ? "#ffffff" : "#a1a1aa" }}
          >
            {claimableCount}
          </span>
        </div>
        <div className="glass-card stack-xs">
          <span className="t-xs muted">
            {viewMode === "public" ? "Readable on BscScan" : "Revealed locally"}
          </span>
          <span className="h-section mono">{viewMode === "public" ? 0 : revealedCount}</span>
        </div>
      </div>

      {activeMarkets.length === 0 ? (
        <div
          className="glass-card stack-md"
          style={{ textAlign: "center", alignItems: "center", padding: "56px 24px" }}
        >
          <Lock size={36} weight="duotone" color="#FFFFFF" />
          <div className="stack-xs">
            <h2 className="h-card">No encrypted positions yet</h2>
            <p className="t-sm muted" style={{ maxWidth: 440 }}>
              Place your first trade on any binary or multi outcome market and your private
              positions will appear here.
            </p>
          </div>
          <button type="button" className="btn btn-pill btn-white" onClick={onBrowseMarkets}>
            Browse open markets
            <ArrowRight size={14} weight="bold" />
          </button>
        </div>
      ) : (
        <div className="stack-md">
          {activeMarkets.map((m) => {
            const h = handlesByMarket[m.id];
            const d = decryptedByMarket[m.id];
            const claimable =
              (m.status === "Settled" || m.status === "Cancelled") && !h.claimed;
            const txHash = lastTxByMarket[m.id];

            return (
              <article key={m.id} className="glass-card stack-md">
                <div className="row-between">
                  <div className="stack-xs">
                    <div className="row">
                      <span className="t-xs subtle mono">#{m.id}</span>
                      <span className="badge">{m.outcomes.length} options</span>
                      <span
                        className={`badge ${
                          m.status === "Open"
                            ? "badge-yes"
                            : m.status === "Settled"
                            ? "badge-orchid"
                            : "badge-no"
                        }`}
                      >
                        {m.status}
                      </span>
                      {h.claimed && (
                        <span className="badge badge-yes">
                          <CheckCircle size={12} weight="fill" /> Claimed
                        </span>
                      )}
                    </div>
                    <h2
                      className="h-card"
                      style={{ cursor: "pointer" }}
                      onClick={() => onOpenMarket(m.id)}
                    >
                      {m.question}
                    </h2>
                  </div>

                  <div className="row">
                    {viewMode === "public" ? (
                      <a
                        className="btn btn-pill btn-glass btn-sm"
                        href={txHash ? bscScanTx(txHash) : bscScanAddress(ADDRESSES.VEIL_MARKET || "")}
                        target="_blank"
                        rel="noreferrer"
                      >
                        View tx on BscScan <ArrowSquareOut size={12} />
                      </a>
                    ) : (
                      <>
                        <button
                          type="button"
                          className="btn btn-pill btn-glass btn-sm"
                          disabled={busy}
                          onClick={() => onDecryptPosition(m.id)}
                        >
                          <LockOpen size={13} />
                          Reveal stakes
                        </button>
                        <button
                          type="button"
                          className="btn btn-pill btn-white btn-sm"
                          disabled={busy || !claimable}
                          onClick={() => onClaim(m.id)}
                        >
                          <Gift size={13} weight="bold" />
                          Claim payout
                        </button>
                      </>
                    )}
                  </div>
                </div>

                <div className="grid-2">
                  <div className="inner-panel stack-xs">
                    <span className="t-xs subtle">Onchain ciphertext handles</span>
                    {m.outcomes.map((label, idx) => (
                      <div key={`${label}-${idx}`} className="t-xs mono muted row-between">
                        <span>{viewMode === "public" ? `Slot #${idx}` : label}</span>
                        <span>{shortHandle(h.stakeHandles[idx] || "")}</span>
                      </div>
                    ))}
                    {h.claimed && (
                      <div className="t-xs mono muted row-between">
                        <span>Payout</span>
                        <span>{shortHandle(h.payoutHandle)}</span>
                      </div>
                    )}
                  </div>

                  <div className="inner-panel stack-xs">
                    <span className="t-xs subtle">
                      {viewMode === "public"
                        ? "Visible on BscScan"
                        : "Decrypted stakes (browser only)"}
                    </span>
                    {viewMode === "public" ? (
                      <>
                        {m.outcomes.map((_, idx) => (
                          <div key={idx} className="t-sm mono row-between">
                            <span className="subtle">Slot #{idx}</span>
                            <span className="redacted-val">123.45 cUSDC</span>
                          </div>
                        ))}
                        <span className="t-xs muted" style={{ marginTop: 4 }}>
                          Observers see identical storage updates across every option slot.
                        </span>
                      </>
                    ) : d ? (
                      <>
                        {m.outcomes.map((label, idx) => (
                          <div key={`${label}-${idx}`} className="t-sm mono row-between">
                            <span className="muted">{label}</span>
                            <span
                              style={{
                                color: (d.stakes[idx] ?? 0n) > 0n ? "#ffffff" : "#71717a",
                              }}
                            >
                              {formatUsdc(d.stakes[idx] ?? 0n)} cUSDC
                            </span>
                          </div>
                        ))}
                        {h.claimed && (
                          <div
                            className="t-sm mono row-between"
                            style={{
                              borderTop: "1px solid var(--border-subtle)",
                              paddingTop: 6,
                              color: "#ffffff",
                            }}
                          >
                            <span>Paid</span>
                            <span>{formatUsdc(d.payout)} cUSDC</span>
                          </div>
                        )}
                      </>
                    ) : (
                      <span className="t-sm muted">
                        <Lock size={13} style={{ marginRight: 5, verticalAlign: "-2px" }} />
                        Click Reveal stakes to sign a local EIP 712 permit.
                      </span>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
