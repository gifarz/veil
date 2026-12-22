import { useState } from "react";
import { Plus, Trash, Lock, Clock, WarningCircle, ArrowRight } from "@phosphor-icons/react";
import type { ResolutionType } from "../types";

interface Props {
  busy: boolean;
  isSim: boolean;
  connected: boolean;
  onConnect: () => void;
  onCreateMarket: (params: {
    question: string;
    outcomes: string[];
    resolutionType: ResolutionType;
    upperBoundsUsd?: string[];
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
  const [mode, setMode] = useState<"binary" | "multi">("multi");
  const [question, setQuestion] = useState("");
  const [outcomes, setOutcomes] = useState<string[]>([
    "Under $400",
    "$400 to $450",
    "$450 to $500",
    "$500 or above",
  ]);
  const [resType, setResType] = useState<ResolutionType>("ChainlinkBrackets");
  const [bounds, setBounds] = useState<string[]>(["400", "450", "500"]);
  const [batchSize, setBatchSize] = useState("3");
  const [durationSec, setDurationSec] = useState(1200);
  const [error, setError] = useState<string | null>(null);

  const switchMode = (next: "binary" | "multi") => {
    setMode(next);
    setError(null);
    if (next === "binary") {
      setOutcomes(["NO", "YES"]);
      setBounds(["450"]);
    } else {
      setOutcomes(["Under $400", "$400 to $450", "$450 to $500", "$500 or above"]);
      setBounds(["400", "450", "500"]);
    }
  };

  const addOption = () => {
    if (outcomes.length >= 8) return;
    setOutcomes((prev) => [...prev, `Option ${prev.length + 1}`]);
    setBounds((prev) => {
      const last = Number(prev[prev.length - 1] || "450");
      return [...prev, String(last + 50)];
    });
  };

  const removeOption = (idx: number) => {
    if (outcomes.length <= 2) return;
    setOutcomes((prev) => prev.filter((_, i) => i !== idx));
    setBounds((prev) => prev.slice(0, Math.max(1, outcomes.length - 2)));
  };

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
    const cleanOutcomes = outcomes.map((o) => o.trim());
    if (cleanOutcomes.some((o) => !o)) {
      setError("Every outcome option must have a label.");
      return;
    }
    const k = parseInt(batchSize || "3", 10);
    if (isNaN(k) || k < 3) {
      setError("Minimum batch size K must be at least 3.");
      return;
    }
    if (resType === "ChainlinkBrackets") {
      if (bounds.length !== cleanOutcomes.length - 1) {
        setError("Chainlink brackets require exactly N minus 1 price thresholds.");
        return;
      }
      for (let i = 0; i < bounds.length; i++) {
        const val = Number(bounds[i]);
        if (!val || val <= 0) {
          setError("Every threshold price must be a positive USD number.");
          return;
        }
        if (i > 0 && val <= Number(bounds[i - 1])) {
          setError("Thresholds must be strictly ascending.");
          return;
        }
      }
    }

    try {
      await onCreateMarket({
        question: question.trim(),
        outcomes: cleanOutcomes,
        resolutionType: resType,
        upperBoundsUsd: resType === "ChainlinkBrackets" ? bounds : [],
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
          VeilMarketV2 Permissionless Factory
        </span>
        <div className="page-header-copy">
          <h1 className="h-page vaultra-gradient-text">Create Confidential Market</h1>
          <p className="t-body">
            Launch a binary YES/NO market or a multi outcome market with 2 to 8 encrypted choices
            and trustless Chainlink price brackets.
          </p>
        </div>
      </div>

      <div className="terminal-grid">
        {/* Form */}
        <div className="glass-card stack-md">
          {/* Binary vs Multi-outcome toggle */}
          <div className="row-between">
            <span className="t-sm">Market format</span>
            <div className="tab-bar">
              <button
                type="button"
                className={`tab-btn ${mode === "binary" ? "is-active" : ""}`}
                onClick={() => switchMode("binary")}
              >
                Binary (2 options)
              </button>
              <button
                type="button"
                className={`tab-btn ${mode === "multi" ? "is-active" : ""}`}
                onClick={() => switchMode("multi")}
              >
                Multi outcome (2 to 8)
              </button>
            </div>
          </div>

          <div className="stack-xs">
            <label className="t-sm" htmlFor="cm-q">Market question</label>
            <input
              id="cm-q"
              className="input"
              placeholder="Where will BNB/USD close this Friday?"
              value={question}
              onChange={(e) => {
                setQuestion(e.target.value);
                setError(null);
              }}
            />
          </div>

          {/* Outcome editor */}
          <div className="stack-xs">
            <div className="row-between">
              <span className="t-sm">Outcome options ({outcomes.length}/8)</span>
              {mode === "multi" && (
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={outcomes.length >= 8}
                  onClick={addOption}
                >
                  <Plus size={13} /> Add option
                </button>
              )}
            </div>

            <div className="stack-xs">
              {outcomes.map((opt, idx) => (
                <div className="row" key={idx} style={{ flexWrap: "nowrap" }}>
                  <span className="t-xs mono subtle" style={{ minWidth: 18 }}>
                    {idx + 1}.
                  </span>
                  <input
                    className="input"
                    value={opt}
                    onChange={(e) => {
                      const val = e.target.value;
                      setOutcomes((prev) => prev.map((o, i) => (i === idx ? val : o)));
                    }}
                    placeholder={`Option ${idx + 1}`}
                  />
                  {mode === "multi" && outcomes.length > 2 && (
                    <button
                      type="button"
                      className="btn btn-sm"
                      aria-label={`Remove option ${idx + 1}`}
                      onClick={() => removeOption(idx)}
                    >
                      <Trash size={14} />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div className="grid-2">
            <div className="stack-xs">
              <label className="t-sm" htmlFor="cm-type">Resolution source</label>
              <select
                id="cm-type"
                className="select"
                value={resType}
                onChange={(e) => setResType(e.target.value as ResolutionType)}
              >
                <option value="ChainlinkBrackets">Chainlink BNB/USD brackets</option>
                <option value="ManualArbiter">Manual arbiter (your wallet)</option>
              </select>
            </div>
            <div className="stack-xs">
              <label className="t-sm" htmlFor="cm-batch">
                Trades per odds update (&ge; 3)
              </label>
              <input
                id="cm-batch"
                className="input mono"
                value={batchSize}
                onChange={(e) => setBatchSize(e.target.value)}
                placeholder="3"
              />
            </div>
          </div>

          {resType === "ChainlinkBrackets" && (
            <div className="inner-panel stack-xs">
              <span className="t-xs muted">
                Ascending USD cutoffs ({bounds.length} required for {outcomes.length} options)
              </span>
              <div className="row">
                {bounds.map((b, i) => (
                  <input
                    key={i}
                    className="input mono"
                    style={{ width: 96 }}
                    value={b}
                    aria-label={`Threshold ${i + 1} USD`}
                    onChange={(e) => {
                      const val = e.target.value;
                      setBounds((prev) => prev.map((x, idx) => (idx === i ? val : x)));
                    }}
                  />
                ))}
              </div>
              <span className="t-xs subtle">
                Price below cutoff 1 picks option 1; price above the last cutoff picks option{" "}
                {outcomes.length}.
              </span>
            </div>
          )}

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

        {/* Live Card Preview */}
        <aside className="sticky-col stack-sm">
          <span className="t-xs muted">Live market card preview</span>
          <div className="glass-card stack-md" style={{ borderColor: "var(--border-orchid)" }}>
            <div className="row-between">
              <div className="row">
                <span className="t-xs subtle mono">NEW</span>
                <span className="badge badge-blue">
                  {resType === "ChainlinkBrackets" ? "Chainlink brackets" : "Arbiter"}
                </span>
                <span className="badge">{outcomes.length} options</span>
              </div>
              <span className="badge badge-yes">Open</span>
            </div>

            <h2 className="h-card">
              {question.trim() || "Your confidential market question appears here"}
            </h2>

            <div className="inner-panel stack-xs">
              <div className="t-xs muted">
                <Lock size={12} style={{ marginRight: 5, verticalAlign: "-2px" }} />
                Batch-sealed until ≥{parsedBatch} trades &amp; {durationSec <= 1800 ? "1m" : "5m"} window
              </div>
              <div className="row" style={{ gap: 6 }}>
                {outcomes.map((o, idx) => (
                  <span key={`${o}-${idx}`} className="badge">
                    {o || `Option ${idx + 1}`}
                  </span>
                ))}
              </div>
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
