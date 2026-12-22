import { useEffect, useRef } from "react";
import {
  ArrowRight,
  Lock,
  ShieldCheck,
  Stack,
  Briefcase,
  Lightning,
  Coins,
  Play,
} from "@phosphor-icons/react";
import { formatUsdc } from "../config/contracts";
import { BnbLogo, ChainlinkLogo, CusdcLogo, ZamaFheLogo } from "./TokenLogos";
import type { AppRoute } from "../lib/router";
import type { MarketData } from "../types";

interface Props {
  isLive: boolean;
  marketCount: number;
  featuredMarket: MarketData | null;
  bnbUsdPrice: bigint;
  onNavigate: (next: AppRoute) => void;
  onTryDemo: () => void;
}

interface SpherePoint {
  x: number;
  y: number;
  z: number;
  size: number;
  phase: number;
}

function buildFibonacciSphere(count: number): SpherePoint[] {
  const pts: SpherePoint[] = [];
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < count; i++) {
    const y = 1 - (i / (count - 1)) * 2;
    const radiusAtY = Math.sqrt(Math.max(0, 1 - y * y));
    const theta = golden * i;
    pts.push({
      x: Math.cos(theta) * radiusAtY,
      y,
      z: Math.sin(theta) * radiusAtY,
      size: 0.9 + ((i * 7) % 10) * 0.14,
      phase: (i * 0.37) % (Math.PI * 2),
    });
  }
  return pts;
}

const SPHERE_POINTS = buildFibonacciSphere(960);

export function VaultraHero({
  isLive,
  marketCount,
  featuredMarket,
  bnbUsdPrice,
  onNavigate,
  onTryDemo,
}: Props) {
  const sectionRef = useRef<HTMLElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const exploreRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const section = sectionRef.current;
    if (!canvas || !section) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const prefersReduced =
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let rafId = 0;
    let inView = true;
    let width = 0;
    let height = 0;
    let mouseX = 0;
    let mouseY = 0;
    let smoothX = 0;
    let smoothY = 0;

    const resize = () => {
      const rect = section.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = Math.max(1, rect.width);
      height = Math.max(1, rect.height);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const onPointerMove = (e: PointerEvent) => {
      mouseX = (e.clientX / Math.max(1, width) - 0.5) * 0.18;
      mouseY = (e.clientY / Math.max(1, height) - 0.5) * 0.14;
    };

    const draw = (t: number) => {
      ctx.clearRect(0, 0, width, height);

      smoothX += (mouseX - smoothX) * 0.04;
      smoothY += (mouseY - smoothY) * 0.04;

      const cx = width * 0.5;
      const radius = Math.max(220, Math.min(width * 0.36, 460));
      const cy = height * 1.0 + radius * 0.22;
      const rotY = prefersReduced ? 0.35 : t * 0.00018 + smoothX;
      const rotX = 0.28 + smoothY;

      ctx.save();
      ctx.lineWidth = 1;
      const rayAngles = [-2.45, -2.18, -1.9, -1.24, -0.96, -0.68];
      for (let i = 0; i < rayAngles.length; i++) {
        const a = rayAngles[i] + (prefersReduced ? 0 : Math.sin(t * 0.0004 + i) * 0.02);
        const len = Math.max(width, height) * 0.95;
        const grad = ctx.createLinearGradient(
          cx + Math.cos(a) * radius * 0.85,
          cy + Math.sin(a) * radius * 0.85,
          cx + Math.cos(a) * len,
          cy + Math.sin(a) * len
        );
        grad.addColorStop(0, "rgba(255, 255, 255, 0.2)");
        grad.addColorStop(0.5, "rgba(255, 255, 255, 0.06)");
        grad.addColorStop(1, "rgba(0, 0, 0, 0)");
        ctx.strokeStyle = grad;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * radius * 0.8, cy + Math.sin(a) * radius * 0.8);
        ctx.lineTo(cx + Math.cos(a) * len, cy + Math.sin(a) * len);
        ctx.stroke();
      }
      ctx.restore();

      const leftGlow = ctx.createRadialGradient(
        cx - radius * 0.48,
        cy - radius * 0.62,
        radius * 0.05,
        cx - radius * 0.38,
        cy - radius * 0.52,
        radius * 0.95
      );
      leftGlow.addColorStop(0, "rgba(255, 255, 255, 0.22)");
      leftGlow.addColorStop(0.45, "rgba(212, 212, 216, 0.09)");
      leftGlow.addColorStop(1, "rgba(0, 0, 0, 0)");
      ctx.fillStyle = leftGlow;
      ctx.fillRect(0, 0, width, height);

      const rightGlow = ctx.createRadialGradient(
        cx + radius * 0.62,
        cy - radius * 0.4,
        radius * 0.05,
        cx + radius * 0.5,
        cy - radius * 0.32,
        radius * 1.05
      );
      rightGlow.addColorStop(0, "rgba(255, 255, 255, 0.24)");
      rightGlow.addColorStop(0.45, "rgba(161, 161, 170, 0.1)");
      rightGlow.addColorStop(1, "rgba(0, 0, 0, 0)");
      ctx.fillStyle = rightGlow;
      ctx.fillRect(0, 0, width, height);

      ctx.fillStyle = "#000000";
      ctx.beginPath();
      ctx.arc(cx, cy, radius * 0.985, 0, Math.PI * 2);
      ctx.fill();

      const rim = ctx.createRadialGradient(cx, cy, radius * 0.92, cx, cy, radius * 1.05);
      rim.addColorStop(0, "rgba(255, 255, 255, 0)");
      rim.addColorStop(0.5, "rgba(255, 255, 255, 0.16)");
      rim.addColorStop(1, "rgba(0, 0, 0, 0)");
      ctx.fillStyle = rim;
      ctx.beginPath();
      ctx.arc(cx, cy, radius * 1.05, 0, Math.PI * 2);
      ctx.fill();

      const cosY = Math.cos(rotY);
      const sinY = Math.sin(rotY);
      const cosX = Math.cos(rotX);
      const sinX = Math.sin(rotX);

      for (let i = 0; i < SPHERE_POINTS.length; i++) {
        const p = SPHERE_POINTS[i];
        const x1 = p.x * cosY - p.z * sinY;
        const z1 = p.x * sinY + p.z * cosY;
        const y2 = p.y * cosX - z1 * sinX;
        const z2 = p.y * sinX + z1 * cosX;

        if (z2 < -0.22) continue;

        const px = cx + x1 * radius;
        const py = cy + y2 * radius;
        if (py > height + 10 || py < -10) continue;

        const depth = Math.max(0, Math.min(1, (z2 + 0.22) / 1.22));
        const twinkle = prefersReduced
          ? 0.85
          : 0.62 + 0.38 * Math.sin(t * 0.002 + p.phase);

        const shade = Math.round(165 + depth * 90);
        const alpha = (0.12 + depth * 0.78) * twinkle;
        ctx.fillStyle = `rgba(${shade}, ${shade}, ${shade}, ${alpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(px, py, p.size * (0.68 + depth * 0.78), 0, Math.PI * 2);
        ctx.fill();
      }
    };

    const tick = (t: number) => {
      if (inView) draw(t);
      if (!prefersReduced) {
        rafId = requestAnimationFrame(tick);
      }
    };

    resize();
    draw(0);
    if (!prefersReduced) {
      rafId = requestAnimationFrame(tick);
    }

    const obs = new IntersectionObserver(
      (entries) => {
        inView = Boolean(entries[0]?.isIntersecting);
      },
      { threshold: 0.01 }
    );
    obs.observe(section);
    window.addEventListener("resize", resize);
    window.addEventListener("pointermove", onPointerMove, { passive: true });

    return () => {
      cancelAnimationFrame(rafId);
      obs.disconnect();
      window.removeEventListener("resize", resize);
      window.removeEventListener("pointermove", onPointerMove);
    };
  }, []);

  const cards: {
    route: AppRoute;
    title: string;
    desc: string;
    stat: string;
    icon: JSX.Element;
  }[] = [
    {
      route: { page: "markets" },
      title: "Markets",
      desc: "Trade binary and multi outcome questions where odds update only in batches of 3+ trades.",
      stat: `${marketCount} live markets`,
      icon: <Stack size={22} weight="duotone" color="#FFFFFF" />,
    },
    {
      route: { page: "shield" },
      title: "Shield Vault",
      desc: "Mint test USDC, wrap 1 to 1 into private cUSDC, and enable trading in one click.",
      stat: "One click setup",
      icon: <Coins size={22} weight="duotone" color="#FFFFFF" />,
    },
    {
      route: { page: "portfolio" },
      title: "Portfolio",
      desc: "Toggle between your private view and the public BscScan view, then claim payouts privately.",
      stat: "Owner only decrypt",
      icon: <Briefcase size={22} weight="duotone" color="#FFFFFF" />,
    },
    {
      route: { page: "privacy" },
      title: "Privacy Proof",
      desc: "Verify Chain 97 contracts, BscScan transparency table, threat model, and session logs.",
      stat: "2 to 8 outcomes",
      icon: <ShieldCheck size={22} weight="duotone" color="#FFFFFF" />,
    },
  ];

  const featuredTotal = featuredMarket
    ? featuredMarket.publicSnapshotPools.reduce((a, b) => a + b, 0n)
    : 0n;

  return (
    <>
      <section ref={sectionRef} className="v-hero" aria-label="Veil hero">
        <canvas ref={canvasRef} className="v-hero-canvas" aria-hidden="true" />
        <div className="v-hero-veil" aria-hidden="true" />

        {/* Floating frosted-glass token logo chips */}
        <div className="v-coins" aria-hidden="true">
          <div className="v-coin v-coin-tl" title="BNB">
            <BnbLogo size={24} />
          </div>
          <div className="v-coin v-coin-bl" title="Zama FHE">
            <ZamaFheLogo size={22} />
          </div>
          <div className="v-coin v-coin-tr" title="Chainlink">
            <ChainlinkLogo size={24} />
          </div>
          <div className="v-coin v-coin-br" title="cUSDC">
            <CusdcLogo size={24} />
          </div>
        </div>

        <div className="v-hero-copy">
          <div className="v-pill-entry">
            <span className="v-announcement">
              <Lightning size={13} weight="fill" color="#FFFFFF" />
              <span>
                {isLive
                  ? `Live on BNB Smart Chain Testnet 97 • BNB $${(Number(bnbUsdPrice) / 1e8).toFixed(2)}`
                  : "Interactive Demo Mode • Powered by Zama FHEVM"}
              </span>
            </span>
          </div>

          <h1
            className="h-hero vaultra-gradient-text v-h1-entry"
            style={{ fontSize: "clamp(30px, 4.2vw, 58px)" }}
          >
            Confidential Markets
            <br />
            For Every Private Conviction
          </h1>

          <p className="v-hero-sub v-sub-entry">
            Your choice, stake size, and payout stay encrypted onchain. Odds reveal only in
            time- and count-gated batches so privacy strengthens with crowd size.
          </p>

          <div
            className="row v-cta-entry"
            style={{ justifyContent: "center", gap: 12, marginTop: 4 }}
          >
            <button
              type="button"
              className="btn btn-pill btn-white btn-lg"
              onClick={() => onNavigate({ page: "markets" })}
            >
              Explore markets
              <ArrowRight size={16} weight="bold" />
            </button>
            <button
              type="button"
              className="btn btn-pill btn-glass btn-lg"
              onClick={() => onNavigate({ page: "shield" })}
            >
              <Lock size={15} weight="bold" />
              Shield cUSDC
            </button>
            {isLive && (
              <button
                type="button"
                className="btn btn-pill btn-sm"
                style={{ padding: "13px 18px", fontSize: 14 }}
                onClick={onTryDemo}
              >
                <Play size={14} weight="fill" />
                Try without wallet
              </button>
            )}
          </div>

          {/* Featured Live Market Card */}
          {featuredMarket && (
            <article
              className="v-featured-card v-cue-entry"
              role="button"
              tabIndex={0}
              onClick={() => onNavigate({ page: "market-detail", marketId: featuredMarket.id })}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onNavigate({ page: "market-detail", marketId: featuredMarket.id });
                }
              }}
            >
              <div className="row-between" style={{ width: "100%" }}>
                <div className="row" style={{ gap: 6 }}>
                  <span className="badge badge-orchid mono">
                    Featured #{featuredMarket.id}
                  </span>
                  <span className="badge">
                    {featuredMarket.outcomes.length} outcomes
                  </span>
                  <span className="badge badge-blue">
                    {featuredMarket.resolutionType === "ChainlinkBrackets"
                      ? "Chainlink feed"
                      : "Arbiter"}
                  </span>
                </div>
                <span className="t-xs mono muted">
                  {featuredMarket.betsSinceSnapshot}/{featuredMarket.minBatchSize} in batch
                </span>
              </div>

              <div className="row-between" style={{ width: "100%", alignItems: "center", gap: 16 }}>
                <h2 className="h-card" style={{ textAlign: "left", fontSize: 17 }}>
                  {featuredMarket.question}
                </h2>
                <button
                  type="button"
                  className="btn btn-pill btn-white btn-sm"
                  onClick={(e) => {
                    e.stopPropagation();
                    onNavigate({ page: "market-detail", marketId: featuredMarket.id });
                  }}
                >
                  Trade <ArrowRight size={13} weight="bold" />
                </button>
              </div>

              <div className="v-featured-outcomes">
                {featuredMarket.outcomes.slice(0, 4).map((label, idx) => {
                  const pool = featuredMarket.publicSnapshotPools[idx] ?? 0n;
                  const pct =
                    featuredTotal > 0n ? Number((pool * 1000n) / featuredTotal) / 10 : null;
                  return (
                    <div key={label} className="v-featured-pill">
                      <span className="t-xs muted" style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                        {label}
                      </span>
                      <span className="mono t-xs" style={{ color: "#ffffff", fontWeight: 600 }}>
                        {pct !== null ? `${pct.toFixed(0)}%` : "Sealed"}
                      </span>
                    </div>
                  );
                })}
              </div>

              <div className="row-between t-xs subtle" style={{ width: "100%" }}>
                <span>
                  {featuredMarket.totalBetCount} sealed trade(s)
                  {featuredTotal > 0n ? ` • ${formatUsdc(featuredTotal, 0)} cUSDC revealed` : ""}
                </span>
                <span>
                  Batch-sealed • ≥{featuredMarket.minBatchSize} trades
                  {featuredMarket.minBatchDuration > 0
                    ? ` & ${Math.max(1, Math.round(featuredMarket.minBatchDuration / 60))}m window`
                    : ""}
                </span>
              </div>
            </article>
          )}
        </div>

        {/* Bottom scroll cue with symmetric center alignment */}
        <div className="v-cue-wrap">
          <button
            type="button"
            className="v-cue v-cue-entry"
            aria-label="Explore Veil pages"
            onClick={() => exploreRef.current?.scrollIntoView({ behavior: "smooth" })}
          >
            <span className="v-cue-left">
              <CusdcLogo size={15} />
              <span className="mono t-xs">cUSDC</span>
            </span>
            <div className="v-cue-mouse">
              <div className="v-cue-wheel" />
            </div>
            <span className="v-cue-right">
              <BnbLogo size={15} />
              <span className="mono t-xs">BNB</span>
            </span>
          </button>
        </div>
      </section>

      {/* Dedicated Pages Portal Strip */}
      <section ref={exploreRef} style={{ padding: "80px 0 96px" }}>
        <div className="section-shell stack-lg">
          <div className="row-between">
            <div className="stack-xs">
              <span className="badge badge-orchid" style={{ width: "fit-content" }}>
                Modular workspace
              </span>
              <h2 className="h-section">Every Veil workflow has its own focused page</h2>
            </div>
            <button
              type="button"
              className="btn btn-pill btn-white"
              onClick={() => onNavigate({ page: "create" })}
            >
              Launch a market
              <ArrowRight size={14} />
            </button>
          </div>

          <div className="grid-4">
            {cards.map((c) => (
              <article
                key={c.title}
                className="market-tile"
                role="button"
                tabIndex={0}
                onClick={() => onNavigate(c.route)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onNavigate(c.route);
                  }
                }}
              >
                <div className="row-between">
                  {c.icon}
                  <span className="badge mono">{c.stat}</span>
                </div>
                <div className="stack-xs">
                  <h3 className="h-card">{c.title}</h3>
                  <p className="t-sm muted" style={{ margin: 0 }}>
                    {c.desc}
                  </p>
                </div>
                <div className="row t-sm" style={{ color: "#ffffff", marginTop: "auto" }}>
                  <span>Open page</span>
                  <ArrowRight size={13} />
                </div>
              </article>
            ))}
          </div>
        </div>
      </section>
    </>
  );
}
