import { useState } from "react";
import { Plus, Lock, Clock, WarningCircle, ArrowRight } from "@phosphor-icons/react";

interface Props {
  busy: boolean;
  isSim: boolean;
  connected: boolean;
  onConnect: () => void;
  onCreateMarket: (params: {
    question: string;
    resolutionType: "ManualArbiter" | "ChainlinkAboveOrEqual";
    targetPriceUsd?: string;
    minBatchSize: number;
    durationSeconds: number;
  }) => Promise<void>;
}

const DURATIONS = [
  { label: "5 min demo", value: 300 },
  { label: "20 min demo", value: 1200 },
  { label: "1 hour", value: 3600 },
  { label: "24 hours", value: 86400 },
  { label: "30 days", value: 2592000 },
];

export function CreateMarketPage({
  busy,
  isSim,
  connected,
  onConnect,
  onCreateMarket,
}: Props) {
  const [question, setQuestion] = useState("");
  const [resType, setResType] = useState<"ManualArbiter" | "ChainlinkAboveOrEqual">(
    "ChainlinkAboveOrEqual"
  );
  const [targetUsd, setTargetUsd] = useState("450");
  const [batchSize, setBatchSize] = useState("3");
  const [durationSec, setDurationSec] = useState(1200);
  const [error, setError] = useState<string | null>(null);

  const parsedBatch = Math.max(3, parseInt(batchSize || "3", 10) || 3);
  const tailBuffer = durationSec <= 1800 ? 0 : 600;
  const durationLabel = DURATIONS.find((d) => d.value === durationSec)?.label || `${durationSec}s`;

  const submit = async () => {
    setError(null);
    if (!isSim && !connected) {
      onConnect();
      return;
    }
    if (!question.trim()) {
      setError("Enter a clear, verifiable question for this market.");
      return;
    }
    const k = parseInt(batchSize || "3", 10);
    if (isNaN(k) || k < 3) {
      setError("Minimum batch size K must be at least 3 to protect trader privacy.");
      return;
    }
    if (resType === "ChainlinkAboveOrEqual" && (!targetUsd || Number(targetUsd) <= 0)) {
      setError("Enter a valid positive target USD price.");
      return;
    }
    try {
      await onCreateMarket({
        question: question.trim(),
        resolutionType: resType,
        targetPriceUsd: targetUsd,
        minBatchSize: k,
        durationSeconds: durationSec,
      });
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <div className="page-shell stack-lg page-enter">
      <div className="page-header">
        <span className="badge badge-orchid">
          <Plus size={12} weight="bold" />
          Permissionless Factory
        </span>
        <div className="page-header-copy">
          <h1 className="h-page vaultra-gradient-text">Create Confidential Market</h1>
          <p className="t-body">
            Deploy a new encrypted prediction market on BNB Smart Chain Testnet with configurable K
            anonymity batch size and Chainlink or arbiter resolution.
          </p>
        </div>
      </div>

      <div className="terminal-grid">
        {/* Form */}
        <div className="glass-card stack-md">
          <div className="stack-xs">
            <label className="t-sm" htmlFor="cm-q">Market question</label>
            <input
              id="cm-q"
              className="input"
              placeholder="Will BNB/USD close at or above $480.00 this Friday?"
              value={question}
              onChange={(e) => {
                setQuestion(e.target.value);
                setError(null);
              }}
            />
          </div>

          <div className="grid-2">
            <div className="stack-xs">
              <label className="t-sm" htmlFor="cm-type">Resolution source</label>
              <select
                id="cm-type"
                className="select"
                value={resType}
                onChange={(e) =>
                  setResType(e.target.value as "ManualArbiter" | "ChainlinkAboveOrEqual")
                }
              >
                <option value="ChainlinkAboveOrEqual">Chainlink BNB/USD Feed</option>
                <option value="ManualArbiter">Manual Arbiter (your wallet)</option>
              </select>
            </div>

            {resType === "ChainlinkAboveOrEqual" ? (
              <div className="stack-xs">
                <label className="t-sm" htmlFor="cm-target">Target price (USD)</label>
                <input
                  id="cm-target"
                  className="input mono"
                  value={targetUsd}
                  onChange={(e) => setTargetUsd(e.target.value)}
                  placeholder="450"
                />
              </div>
            ) : (
              <div className="stack-xs">
                <span className="t-sm">Resolver</span>
                <div className="inner-panel t-xs muted" style={{ padding: "10px 12px" }}>
                  Connected wallet can settle YES/NO after deadline.
                </div>
              </div>
            )}
          </div>

          <div className="stack-xs">
            <span className="t-sm">Duration</span>
            <div className="row">
              {DURATIONS.map((d) => (
                <button
                  key={d.value}
                  type="button"
                  className={`btn btn-pill btn-sm ${durationSec === d.value ? "btn-orchid" : ""}`}
                  onClick={() => setDurationSec(d.value)}
                >
                  {d.label}
                </button>
              ))}
            </div>
          </div>

          <div className="stack-xs">
            <label className="t-sm" htmlFor="cm-batch">
              Minimum K anonymity batch size (must be &ge; 3)
            </label>
            <input
              id="cm-batch"
              className="input mono"
              value={batchSize}
              onChange={(e) => setBatchSize(e.target.value)}
              placeholder="3"
            />
            <span className="t-xs subtle">
              Aggregate odds decrypt only after this many new encrypted trades accumulate.
            </span>
          </div>

          {error && (
            <div className="banner banner-error" role="alert">
              <WarningCircle size={16} style={{ flexShrink: 0, marginTop: 2 }} />
              <span>{error}</span>
            </div>
          )}

          <button
            type="button"
            className="btn btn-pill btn-white btn-lg"
            style={{ width: "100%" }}
            disabled={busy}
            onClick={submit}
          >
            {!isSim && !connected ? "Connect wallet to deploy" : "Deploy confidential market"}
            <ArrowRight size={16} weight="bold" />
          </button>
        </div>

        {/* Live Preview */}
        <aside className="sticky-col stack-sm">
          <span className="t-xs muted">Live market card preview</span>
          <div className="glass-card stack-md" style={{ borderColor: "var(--border-orchid)" }}>
            <div className="row-between">
              <div className="row">
                <span className="t-xs subtle mono">NEW</span>
                <span className="badge badge-blue">
                  {resType === "ChainlinkAboveOrEqual"
                    ? `BNB >= $${targetUsd || "0"}`
                    : "Arbiter"}
                </span>
              </div>
              <span className="badge badge-yes">Open</span>
            </div>

            <h2 className="h-card">
              {question.trim() || "Your confidential market question appears here"}
            </h2>

            <div className="inner-panel t-xs muted" style={{ padding: "10px 12px" }}>
              <Lock size={12} style={{ marginRight: 5, verticalAlign: "-2px" }} />
              Odds sealed until batch of {parsedBatch} encrypted trades
            </div>

            <div className="row-between t-xs muted">
              <span>
                <Clock size={12} style={{ marginRight: 4, verticalAlign: "-2px" }} />
                {durationLabel}
              </span>
              <div className="row">
                <div className="batch-dots">
                  {Array.from({ length: Math.min(parsedBatch, 8) }).map((_, i) => (
                    <span key={i} className="batch-dot" />
                  ))}
                </div>
                <span className="mono">0/{parsedBatch}</span>
              </div>
            </div>

            <div className="row-between t-xs subtle" style={{ borderTop: "1px solid var(--border-subtle)", paddingTop: 10 }}>
              <span>Tail buffer: {tailBuffer}s</span>
              <span>Collateral: cUSDCMock</span>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
