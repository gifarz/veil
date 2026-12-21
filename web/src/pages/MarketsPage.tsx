import { useEffect, useState } from "react";
import {
  MagnifyingGlass,
  Plus,
  Clock,
  Lock,
  ArrowRight,
  Lightning,
} from "@phosphor-icons/react";
import { formatUsdc } from "../config/contracts";
import type { MarketData } from "../types";

interface Props {
  markets: MarketData[];
  loading: boolean;
  bnbUsdPrice: bigint;
  isSim: boolean;
  onOpenMarket: (marketId: number) => void;
  onCreateMarket: () => void;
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
  onOpenMarket,
  onCreateMarket,
}: Props) {
  const [filter, setFilter] = useState<"all" | "open" | "settled">("all");
  const [query, setQuery] = useState("");
  const [nowSec, setNowSec] = useState(() => Math.floor(Date.now() / 1000));

  useEffect(() => {
    const id = setInterval(() => setNowSec(Math.floor(Date.now() / 1000)), 10000);
    return () => clearInterval(id);
  }, []);

  const filtered = markets.filter((m) => {
    if (filter === "open" && m.status !== "Open" && m.status !== "Resolving") return false;
    if (filter === "settled" && m.status !== "Settled" && m.status !== "Cancelled") return false;
    if (query.trim() && !m.question.toLowerCase().includes(query.trim().toLowerCase())) {
      return false;
    }
    return true;
  });

  const openCount = markets.filter((m) => m.status === "Open").length;
  const totalBets = markets.reduce((acc, m) => acc + m.totalBetCount, 0);

  return (
    <div className="page-shell stack-lg page-enter">
      {/* Header */}
      <div className="row-between">
        <div className="page-header">
          <div className="row">
            <span className="badge badge-orchid">
              <Lightning size={12} weight="fill" />
              {isSim ? "Interactive demo" : "Live BSC Testnet 97"}
            </span>
            <span className="badge badge-blue mono">
              BNB/USD ${(Number(bnbUsdPrice) / 1e8).toFixed(2)}
            </span>
          </div>
          <div className="page-header-copy">
            <h1 className="h-page vaultra-gradient-text">Encrypted Markets</h1>
            <p className="t-body">
              Select any market to place a zero leak trade, reveal K anonymous batch odds, or
              verify settlement.
            </p>
          </div>
        </div>

        <button
          type="button"
          className="btn btn-pill btn-white"
          onClick={onCreateMarket}
        >
          <Plus size={15} weight="bold" />
          New market
        </button>
      </div>

      {/* Summary KPI strip */}
      <div className="grid-3">
        <div className="glass-card stack-xs">
          <span className="t-xs muted">Total markets</span>
          <span className="h-section mono">{markets.length}</span>
        </div>
        <div className="glass-card stack-xs">
          <span className="t-xs muted">Open for betting</span>
          <span className="h-section mono" style={{ color: "#ffffff" }}>
            {openCount}
          </span>
        </div>
        <div className="glass-card stack-xs">
          <span className="t-xs muted">Encrypted trades placed</span>
          <span className="h-section mono" style={{ color: "#d4d4d8" }}>
            {totalBets}
          </span>
        </div>
      </div>

      {/* Filters & Search */}
      <div className="row-between">
        <div className="tab-bar" role="tablist" aria-label="Filter markets">
          {(["all", "open", "settled"] as const).map((f) => (
            <button
              key={f}
              type="button"
              role="tab"
              aria-selected={filter === f}
              className={`tab-btn ${filter === f ? "is-active" : ""}`}
              onClick={() => setFilter(f)}
            >
              {f === "all" ? "All" : f === "open" ? "Open" : "Settled"}
            </button>
          ))}
        </div>

        <div style={{ position: "relative", minWidth: 260, flex: "0 1 320px" }}>
          <MagnifyingGlass
            size={15}
            color="#767887"
            style={{ position: "absolute", left: 12, top: "50%", transform: "translateY(-50%)" }}
          />
          <input
            className="input"
            style={{ paddingLeft: 36, borderRadius: "var(--r-full)" }}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search markets..."
            aria-label="Search markets"
          />
        </div>
      </div>

      {/* Market Card Grid */}
      {loading && markets.length === 0 ? (
        <div className="grid-3">
          <div className="skeleton" />
          <div className="skeleton" />
          <div className="skeleton" />
        </div>
      ) : filtered.length === 0 ? (
        <div className="glass-card stack-sm" style={{ textAlign: "center", padding: 48, alignItems: "center" }}>
          <h2 className="h-card">No markets match your filter</h2>
          <p className="t-sm muted">Clear your search or launch a brand new confidential market.</p>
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
        <div className="grid-3">
          {filtered.map((m) => {
            const st = m.publicSnapshotYes + m.publicSnapshotNo;
            const yp = st > 0n ? Number((m.publicSnapshotYes * 100n) / st) : null;
            const dots = Math.min(Math.max(m.minBatchSize, 3), 8);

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
                      {m.resolutionType === "ChainlinkAboveOrEqual"
                        ? `BNB >= $${(Number(m.targetPrice) / 1e8).toFixed(0)}`
                        : "Arbiter"}
                    </span>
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

                <h2 className="h-card" style={{ minHeight: 52 }}>
                  {m.question}
                </h2>

                {yp !== null ? (
                  <div className="stack-xs">
                    <div className="odds-bar">
                      <div className="odds-bar-yes" style={{ width: `${yp}%` }} />
                      <div className="odds-bar-no" style={{ width: `${100 - yp}%` }} />
                    </div>
                    <div className="row-between t-xs mono">
                      <span style={{ color: "#ffffff" }}>YES {yp}%</span>
                      <span className="subtle">{formatUsdc(st, 0)} cUSDC</span>
                      <span style={{ color: "#a1a1aa" }}>NO {100 - yp}%</span>
                    </div>
                  </div>
                ) : (
                  <div className="inner-panel t-xs muted" style={{ padding: "10px 12px" }}>
                    <Lock size={12} style={{ marginRight: 5, verticalAlign: "-2px" }} />
                    Odds sealed until batch of {m.minBatchSize} trades
                  </div>
                )}

                <div className="row-between" style={{ marginTop: "auto" }}>
                  <span className="t-xs muted">
                    <Clock size={12} style={{ marginRight: 4, verticalAlign: "-2px" }} />
                    {m.status === "Open"
                      ? formatCountdown(m.bettingDeadline, nowSec)
                      : m.status}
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
                  <span>{m.totalBetCount} encrypted trades</span>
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
