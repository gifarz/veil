import type { OddsSnapshotPoint } from "../types";

interface Props {
  outcomes: string[];
  snapshots: OddsSnapshotPoint[];
  fallbackPools?: bigint[];
  lastSnapshotBetCount?: number;
}

// Pure monochrome line hierarchy: solid white -> bright silver -> dashed mid gray -> dotted slate
const SERIES_STYLE: { stroke: string; dash?: string; width: number; opacity: number }[] = [
  { stroke: "#ffffff", width: 2.2, opacity: 1 },
  { stroke: "#d4d4d8", dash: "6 3", width: 1.9, opacity: 0.92 },
  { stroke: "#a1a1aa", dash: "2 3", width: 1.8, opacity: 0.85 },
  { stroke: "#71717a", dash: "10 4 2 4", width: 1.7, opacity: 0.8 },
  { stroke: "#e4e4e7", width: 1.5, opacity: 0.65 },
  { stroke: "#a1a1aa", width: 1.5, opacity: 0.55 },
  { stroke: "#71717a", width: 1.4, opacity: 0.5 },
  { stroke: "#52525b", width: 1.4, opacity: 0.5 },
];

export function OddsHistoryChart({
  outcomes,
  snapshots,
  fallbackPools,
  lastSnapshotBetCount = 0,
}: Props) {
  let seriesPoints: OddsSnapshotPoint[] = snapshots.filter(
    (s) => s.pools.reduce((a, b) => a + b, 0n) > 0n
  );

  // If on-chain logs did not include older snapshot blocks, synthesize from current verified pool state
  if (seriesPoints.length === 0 && fallbackPools && fallbackPools.reduce((a, b) => a + b, 0n) > 0n) {
    seriesPoints = [{ betCount: lastSnapshotBetCount || 3, pools: fallbackPools }];
  }

  if (seriesPoints.length === 0) {
    return (
      <div className="inner-panel stack-xs" style={{ textAlign: "center", padding: "28px 16px" }}>
        <span className="t-sm" style={{ color: "#e4e4e7" }}>
          Waiting for the first batch update
        </span>
        <span className="t-xs muted">
          Once a batch of trades completes, odds snapshots appear here as a step chart.
        </span>
      </div>
    );
  }

  const width = 640;
  const height = 210;
  const padL = 40;
  const padR = 18;
  const padT = 16;
  const padB = 28;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const pctMatrix = seriesPoints.map((pt) => {
    const total = pt.pools.reduce((a, b) => a + b, 0n);
    return outcomes.map((_, idx) => {
      if (total === 0n) return 0;
      return Number(((pt.pools[idx] ?? 0n) * 1000n) / total) / 10;
    });
  });

  // Always start from an even equal-prior baseline at trade #0 so step changes read clearly
  const equalPrior = outcomes.map(() => Math.round((1000 / Math.max(1, outcomes.length))) / 10);
  const fullPts = [
    { label: "Start", pcts: equalPrior },
    ...seriesPoints.map((pt, i) => ({
      label: pt.betCount === Number.MAX_SAFE_INTEGER ? "Final" : `#${pt.betCount}`,
      pcts: pctMatrix[i],
    })),
  ];

  const xFor = (i: number) => {
    if (fullPts.length <= 1) return padL + plotW;
    return padL + (i / (fullPts.length - 1)) * plotW;
  };
  const yFor = (pct: number) => padT + plotH - (Math.max(0, Math.min(100, pct)) / 100) * plotH;

  const buildStepPath = (idx: number) => {
    let d = `M ${xFor(0).toFixed(1)} ${yFor(fullPts[0].pcts[idx]).toFixed(1)}`;
    for (let i = 1; i < fullPts.length; i++) {
      const x = xFor(i);
      const prevY = yFor(fullPts[i - 1].pcts[idx]);
      const currY = yFor(fullPts[i].pcts[idx]);
      d += ` L ${x.toFixed(1)} ${prevY.toFixed(1)} L ${x.toFixed(1)} ${currY.toFixed(1)}`;
    }
    return d;
  };

  const latest = fullPts[fullPts.length - 1];

  return (
    <div className="stack-sm">
      <div style={{ width: "100%", overflowX: "auto" }}>
        <svg
          viewBox={`0 0 ${width} ${height}`}
          style={{ width: "100%", height: "auto", display: "block" }}
          role="img"
          aria-label="Batch odds history step chart"
        >
          {/* Horizontal gridlines */}
          {[0, 25, 50, 75, 100].map((tick) => {
            const y = yFor(tick);
            return (
              <g key={tick}>
                <line
                  x1={padL}
                  y1={y}
                  x2={width - padR}
                  y2={y}
                  stroke="rgba(255,255,255,0.08)"
                  strokeWidth="1"
                />
                <text
                  x={padL - 8}
                  y={y + 4}
                  fill="#71717a"
                  fontSize="10"
                  fontFamily="Geist Mono, monospace"
                  textAnchor="end"
                >
                  {tick}%
                </text>
              </g>
            );
          })}

          {/* Step lines per outcome */}
          {outcomes.map((label, idx) => {
            const st = SERIES_STYLE[idx % SERIES_STYLE.length];
            const lastX = xFor(fullPts.length - 1);
            const lastY = yFor(latest.pcts[idx]);
            return (
              <g key={`${label}-${idx}`}>
                <path
                  d={buildStepPath(idx)}
                  fill="none"
                  stroke={st.stroke}
                  strokeWidth={st.width}
                  strokeDasharray={st.dash}
                  opacity={st.opacity}
                  strokeLinejoin="round"
                />
                <circle
                  cx={lastX}
                  cy={lastY}
                  r="3.2"
                  fill={st.stroke}
                  opacity={st.opacity}
                />
              </g>
            );
          })}

          {/* X-axis batch labels */}
          {fullPts.map((pt, i) => (
            <text
              key={`${pt.label}-${i}`}
              x={xFor(i)}
              y={height - 8}
              fill="#71717a"
              fontSize="10"
              fontFamily="Geist Mono, monospace"
              textAnchor={i === 0 ? "start" : i === fullPts.length - 1 ? "end" : "middle"}
            >
              {pt.label}
            </text>
          ))}
        </svg>
      </div>

      {/* Monochrome line legend */}
      <div className="row" style={{ gap: 14 }}>
        {outcomes.map((label, idx) => {
          const st = SERIES_STYLE[idx % SERIES_STYLE.length];
          return (
            <div key={`${label}-${idx}`} className="row" style={{ gap: 6 }}>
              <svg width="22" height="8" aria-hidden="true">
                <line
                  x1="0"
                  y1="4"
                  x2="22"
                  y2="4"
                  stroke={st.stroke}
                  strokeWidth={st.width}
                  strokeDasharray={st.dash}
                  opacity={st.opacity}
                />
              </svg>
              <span className="t-xs muted">
                {label}{" "}
                <strong className="mono" style={{ color: "#ffffff", fontWeight: 500 }}>
                  {latest.pcts[idx].toFixed(0)}%
                </strong>
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
