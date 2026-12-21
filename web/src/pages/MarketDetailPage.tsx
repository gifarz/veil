import { useEffect, useState } from "react";
import {
  ArrowLeft,
  Lock,
  CheckCircle,
  Clock,
  ArrowsClockwise,
  WarningCircle,
  TrendUp,
  TrendDown,
  ShieldCheck,
} from "@phosphor-icons/react";
import { formatUsdc, parseUsdc, shortAddr, shortHandle } from "../config/contracts";
import type { MarketData } from "../types";

export interface FheProgress {
  step: number;
  label: string;
}

interface Props {
  market: MarketData | null;
  bnbUsdPrice: bigint;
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
  onPlaceBet: (marketId: number, isYes: boolean, amount: bigint) => Promise<void>;
  onRevealBatchOdds: (marketId: number) => Promise<void>;
  onResolveAndSettle: (marketId: number, yesWon?: boolean) => Promise<void>;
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
  bnbUsdPrice,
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
  onPlaceBet,
  onRevealBatchOdds,
  onResolveAndSettle,
  onCancel,
}: Props) {
  const [side, setSide] = useState<boolean>(true);
  const [amountInput, setAmountInput] = useState("100");
  const [ticketError, setTicketError] = useState<string | null>(null);
  const [nowSec, setNowSec] = useState(() => Math.floor(Date.now() / 1000));

  useEffect(() => {
    const id = setInterval(() => setNowSec(Math.floor(Date.now() / 1000)), 10000);
    return () => clearInterval(id);
  }, []);

  if (!market) {
    return (
      <div className="page-shell stack-md page-enter">
        <button type="button" className="btn btn-pill btn-sm" style={{ width: "fit-content" }} onClick={onBack}>
          <ArrowLeft size={14} /> Back to markets
        </button>
        <div className="glass-card stack-sm" style={{ textAlign: "center", padding: 48 }}>
          <h1 className="h-card">Market not found</h1>
          <p className="t-sm muted">This market ID does not exist on the active network yet.</p>
        </div>
      </div>
    );
  }

  const snapTotal = market.publicSnapshotYes + market.publicSnapshotNo;
  const yesPct = snapTotal > 0n ? Number((market.publicSnapshotYes * 10000n) / snapTotal) / 100 : 50;
  const noPct = snapTotal > 0n ? 100 - yesPct : 50;
  const yesMult =
    snapTotal > 0n && market.publicSnapshotYes > 0n
      ? Number(snapTotal) / Number(market.publicSnapshotYes)
      : null;
  const noMult =
    snapTotal > 0n && market.publicSnapshotNo > 0n
      ? Number(snapTotal) / Number(market.publicSnapshotNo)
      : null;

  const canRevealBatch =
    market.snapshotPending ||
    (market.status === "Open" && market.betsSinceSnapshot >= market.minBatchSize);

  const isResolvable = nowSec >= market.resolutionTime || isSim;

  let estimatedPayout: string | null = null;
  try {
    const stake = parseUsdc(amountInput);
    const mult = side ? yesMult : noMult;
    if (mult && mult > 0) {
      estimatedPayout = `${formatUsdc(BigInt(Math.round(Number(stake) * mult)))} cUSDC`;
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
      await onPlaceBet(market.id, side, amt);
    } catch (err) {
      setTicketError((err as Error).message);
    }
  };

  const ctaLabel = () => {
    if (!isSim && !connected) return "Connect wallet to trade";
    if (!isSim && wrongChain) return "Switch to BNB Testnet";
    if (!operatorApproved) {
      return `Enable and place encrypted ${side ? "YES" : "NO"} trade`;
    }
    return `Place encrypted ${side ? "YES" : "NO"} trade`;
  };

  const dots = Math.min(Math.max(market.minBatchSize, 3), 8);

  return (
    <div className="page-shell stack-lg page-enter">
      {/* Breadcrumb & meta */}
      <div className="row-between">
        <button type="button" className="btn btn-pill btn-sm" onClick={onBack}>
          <ArrowLeft size={14} />
          All markets
        </button>

        <div className="row">
          <span className="badge badge-blue mono">
            BNB/USD ${(Number(bnbUsdPrice) / 1e8).toFixed(2)}
          </span>
          <button type="button" className="btn btn-pill btn-sm" onClick={onGoShield}>
            {cusdcBalance !== null ? `${formatUsdc(cusdcBalance)} cUSDC` : "Shield cUSDC"}
          </button>
        </div>
      </div>

      <div className="terminal-grid">
        {/* Left: Market Context, Batch Odds & Settlement */}
        <div className="stack-md">
          <div className="glass-card stack-md">
            <div className="row-between">
              <div className="row">
                <span className="badge badge-orchid mono">Market #{market.id}</span>
                <span className="badge badge-blue">
                  {market.resolutionType === "ChainlinkAboveOrEqual"
                    ? `Chainlink BNB >= $${(Number(market.targetPrice) / 1e8).toFixed(2)}`
                    : "Manual arbiter"}
                </span>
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
              <span>{market.totalBetCount} encrypted trades</span>
              <span>•</span>
              <span className="mono">Resolver {shortAddr(market.resolver)}</span>
            </div>
          </div>

          {/* K-Anonymous Batch Odds */}
          <div className="glass-card stack-md">
            <div className="row-between">
              <h2 className="h-card">K anonymous batch odds</h2>
              <span className="t-xs mono muted">
                {snapTotal > 0n
                  ? `Verified at bet #${market.lastSnapshotBetCount}`
                  : "Awaiting first batch"}
              </span>
            </div>

            {snapTotal > 0n ? (
              <div className="stack-sm">
                <div className="odds-bar" style={{ height: 12 }}>
                  <div className="odds-bar-yes" style={{ width: `${yesPct}%` }} />
                  <div className="odds-bar-no" style={{ width: `${noPct}%` }} />
                </div>
                <div className="row-between mono">
                  <div className="stack-xs" style={{ gap: 2 }}>
                    <span className="t-xs muted">YES pool</span>
                    <span style={{ color: "#ffffff", fontSize: 18, fontWeight: 600 }}>
                      {yesPct.toFixed(1)}%
                    </span>
                    <span className="t-xs subtle">{formatUsdc(market.publicSnapshotYes)} cUSDC</span>
                  </div>
                  <div className="stack-xs" style={{ gap: 2, textAlign: "right" }}>
                    <span className="t-xs muted">NO pool</span>
                    <span style={{ color: "#a1a1aa", fontSize: 18, fontWeight: 600 }}>
                      {noPct.toFixed(1)}%
                    </span>
                    <span className="t-xs subtle">{formatUsdc(market.publicSnapshotNo)} cUSDC</span>
                  </div>
                </div>
              </div>
            ) : (
              <div className="inner-panel t-sm muted">
                <Lock size={14} style={{ marginRight: 6, verticalAlign: "-2px" }} />
                Live pool totals remain encrypted until at least {market.minBatchSize} trades
                accumulate inside the current batch.
              </div>
            )}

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
                {market.snapshotPending ? "Finish odds reveal" : "Reveal batch odds"}
              </button>
            </div>

            {market.snapshotPending && (
              <div className="t-xs mono subtle">
                Frozen handle {shortHandle(market.pendingSnapshotYesHandle || "")}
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
                    {formatCountdown(market.resolutionTime, nowSec)}. Settlement opens at market
                    close.
                  </p>
                ) : market.resolutionType === "ChainlinkAboveOrEqual" ? (
                  <button
                    type="button"
                    className="btn btn-orchid"
                    disabled={busy}
                    onClick={() => onResolveAndSettle(market.id)}
                  >
                    Resolve and settle via Chainlink BNB/USD
                  </button>
                ) : (
                  <div className="row">
                    <button
                      type="button"
                      className="btn btn-yes"
                      style={{ flex: 1 }}
                      disabled={busy}
                      onClick={() => onResolveAndSettle(market.id, true)}
                    >
                      Settle YES
                    </button>
                    <button
                      type="button"
                      className="btn btn-no"
                      style={{ flex: 1 }}
                      disabled={busy}
                      onClick={() => onResolveAndSettle(market.id, false)}
                    >
                      Settle NO
                    </button>
                  </div>
                )}
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={busy}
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
                    Outcome locked: <strong>{market.outcome}</strong>. Pool totals await KMS
                    decryption signature verification.
                  </span>
                </div>
                <button
                  type="button"
                  className="btn btn-white"
                  disabled={busy}
                  onClick={() => onResolveAndSettle(market.id)}
                >
                  Finalize KMS settlement proof
                </button>
              </div>
            )}

            {market.status === "Settled" && (
              <div className="row-between">
                <span className="badge badge-orchid">
                  <CheckCircle size={13} weight="fill" />
                  Winner: {market.outcome}
                </span>
                <span className="t-xs mono muted">
                  YES {formatUsdc(market.settledYesPool)} / NO {formatUsdc(market.settledNoPool)} cUSDC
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

          {/* Protection summary */}
          <div className="grid-3">
            <div className="glass-card stack-xs">
              <ShieldCheck size={18} color="#FFFFFF" weight="duotone" />
              <span className="t-sm" style={{ fontWeight: 500 }}>Batch threshold</span>
              <span className="t-xs mono muted">K = {market.minBatchSize} min trades</span>
            </div>
            <div className="glass-card stack-xs">
              <Lock size={18} color="#D4D4D8" weight="duotone" />
              <span className="t-sm" style={{ fontWeight: 500 }}>Tail buffer</span>
              <span className="t-xs mono muted">{market.tailBuffer}s freeze</span>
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
                <Lock size={11} weight="fill" /> Zero leak
              </span>
            </div>

            {market.status !== "Open" ? (
              <div className="inner-panel stack-sm" style={{ textAlign: "center", padding: 24 }}>
                <p className="t-sm muted" style={{ margin: 0 }}>
                  Trading is closed for this market ({market.status}).
                </p>
                <button type="button" className="btn btn-white btn-sm" onClick={onGoPortfolio}>
                  Open Portfolio
                </button>
              </div>
            ) : (
              <>
                <div className="grid-2" style={{ gap: 10 }}>
                  <button
                    type="button"
                    className={`btn ${side ? "btn-yes" : ""}`}
                    style={{
                      padding: 14,
                      flexDirection: "column",
                      alignItems: "flex-start",
                    }}
                    onClick={() => setSide(true)}
                  >
                    <span className="row">
                      <TrendUp size={16} weight="bold" />
                      YES
                    </span>
                    <span className="t-xs mono">
                      {yesMult ? `${yesMult.toFixed(2)}x implied` : "Sealed odds"}
                    </span>
                  </button>

                  <button
                    type="button"
                    className={`btn ${!side ? "btn-no" : ""}`}
                    style={{
                      padding: 14,
                      flexDirection: "column",
                      alignItems: "flex-start",
                    }}
                    onClick={() => setSide(false)}
                  >
                    <span className="row">
                      <TrendDown size={16} weight="bold" />
                      NO
                    </span>
                    <span className="t-xs mono">
                      {noMult ? `${noMult.toFixed(2)}x implied` : "Sealed odds"}
                    </span>
                  </button>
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
                  style={{ width: "100%" }}
                  disabled={busy}
                  onClick={submitTrade}
                >
                  <Lock size={15} weight="bold" />
                  {ctaLabel()}
                </button>

                <p className="t-xs subtle" style={{ margin: 0 }}>
                  Both direction and amount are encrypted in your browser and updated symmetrically
                  onchain. Nobody can infer your side from calldata or gas usage.
                </p>
              </>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
