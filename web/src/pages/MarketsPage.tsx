import { useEffect, useState } from "react";
import {
  MagnifyingGlass,
  Plus,
  Clock,
  Lock,
  ArrowRight,
  Lightning,
  Play,
} from "@phosphor-icons/react";
import { formatUsdc } from "../config/contracts";
import type { MarketData } from "../types";

interface Props {
  markets: MarketData[];
  loading: boolean;
  bnbUsdPrice: bigint;
  isSim: boolean;
  connected: boolean;
  onOpenMarket: (marketId: number) => void;
  onCreateMarket: () => void;
  onTryDemo: () => void;
}

function formatCountdown(targetSec: number, nowSec: number): string {
  const diff = targetSec - nowSec;
  if (diff <= 0) return "Ready to resolve";
  const d = Math.floor(diff / 86400);
  const h = Math.floor((diff % 86400) / 3600);
  const m = Math.floor((diff % 3600) / 60);
  if (d > 0) return `${d}d ${h}h left`;
  if (h > 0) return `${h}h ${m}m left`;
  if (m > 0) return `${m}m left`;
  return `${diff}s left`;
}

export function MarketsPage({
  markets,
  loading,
  bnbUsdPrice,
  isSim,
  connected,
  onOpenMarket,
  onCreateMarket,
  onTryDemo,
}: Props) {
  const [filter, setFilter] = useState<"all" | "open" | "multi" | "settled">("all");
  const [query, setQuery] = useState("");
  const [nowSec, setNowSec] = useState(() => Math.floor(Date.now() / 1000));

  useEffect(() => {
    const id = setInterval(() => setNowSec(Math.floor(Date.now() / 1000)), 10000);
    return () => clearInterval(id);
  }, []);

  const filtered = markets.filter((m) => {
    if (filter === "open" && m.status !== "Open" && m.status !== "Resolving") return false;
    if (filter === "multi" && m.outcomes.length < 3) return false;
    if (filter === "settled" && m.status !== "Settled" && m.status !== "Cancelled") return false;
    if (query.trim()) {
      const q = query.trim().toLowerCase();
      const matchQ = m.question.toLowerCase().includes(q);
      const matchOpt = m.outcomes.some((o) => o.toLowerCase().includes(q));
      if (!matchQ && !matchOpt) return false;
    }
    return true;
  });

  const openCount = markets.filter((m) => m.status === "Open").length;
  const multiCount = markets.filter((m) => m.outcomes.length >= 3).length;
  const totalBets = markets.reduce((acc, m) => acc + m.totalBetCount, 0);

  return (
    <div className="page-shell stack-lg page-enter">
      <div className="row-between">
        <div className="page-header">
          <div className="row">
            <span className="badge badge-orchid">
              <Lightning size={12} weight="fill" />
              {isSim ? "Interactive demo" : "VeilMarketV2 Live • Chain 97"}
            </span>
            <span className="badge badge-blue mono">
              BNB/USD ${(Number(bnbUsdPrice) / 1e8).toFixed(2)}
            </span>
          </div>
          <div className="page-header-copy">
            <h1 className="h-page vaultra-gradient-text">Encrypted Markets</h1>
            <p className="t-body">
              Binary and multi outcome prediction markets with batch-sealed odds. Privacy
              strengthens with larger batches and time windows.
            </p>
          </div>
        </div>

        <div className="row" style={{ gap: 8 }}>
          {!isSim && !connected && (
            <button type="button" className="btn btn-pill btn-glass" onClick={onTryDemo}>
              <Play size={13} weight="fill" />
              Try without wallet
            </button>
          )}
          <button type="button" className="btn btn-pill btn-white" onClick={onCreateMarket}>
            <Plus size={15} weight="bold" />
            New market
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid-4">
        <div className="glass-card stack-xs">
          <span className="t-xs muted">Total markets</span>
          <span className="h-section mono">{markets.length}</span>
        </div>
        <div className="glass-card stack-xs">
          <span className="t-xs muted">Open now</span>
          <span className="h-section mono">{openCount}</span>
        </div>
        <div className="glass-card stack-xs">
          <span className="t-xs muted">Multi outcome</span>
          <span className="h-section mono">{multiCount}</span>
        </div>
        <div className="glass-card stack-xs">
          <span className="t-xs muted">Sealed trades</span>
          <span className="h-section mono">{totalBets}</span>
        </div>
      </div>

      {/* Filters & Search */}
      <div className="row-between">
        <div className="tab-bar" role="tablist" aria-label="Filter markets">
          {(["all", "open", "multi", "settled"] as const).map((f) => (
            <button
              key={f}
              type="button"
              role="tab"
              aria-selected={filter === f}
              className={`tab-btn ${filter === f ? "is-active" : ""}`}
              onClick={() => setFilter(f)}
            >
              {f === "all"
                ? "All"
                : f === "open"
                ? "Open"
                : f === "multi"
                ? "Multi outcome"
                : "Settled"}
            </button>
          ))}
        </div>

        <div style={{ position: "relative", minWidth: 260, flex: "0 1 320px" }}>
          <MagnifyingGlass
            size={15}
            color="#71717a"
            style={{ position: "absolute", left: 12, top: "50%", transform: "translateY(-50%)" }}
          />
          <input
            className="input"
            style={{ paddingLeft: 36, borderRadius: "var(--r-full)" }}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search questions or options..."
            aria-label="Search markets"
          />
        </div>
      </div>

      {/* Cards Grid */}
      {loading && markets.length === 0 ? (
        <div className="grid-2">
          <div className="skeleton" />
          <div className="skeleton" />
          <div className="skeleton" />
          <div className="skeleton" />
        </div>
      ) : filtered.length === 0 ? (
        <div className="glass-card stack-sm" style={{ textAlign: "center", padding: 48, alignItems: "center" }}>
          <h2 className="h-card">No markets match your filter</h2>
          <p className="t-sm muted">Clear your search or launch a new binary or multi outcome market.</p>
          <button
            type="button"
            className="btn btn-pill btn-white btn-sm"
            onClick={() => {
              setFilter("all");
              setQuery("");
            }}
          >
            Show all markets
          </button>
        </div>
      ) : (
        <div className="grid-2">
          {filtered.map((m) => {
            const total = m.publicSnapshotPools.reduce((a, b) => a + b, 0n);
            const dots = Math.min(Math.max(m.minBatchSize, 3), 8);
            const ranked = m.outcomes
              .map((label, idx) => ({
                label,
                idx,
                amount: m.publicSnapshotPools[idx] ?? 0n,
                pct: total > 0n ? Number(((m.publicSnapshotPools[idx] ?? 0n) * 1000n) / total) / 10 : 0,
              }))
              .sort((a, b) => b.pct - a.pct);

            return (
              <article
                key={m.id}
                className="market-tile"
                role="button"
                tabIndex={0}
                onClick={() => onOpenMarket(m.id)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onOpenMarket(m.id);
                  }
                }}
              >
                <div className="row-between">
                  <div className="row">
                    <span className="t-xs subtle mono">#{m.id}</span>
                    <span className="badge badge-blue">
                      {m.resolutionType === "ChainlinkBrackets"
                        ? "Chainlink feed"
                        : "Arbiter"}
                    </span>
                    <span className="badge">
                      {m.outcomes.length} options
                    </span>
                    {m.question.startsWith("Live E2E Verification:") && (
                      <span className="badge badge-orchid">E2E Proof</span>
                    )}
                  </div>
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
                </div>

                <h2 className="h-card">{m.question}</h2>

                {total > 0n ? (
                  <div className="stack-xs">
                    {ranked.slice(0, 4).map((opt) => (
                      <div key={opt.idx} className="stack-xs" style={{ gap: 3 }}>
                        <div className="row-between t-xs">
                          <span style={{ color: "#e4e4e7" }}>{opt.label}</span>
                          <span className="mono" style={{ color: "#ffffff" }}>
                            {opt.pct.toFixed(1)}%
                          </span>
                        </div>
                        <div className="odds-bar" style={{ height: 5 }}>
                          <div
                            className="odds-bar-yes"
                            style={{
                              width: `${opt.pct}%`,
                              opacity: opt.idx === ranked[0].idx ? 1 : 0.45,
                            }}
                          />
                        </div>
                      </div>
                    ))}
                    {ranked.length > 4 && (
                      <span className="t-xs subtle">+{ranked.length - 4} more outcomes</span>
                    )}
                  </div>
                ) : (
                  <div className="inner-panel stack-xs">
                    <div className="t-xs muted">
                      <Lock size={12} style={{ marginRight: 5, verticalAlign: "-2px" }} />
                      Batch-sealed until ≥{m.minBatchSize} trades
                      {m.minBatchDuration > 0
                        ? ` and ${Math.max(1, Math.round(m.minBatchDuration / 60))}m window`
                        : ""}
                    </div>
                    <div className="row" style={{ gap: 6 }}>
                      {m.outcomes.slice(0, 4).map((o) => (
                        <span key={o} className="badge">
                          {o}
                        </span>
                      ))}
                      {m.outcomes.length > 4 && (
                        <span className="t-xs subtle">+{m.outcomes.length - 4}</span>
                      )}
                    </div>
                  </div>
                )}

                <div className="row-between" style={{ marginTop: "auto" }}>
                  <span className="t-xs muted">
                    <Clock size={12} style={{ marginRight: 4, verticalAlign: "-2px" }} />
                    {m.status === "Open" ? formatCountdown(m.bettingDeadline, nowSec) : m.status}
                  </span>
                  <div className="row">
                    <div className="batch-dots" aria-hidden="true">
                      {Array.from({ length: dots }).map((_, i) => (
                        <span
                          key={i}
                          className={`batch-dot ${i < m.betsSinceSnapshot ? "is-filled" : ""}`}
                        />
                      ))}
                    </div>
                    <span className="t-xs mono muted">
                      {m.betsSinceSnapshot}/{m.minBatchSize}
                    </span>
                  </div>
                </div>

                <div
                  className="row-between t-sm"
                  style={{
                    borderTop: "1px solid var(--border-subtle)",
                    paddingTop: 12,
                    color: "#ffffff",
                  }}
                >
                  <span>
                    {m.totalBetCount} trades{total > 0n ? ` • ${formatUsdc(total, 0)} cUSDC` : ""}
                  </span>
                  <span className="row" style={{ gap: 4 }}>
                    Trade <ArrowRight size={13} />
                  </span>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
