import { Lock, LockOpen, Gift, CheckCircle, ArrowRight } from "@phosphor-icons/react";
import { formatUsdc, shortHandle } from "../config/contracts";
import type { MarketData, PositionHandles, DecryptedPosition } from "../types";

interface Props {
  markets: MarketData[];
  handlesByMarket: Record<number, PositionHandles>;
  decryptedByMarket: Record<number, DecryptedPosition>;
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
  busy,
  onDecryptPosition,
  onClaim,
  onOpenMarket,
  onBrowseMarkets,
}: Props) {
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
            ACL Protected Positions
          </span>
          <div className="page-header-copy">
            <h1 className="h-page vaultra-gradient-text">Private Portfolio</h1>
            <p className="t-body">
              Decrypt every encrypted outcome stake locally with your EIP 712 wallet signature and
              claim confidential payouts in cUSDC.
            </p>
          </div>
        </div>
        <button type="button" className="btn btn-pill btn-glass" onClick={onBrowseMarkets}>
          Explore markets <ArrowRight size={14} />
        </button>
      </div>

      {/* KPIs */}
      <div className="grid-3">
        <div className="glass-card stack-xs">
          <span className="t-xs muted">Active positions</span>
          <span className="h-section mono">{activeMarkets.length}</span>
        </div>
        <div className="glass-card stack-xs">
          <span className="t-xs muted">Claimable payouts</span>
          <span className="h-section mono" style={{ color: claimableCount > 0 ? "#ffffff" : "#a1a1aa" }}>
            {claimableCount}
          </span>
        </div>
        <div className="glass-card stack-xs">
          <span className="t-xs muted">Revealed locally</span>
          <span className="h-section mono">{revealedCount}</span>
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
              Place your first trade on any binary or multi outcome market and your ACL protected
              ciphertext handles will appear here.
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
                  </div>
                </div>

                <div className="grid-2">
                  <div className="inner-panel stack-xs">
                    <span className="t-xs subtle">Onchain ciphertext handles</span>
                    {m.outcomes.map((label, idx) => (
                      <div key={`${label}-${idx}`} className="t-xs mono muted row-between">
                        <span>{label}</span>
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
                    <span className="t-xs subtle">Decrypted stakes (browser only)</span>
                    {d ? (
                      <>
                        {m.outcomes.map((label, idx) => (
                          <div key={`${label}-${idx}`} className="t-sm mono row-between">
                            <span className="muted">{label}</span>
                            <span style={{ color: (d.stakes[idx] ?? 0n) > 0n ? "#ffffff" : "#71717a" }}>
                              {formatUsdc(d.stakes[idx] ?? 0n)} cUSDC
                            </span>
                          </div>
                        ))}
                        {h.claimed && (
                          <div
                            className="t-sm mono row-between"
                            style={{ borderTop: "1px solid var(--border-subtle)", paddingTop: 6, color: "#ffffff" }}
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
