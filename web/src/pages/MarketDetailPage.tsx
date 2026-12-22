import { useEffect, useState } from "react";
import {
  ArrowLeft,
  ArrowSquareOut,
  Lock,
  Eye,
  CheckCircle,
  Clock,
  ArrowsClockwise,
  WarningCircle,
  ShieldCheck,
  ChartLineUp,
  Pulse,
} from "@phosphor-icons/react";
import {
  ADDRESSES,
  BSC_TESTNET_FAUCET_URL,
  bscScanAddress,
  bscScanTx,
  formatUsdc,
  parseUsdc,
  shortAddr,
  shortHandle,
} from "../config/contracts";
import { OddsHistoryChart } from "../components/OddsHistoryChart";
import type { MarketData, MarketHistory, PositionHandles } from "../types";

export interface FheProgress {
  step: number;
  label: string;
}

interface Props {
  market: MarketData | null;
  history: MarketHistory | null;
  positionHandles: PositionHandles | null;
  bnbUsdPrice: bigint;
  nativeBalance: bigint;
  cusdcBalance: bigint | null;
  busy: boolean;
  fheProgress: FheProgress;
  isSim: boolean;
  connected: boolean;
  wrongChain: boolean;
  operatorApproved: boolean;
  onBack: () => void;
  onGoShield: () => void;
  onGoPortfolio: () => void;
  onConnect: () => void;
  onSwitchChain: () => void;
  onRefreshHistory: (marketId: number) => void;
  onPlaceBet: (marketId: number, outcomeIndex: number, amount: bigint) => Promise<void>;
  onRevealBatchOdds: (marketId: number) => Promise<void>;
  onResolveAndSettle: (marketId: number, winningOutcome?: number) => Promise<void>;
  onCancel: (marketId: number) => Promise<void>;
}

const PROGRESS_LABELS = ["Encrypting", "ZK proof", "Confirming", "Sealed"];

function formatCountdown(targetSec: number, nowSec: number): string {
  const diff = targetSec - nowSec;
  if (diff <= 0) return "Ready to resolve";
  const d = Math.floor(diff / 86400);
  const h = Math.floor((diff % 86400) / 3600);
  const m = Math.floor((diff % 3600) / 60);
  if (d > 0) return `Closes in ${d}d ${h}h`;
  if (h > 0) return `Closes in ${h}h ${m}m`;
  if (m > 0) return `Closes in ${m}m`;
  return `Closes in ${diff}s`;
}

export function MarketDetailPage({
  market,
  history,
  positionHandles,
  bnbUsdPrice,
  nativeBalance,
  cusdcBalance,
  busy,
  fheProgress,
  isSim,
  connected,
  wrongChain,
  operatorApproved,
  onBack,
  onGoShield,
  onGoPortfolio,
  onConnect,
  onSwitchChain,
  onRefreshHistory,
  onPlaceBet,
  onRevealBatchOdds,
  onResolveAndSettle,
  onCancel,
}: Props) {
  const [selectedOutcome, setSelectedOutcome] = useState<number>(0);
  const [resolveChoice, setResolveChoice] = useState<number>(0);
  const [amountInput, setAmountInput] = useState("100");
  const [ticketError, setTicketError] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<"private" | "public">("private");
  const [nowSec, setNowSec] = useState(() => Math.floor(Date.now() / 1000));

  useEffect(() => {
    setSelectedOutcome(0);
    setResolveChoice(0);
  }, [market?.id]);

  useEffect(() => {
    const id = setInterval(() => setNowSec(Math.floor(Date.now() / 1000)), 10000);
    return () => clearInterval(id);
  }, []);

  if (!market) {
    return (
      <div className="page-shell stack-md page-enter">
        <button
          type="button"
          className="btn btn-pill btn-sm"
          style={{ width: "fit-content" }}
          onClick={onBack}
        >
          <ArrowLeft size={14} /> Back to markets
        </button>
        <div className="glass-card stack-sm" style={{ textAlign: "center", padding: 48 }}>
          <h1 className="h-card">Market not found</h1>
          <p className="t-sm muted">This market ID does not exist on the active network yet.</p>
        </div>
      </div>
    );
  }

  const snapTotal = market.publicSnapshotPools.reduce((a, b) => a + b, 0n);
  const selectedPool = market.publicSnapshotPools[selectedOutcome] ?? 0n;
  const selectedMult =
    snapTotal > 0n && selectedPool > 0n ? Number(snapTotal) / Number(selectedPool) : null;

  const batchReadyAt = market.batchOpenedAt + market.minBatchDuration;
  const batchWaitSec = isSim ? 0 : Math.max(0, batchReadyAt - nowSec);
  const canRevealBatch =
    market.snapshotPending ||
    (market.status === "Open" &&
      market.betsSinceSnapshot >= market.minBatchSize &&
      batchWaitSec === 0);

  const isResolvable = nowSec >= market.resolutionTime || isSim;
  const needsGas = !isSim && connected && nativeBalance === 0n;

  let estimatedPayout: string | null = null;
  try {
    const stake = parseUsdc(amountInput);
    if (selectedMult && selectedMult > 0) {
      estimatedPayout = `${formatUsdc(BigInt(Math.round(Number(stake) * selectedMult)))} cUSDC`;
    }
  } catch {
    estimatedPayout = null;
  }

  const addChip = (delta: number) => {
    const cur = parseFloat(amountInput || "0");
    setAmountInput(String(isNaN(cur) ? delta : cur + delta));
    setTicketError(null);
  };

  const submitTrade = async () => {
    setTicketError(null);
    if (!isSim && !connected) {
      onConnect();
      return;
    }
    if (!isSim && wrongChain) {
      onSwitchChain();
      return;
    }
    try {
      const amt = parseUsdc(amountInput);
      await onPlaceBet(market.id, selectedOutcome, amt);
    } catch (err) {
      setTicketError((err as Error).message);
    }
  };

  const ctaLabel = () => {
    if (!isSim && !connected) return "Connect wallet to trade";
    if (!isSim && wrongChain) return "Switch to BNB Testnet";
    const label = market.outcomes[selectedOutcome] || `Option ${selectedOutcome}`;
    if (!operatorApproved) return `Enable & bet on ${label}`;
    return `Place encrypted bet on ${label}`;
  };

  const dots = Math.min(Math.max(market.minBatchSize, 3), 8);
  const events = history?.events ?? [];
  const snapshots = history?.snapshots ?? [];

  return (
    <div className="page-shell stack-lg page-enter">
      <div className="row-between">
        <button type="button" className="btn btn-pill btn-sm" onClick={onBack}>
          <ArrowLeft size={14} />
          All markets
        </button>

        <div className="row" style={{ gap: 8 }}>
          <div className="tab-bar" role="tablist" aria-label="Visibility view">
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === "private"}
              className={`tab-btn ${viewMode === "private" ? "is-active" : ""}`}
              onClick={() => setViewMode("private")}
            >
              <Lock size={12} weight="fill" /> Your view
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === "public"}
              className={`tab-btn ${viewMode === "public" ? "is-active" : ""}`}
              onClick={() => setViewMode("public")}
            >
              <Eye size={12} /> Public view
            </button>
          </div>

          <span className="badge badge-blue mono">
            BNB/USD ${(Number(bnbUsdPrice) / 1e8).toFixed(2)}
          </span>
          <button type="button" className="btn btn-pill btn-sm" onClick={onGoShield}>
            {cusdcBalance !== null ? `${formatUsdc(cusdcBalance)} cUSDC` : "Shield cUSDC"}
          </button>
        </div>
      </div>

      {viewMode === "public" && (
        <div className="banner banner-orchid">
          <Eye size={16} style={{ flexShrink: 0, marginTop: 2 }} />
          <div className="row-between" style={{ flex: 1, gap: 12 }}>
            <span>
              <strong>Public view (what BscScan sees):</strong> Anyone can see that wallets placed
              sealed trades, but individual choices, stakes, and live batch odds stay completely
              redacted.
            </span>
            <a
              className="btn btn-pill btn-sm"
              href={
                history?.lastBetTxByUser
                  ? bscScanTx(history.lastBetTxByUser)
                  : bscScanAddress(ADDRESSES.VEIL_MARKET || "")
              }
              target="_blank"
              rel="noreferrer"
            >
              {history?.lastBetTxByUser ? "View tx on BscScan" : "View contract on BscScan"}{" "}
              <ArrowSquareOut size={12} />
            </a>
          </div>
        </div>
      )}

      <div className="terminal-grid">
        {/* Left: Market Context, Odds Breakdown, Step Chart, Activity Feed & Settlement */}
        <div className="stack-md">
          <div className="glass-card stack-md">
            <div className="row-between">
              <div className="row">
                <span className="badge badge-orchid mono">Market #{market.id}</span>
                <span className="badge badge-blue">
                  {market.resolutionType === "ChainlinkBrackets"
                    ? "Chainlink brackets"
                    : "Manual arbiter"}
                </span>
                <span className="badge">{market.outcomes.length} options</span>
              </div>
              <span
                className={`badge ${
                  market.status === "Open"
                    ? "badge-yes"
                    : market.status === "Settled"
                    ? "badge-orchid"
                    : "badge-no"
                }`}
              >
                {market.status}
              </span>
            </div>

            <h1 className="h-page" style={{ fontSize: "clamp(24px, 2.6vw, 34px)" }}>
              {market.question}
            </h1>

            <div className="row muted t-sm">
              <span>
                <Clock size={14} style={{ marginRight: 5, verticalAlign: "-2px" }} />
                {market.status === "Open"
                  ? formatCountdown(market.bettingDeadline, nowSec)
                  : market.status}
              </span>
              <span>•</span>
              <span>{market.totalBetCount} sealed trades</span>
              <span>•</span>
              <span className="mono">Resolver {shortAddr(market.resolver)}</span>
            </div>
          </div>

          {/* Batch Odds Breakdown */}
          <div className="glass-card stack-md">
            <div className="row-between">
              <div className="stack-xs">
                <h2 className="h-card">Outcomes &amp; batch odds</h2>
                <span className="t-xs muted">
                  Batch-sealed odds update after ≥{market.minBatchSize} trades
                  {market.minBatchDuration > 0
                    ? ` and ${Math.max(1, Math.round(market.minBatchDuration / 60))}m window`
                    : ""}
                  . Stronger with larger crowds.
                </span>
              </div>
              <span className="t-xs mono muted">
                {snapTotal > 0n
                  ? `${formatUsdc(snapTotal)} cUSDC • trade #${market.lastSnapshotBetCount}`
                  : "Awaiting first batch"}
              </span>
            </div>

            <div className="stack-sm">
              {market.outcomes.map((label, idx) => {
                const pool = market.publicSnapshotPools[idx] ?? 0n;
                const pct = snapTotal > 0n ? Number((pool * 1000n) / snapTotal) / 10 : 0;
                const mult =
                  snapTotal > 0n && pool > 0n ? Number(snapTotal) / Number(pool) : null;
                const isSelected = selectedOutcome === idx;
                const isWinner = market.status === "Settled" && market.winningOutcome === idx;

                return (
                  <button
                    key={`${label}-${idx}`}
                    type="button"
                    className="inner-panel stack-xs"
                    style={{
                      width: "100%",
                      textAlign: "left",
                      cursor: market.status === "Open" ? "pointer" : "default",
                      borderColor: isWinner
                        ? "#ffffff"
                        : isSelected && market.status === "Open"
                        ? "#ffffff"
                        : "var(--border-subtle)",
                      background:
                        isWinner || (isSelected && market.status === "Open")
                          ? "rgba(255,255,255,0.08)"
                          : "rgba(0,0,0,0.68)",
                    }}
                    onClick={() => {
                      if (market.status === "Open") setSelectedOutcome(idx);
                    }}
                  >
                    <div className="row-between">
                      <div className="row">
                        <span className="t-xs mono subtle">{idx + 1}.</span>
                        <span style={{ fontWeight: 500, color: "#ffffff" }}>{label}</span>
                        {isWinner && (
                          <span className="badge badge-yes">
                            <CheckCircle size={11} weight="fill" /> Winner
                          </span>
                        )}
                      </div>
                      <div className="row mono t-xs">
                        {snapTotal > 0n ? (
                          <>
                            <span className="subtle">{formatUsdc(pool, 0)} cUSDC</span>
                            {mult && <span className="muted">{mult.toFixed(2)}x</span>}
                            <span
                              style={{
                                color: "#ffffff",
                                fontWeight: 600,
                                minWidth: 44,
                                textAlign: "right",
                              }}
                            >
                              {pct.toFixed(1)}%
                            </span>
                          </>
                        ) : (
                          <span className="subtle">Sealed</span>
                        )}
                      </div>
                    </div>
                    {snapTotal > 0n && (
                      <div className="odds-bar" style={{ height: 6 }}>
                        <div className="odds-bar-yes" style={{ width: `${pct}%` }} />
                      </div>
                    )}
                  </button>
                );
              })}
            </div>

            <div className="inner-panel row-between">
              <div className="row">
                <div className="batch-dots" aria-hidden="true">
                  {Array.from({ length: dots }).map((_, i) => (
                    <span
                      key={i}
                      className={`batch-dot ${i < market.betsSinceSnapshot ? "is-filled" : ""}`}
                    />
                  ))}
                </div>
                <span className="t-xs mono muted">
                  {market.betsSinceSnapshot}/{market.minBatchSize} in current batch
                </span>
              </div>
              <button
                type="button"
                className="btn btn-sm btn-orchid"
                disabled={busy || !canRevealBatch}
                onClick={() => onRevealBatchOdds(market.id)}
              >
                <ArrowsClockwise size={13} />
                {market.snapshotPending
                  ? "Finish odds reveal"
                  : batchWaitSec > 0 && market.betsSinceSnapshot >= market.minBatchSize
                  ? `Batch window ${batchWaitSec}s`
                  : "Reveal batch odds"}
              </button>
            </div>

            {market.snapshotPending && market.pendingSnapshotHandles?.[0] && (
              <div className="t-xs mono subtle">
                Frozen handle {shortHandle(market.pendingSnapshotHandles[0])} (+
                {Math.max(0, market.pendingSnapshotHandles.length - 1)} more)
              </div>
            )}

            {/* Public view redacted position handles preview */}
            {viewMode === "public" && positionHandles?.hasPosition && (
              <div className="inner-panel stack-xs">
                <span className="t-xs subtle">Your onchain ciphertext handles (as BscScan sees them)</span>
                {positionHandles.stakeHandles.map((h, i) => (
                  <div key={i} className="t-xs mono row-between">
                    <span className="muted">Slot #{i}</span>
                    <span className="subtle">{shortHandle(h)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Odds History Step Chart */}
          <div className="glass-card stack-md">
            <div className="row-between">
              <div className="row" style={{ gap: 8 }}>
                <ChartLineUp size={18} weight="duotone" color="#FFFFFF" />
                <h2 className="h-card">Batch odds history</h2>
              </div>
              <span className="t-xs mono muted">
                {snapshots.length > 0 ? `${snapshots.length} verified batch(es)` : "Step chart"}
              </span>
            </div>
            <OddsHistoryChart
              outcomes={market.outcomes}
              snapshots={snapshots}
              fallbackPools={market.publicSnapshotPools}
              lastSnapshotBetCount={market.lastSnapshotBetCount}
            />
          </div>

          {/* Live Activity Feed of Sealed Trades */}
          <div className="glass-card stack-md">
            <div className="row-between">
              <div className="row" style={{ gap: 8 }}>
                <Pulse size={18} weight="duotone" color="#FFFFFF" />
                <h2 className="h-card">Sealed trade activity</h2>
              </div>
              {!isSim && (
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => onRefreshHistory(market.id)}
                >
                  <ArrowsClockwise size={12} /> Refresh
                </button>
              )}
            </div>

            {events.length === 0 ? (
              <div className="inner-panel t-sm muted" style={{ textAlign: "center", padding: 20 }}>
                No recent sealed trades indexed yet. Place the first trade to start the batch!
              </div>
            ) : (
              <div className="activity-feed">
                {events.map((ev) => (
                  <div key={ev.id} className="activity-row">
                    <div className="stack-xs" style={{ gap: 2 }}>
                      <div className="row" style={{ gap: 6 }}>
                        <span
                          className={`badge ${
                            ev.kind === "snapshot" || ev.kind === "settled"
                              ? "badge-yes"
                              : "badge-orchid"
                          }`}
                          style={{ padding: "2px 7px", fontSize: 10 }}
                        >
                          {ev.kind === "bet"
                            ? "Sealed"
                            : ev.kind === "snapshot"
                            ? "Batch"
                            : ev.kind === "settled"
                            ? "Settled"
                            : ev.kind === "claimed"
                            ? "Claim"
                            : "Cancel"}
                        </span>
                        <span className="t-sm" style={{ color: "#ffffff" }}>
                          {ev.summary}
                        </span>
                      </div>
                      {ev.detail && <span className="t-xs mono muted">{ev.detail}</span>}
                    </div>

                    {ev.txHash && (
                      <a
                        className="t-xs mono muted"
                        href={bscScanTx(ev.txHash)}
                        target="_blank"
                        rel="noreferrer"
                      >
                        BscScan <ArrowSquareOut size={11} style={{ verticalAlign: "-1px" }} />
                      </a>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Resolution & Settlement */}
          <div className="glass-card stack-md">
            <h2 className="h-card">Resolution and settlement</h2>

            {market.status === "Open" && (
              <div className="stack-sm">
                {!isResolvable ? (
                  <p className="t-sm muted" style={{ margin: 0 }}>
                    {formatCountdown(market.resolutionTime, nowSec)}. Settlement opens at close.
                  </p>
                ) : market.resolutionType === "ChainlinkBrackets" ? (
                  <button
                    type="button"
                    className="btn btn-orchid"
                    disabled={busy || needsGas}
                    onClick={() => onResolveAndSettle(market.id)}
                  >
                    Resolve and settle via Chainlink BNB/USD
                  </button>
                ) : (
                  <div className="stack-sm">
                    <label className="t-xs muted" htmlFor="resolve-winner-select">
                      Select winning outcome
                    </label>
                    <select
                      id="resolve-winner-select"
                      className="select"
                      value={resolveChoice}
                      onChange={(e) => setResolveChoice(Number(e.target.value))}
                    >
                      {market.outcomes.map((label, idx) => (
                        <option key={label} value={idx}>
                          {idx + 1}. {label}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      className="btn btn-white"
                      disabled={busy || needsGas}
                      onClick={() => onResolveAndSettle(market.id, resolveChoice)}
                    >
                      Settle winning outcome: {market.outcomes[resolveChoice]}
                    </button>
                  </div>
                )}
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={busy || needsGas}
                  onClick={() => onCancel(market.id)}
                >
                  Cancel market for private refund
                </button>
              </div>
            )}

            {market.status === "Resolving" && (
              <div className="stack-sm">
                <div className="banner banner-orchid">
                  <span>
                    Winner locked: <strong>{market.outcomes[market.winningOutcome]}</strong>. All{" "}
                    {market.outcomes.length} pool handles await KMS verification.
                  </span>
                </div>
                <button
                  type="button"
                  className="btn btn-white"
                  disabled={busy || needsGas}
                  onClick={() => onResolveAndSettle(market.id)}
                >
                  Finalize KMS settlement proof
                </button>
              </div>
            )}

            {market.status === "Settled" && (
              <div className="row-between">
                <span className="badge badge-yes">
                  <CheckCircle size={13} weight="fill" />
                  Winner: {market.outcomes[market.winningOutcome]}
                </span>
                <button type="button" className="btn btn-white btn-sm" onClick={onGoPortfolio}>
                  Claim in Portfolio
                </button>
              </div>
            )}

            {market.status === "Cancelled" && (
              <div className="banner banner-error">
                <span>
                  Market cancelled. Visit Portfolio to claim a 100% private refund in cUSDC.
                </span>
              </div>
            )}
          </div>

          <div className="grid-3">
            <div className="glass-card stack-xs">
              <ShieldCheck size={18} color="#FFFFFF" weight="duotone" />
              <span className="t-sm" style={{ fontWeight: 500 }}>Symmetric loop</span>
              <span className="t-xs mono muted">All {market.outcomes.length} slots updated</span>
            </div>
            <div className="glass-card stack-xs">
              <Lock size={18} color="#D4D4D8" weight="duotone" />
              <span className="t-sm" style={{ fontWeight: 500 }}>Index guard</span>
              <span className="t-xs mono muted">Invalid index = 0 tx</span>
            </div>
            <div className="glass-card stack-xs">
              <CheckCircle size={18} color="#FFFFFF" weight="duotone" />
              <span className="t-sm" style={{ fontWeight: 500 }}>Overflow proof</span>
              <span className="t-xs mono muted">euint128 math</span>
            </div>
          </div>
        </div>

        {/* Right: Sticky Zero-Leak Order Ticket */}
        <aside className="sticky-col">
          <div className="glass-card stack-md">
            <div className="row-between">
              <h2 className="h-card">Place encrypted trade</h2>
              <span className="badge badge-orchid">
                <Lock size={11} weight="fill" /> Encrypted
              </span>
            </div>

            {needsGas && (
              <div className="banner banner-error">
                <WarningCircle size={16} style={{ flexShrink: 0, marginTop: 2 }} />
                <div className="stack-xs" style={{ gap: 6 }}>
                  <span className="t-xs">
                    Your wallet needs test BNB (tBNB) for gas on Chain 97.
                  </span>
                  <a
                    className="btn btn-pill btn-white btn-sm"
                    style={{ width: "fit-content" }}
                    href={BSC_TESTNET_FAUCET_URL}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Open tBNB faucet <ArrowSquareOut size={12} />
                  </a>
                </div>
              </div>
            )}

            {market.status !== "Open" ? (
              <div className="inner-panel stack-sm" style={{ textAlign: "center", padding: 24 }}>
                <p className="t-sm muted" style={{ margin: 0 }}>
                  Trading is closed ({market.status}).
                </p>
                <button type="button" className="btn btn-white btn-sm" onClick={onGoPortfolio}>
                  Open Portfolio
                </button>
              </div>
            ) : (
              <>
                <div className="stack-xs">
                  <span className="t-xs muted">Select outcome (sealed before leaving your browser)</span>
                  <div className="stack-xs">
                    {market.outcomes.map((label, idx) => {
                      const active = selectedOutcome === idx;
                      return (
                        <button
                          key={`${label}-${idx}`}
                          type="button"
                          className={`btn ${active ? "btn-yes" : ""}`}
                          style={{
                            width: "100%",
                            justifyContent: "space-between",
                            padding: "10px 14px",
                          }}
                          onClick={() => setSelectedOutcome(idx)}
                        >
                          <span>
                            {idx + 1}. {label}
                          </span>
                          <span className="t-xs mono muted">
                            {snapTotal > 0n && (market.publicSnapshotPools[idx] ?? 0n) > 0n
                              ? `${(
                                  Number(snapTotal) /
                                  Number(market.publicSnapshotPools[idx])
                                ).toFixed(2)}x`
                              : "Sealed"}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="stack-xs">
                  <div className="row-between">
                    <label className="t-xs muted" htmlFor="ticket-stake">
                      Stake amount (cUSDC)
                    </label>
                    <div className="row" style={{ gap: 4 }}>
                      {[25, 100, 250, 500].map((v) => (
                        <button
                          key={v}
                          type="button"
                          className="btn btn-sm"
                          style={{ padding: "3px 8px", fontSize: 11 }}
                          onClick={() => addChip(v)}
                        >
                          +{v}
                        </button>
                      ))}
                    </div>
                  </div>
                  <input
                    id="ticket-stake"
                    className="input mono"
                    value={amountInput}
                    onChange={(e) => {
                      setAmountInput(e.target.value);
                      setTicketError(null);
                    }}
                    placeholder="100"
                  />
                  {estimatedPayout && (
                    <div className="row-between t-xs muted" style={{ paddingTop: 4 }}>
                      <span>Est. payout (from last batch)</span>
                      <span className="mono" style={{ color: "#ffffff" }}>
                        {estimatedPayout}
                      </span>
                    </div>
                  )}
                </div>

                {fheProgress.step > 0 && (
                  <div className="stack-xs" aria-live="polite">
                    <div className="t-xs" style={{ color: "#ffffff" }}>
                      {fheProgress.label}
                    </div>
                    <div className="progress-strip">
                      {PROGRESS_LABELS.map((lbl, idx) => {
                        const n = idx + 1;
                        const cls =
                          fheProgress.step > n
                            ? "is-done"
                            : fheProgress.step === n
                            ? "is-active"
                            : "";
                        return (
                          <div key={lbl} className={`progress-step ${cls}`}>
                            {n}. {lbl}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {ticketError && (
                  <div className="banner banner-error" role="alert">
                    <WarningCircle size={16} style={{ flexShrink: 0, marginTop: 2 }} />
                    <span>{ticketError}</span>
                  </div>
                )}

                <button
                  type="button"
                  className="btn btn-pill btn-white btn-lg"
                  style={{ width: "100%", whiteSpace: "normal", textAlign: "center" }}
                  disabled={busy || needsGas}
                  onClick={submitTrade}
                >
                  <Lock size={15} weight="bold" />
                  {ctaLabel()}
                </button>

                <p className="t-xs subtle" style={{ margin: 0 }}>
                  {viewMode === "public" ? (
                    <>
                      Public view: onchain observers see only{" "}
                      <span className="redacted-val">your choice &amp; amount</span> written evenly
                      across all {market.outcomes.length} slots.
                    </>
                  ) : (
                    <>
                      Your choice and stake are encrypted inside your browser (takes ~15–30s on
                      first trade) and written evenly across all {market.outcomes.length} slots.
                    </>
                  )}
                </p>
              </>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
