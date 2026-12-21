import { useState } from "react";
import {
  Drop,
  Lock,
  LockOpen,
  Key,
  CheckCircle,
  ArrowRight,
  ArrowSquareOut,
  ShieldCheck,
  Lightning,
  WarningCircle,
  Play,
} from "@phosphor-icons/react";
import {
  BSC_TESTNET_FAUCET_URL,
  formatUsdc,
  parseUsdc,
  shortHandle,
} from "../config/contracts";

export interface OnboardingProgress {
  step: number; // 0 = idle, 1 = mint, 2 = wrap, 3 = approve, 4 = done
  label: string;
}

interface Props {
  isSim: boolean;
  connected: boolean;
  nativeBalance: bigint;
  usdcBalance: bigint;
  cusdcBalance: bigint | null;
  cusdcHandle: string;
  operatorApproved: boolean;
  busy: boolean;
  onboardingProgress: OnboardingProgress;
  onMint: (amount: bigint) => Promise<void>;
  onWrap: (amount: bigint) => Promise<void>;
  onApproveOperator: () => Promise<void>;
  onGetStarted: (wrapAmount: bigint) => Promise<void>;
  onDecryptCusdc: () => Promise<void>;
  onConnect: () => void;
  onTryDemo: () => void;
  onGoMarkets: () => void;
}

export function ShieldPage({
  isSim,
  connected,
  nativeBalance,
  usdcBalance,
  cusdcBalance,
  cusdcHandle,
  operatorApproved,
  busy,
  onboardingProgress,
  onMint,
  onWrap,
  onApproveOperator,
  onGetStarted,
  onDecryptCusdc,
  onConnect,
  onTryDemo,
  onGoMarkets,
}: Props) {
  const [wrapInput, setWrapInput] = useState("250");
  const [error, setError] = useState<string | null>(null);

  const hasUsdc = usdcBalance > 0n;
  const hasShielded =
    cusdcHandle !== "0x" + "0".repeat(64) || (cusdcBalance !== null && cusdcBalance > 0n);
  const needsGas = !isSim && connected && nativeBalance === 0n;
  const allReady = hasShielded && operatorApproved;

  const handleWrap = async () => {
    setError(null);
    try {
      const amt = parseUsdc(wrapInput);
      await onWrap(amt);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleQuickStart = async () => {
    setError(null);
    if (!isSim && !connected) {
      onConnect();
      return;
    }
    try {
      const amt = parseUsdc(wrapInput || "250");
      await onGetStarted(amt);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <div className="page-shell stack-lg page-enter">
      <div className="row-between">
        <div className="page-header">
          <span className="badge badge-orchid">
            <ShieldCheck size={12} weight="fill" />
            ERC 7984 Confidential Wrapper
          </span>
          <div className="page-header-copy">
            <h1 className="h-page vaultra-gradient-text">Shield Vault</h1>
            <p className="t-body">
              Convert public test USDCMock 1 to 1 into private cUSDCMock before entering a market.
            </p>
          </div>
        </div>

        <button type="button" className="btn btn-pill btn-glass" onClick={onGoMarkets}>
          Go to markets <ArrowRight size={14} />
        </button>
      </div>

      {/* Zero tBNB gas faucet banner */}
      {needsGas && (
        <div className="banner banner-error" role="alert">
          <WarningCircle size={18} style={{ flexShrink: 0, marginTop: 2 }} />
          <div className="row-between" style={{ flex: 1, gap: 12 }}>
            <span>
              Your wallet has <strong>0 tBNB</strong> for gas on BNB Smart Chain Testnet. Grab free
              test BNB to submit transactions, or explore in Demo mode.
            </span>
            <div className="row" style={{ gap: 8 }}>
              <a
                className="btn btn-pill btn-white btn-sm"
                href={BSC_TESTNET_FAUCET_URL}
                target="_blank"
                rel="noreferrer"
              >
                Get free tBNB <ArrowSquareOut size={12} />
              </a>
              <button type="button" className="btn btn-pill btn-sm" onClick={onTryDemo}>
                <Play size={12} weight="fill" /> Try demo
              </button>
            </div>
          </div>
        </div>
      )}

      {/* One-Click Onboarding Card */}
      <div className="glass-card stack-md">
        <div className="row-between" style={{ gap: 16 }}>
          <div className="stack-xs">
            <div className="row" style={{ gap: 8 }}>
              <Lightning size={18} weight="fill" color="#FFFFFF" />
              <h2 className="h-card">
                {allReady ? "You are ready to trade privately" : "Quick setup in one click"}
              </h2>
            </div>
            <p className="t-sm muted" style={{ margin: 0 }}>
              Runs Mint 1,000 test USDC → Shield {wrapInput || "250"} cUSDC → Enable private trading
              automatically in sequence.
            </p>
          </div>

          <div className="row" style={{ gap: 10 }}>
            {!isSim && !connected && (
              <button type="button" className="btn btn-pill btn-glass" onClick={onTryDemo}>
                <Play size={13} weight="fill" />
                Try without wallet
              </button>
            )}
            <button
              type="button"
              className="btn btn-pill btn-white btn-lg"
              disabled={busy || needsGas || allReady}
              onClick={handleQuickStart}
            >
              {allReady ? (
                <>
                  <CheckCircle size={16} weight="fill" /> Setup complete
                </>
              ) : !isSim && !connected ? (
                "Connect wallet to start"
              ) : (
                <>
                  <Lightning size={16} weight="fill" /> Get started
                </>
              )}
            </button>
          </div>
        </div>

        {(onboardingProgress.step > 0 || allReady) && (
          <div className="stack-xs" aria-live="polite">
            {onboardingProgress.label && (
              <span className="t-xs" style={{ color: "#ffffff" }}>
                {onboardingProgress.label}
              </span>
            )}
            <div className="progress-strip" style={{ gridTemplateColumns: "repeat(3, minmax(0, 1fr))" }}>
              {[
                { n: 1, label: "1. Mint test USDC", done: hasUsdc || onboardingProgress.step > 1 },
                { n: 2, label: "2. Wrap to cUSDC", done: hasShielded || onboardingProgress.step > 2 },
                { n: 3, label: "3. Enable trading", done: operatorApproved || onboardingProgress.step > 3 },
              ].map((s) => (
                <div
                  key={s.n}
                  className={`progress-step ${
                    s.done ? "is-done" : onboardingProgress.step === s.n ? "is-active" : ""
                  }`}
                >
                  {s.done ? "✓ " : ""}
                  {s.label}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Balance KPIs */}
      <div className="grid-3">
        <div className="glass-card stack-xs">
          <span className="t-xs muted">Public USDCMock</span>
          <span className="h-section mono">{formatUsdc(usdcBalance)}</span>
          <span className="t-xs subtle">Visible ERC 20 balance</span>
        </div>

        <div className="glass-card stack-sm">
          <div className="row-between">
            <span className="t-xs muted">Shielded cUSDCMock</span>
            <button
              type="button"
              className="btn btn-sm"
              style={{ padding: "4px 10px" }}
              disabled={busy || (!isSim && !connected)}
              onClick={onDecryptCusdc}
            >
              <LockOpen size={13} />
              Reveal
            </button>
          </div>
          <span className="h-section mono" style={{ color: "#ffffff" }}>
            {cusdcBalance !== null ? formatUsdc(cusdcBalance) : "Encrypted"}
          </span>
          <span className="t-xs mono subtle">{shortHandle(cusdcHandle)}</span>
        </div>

        <div className="glass-card stack-xs">
          <span className="t-xs muted">Trading authorization</span>
          <span
            className="h-section"
            style={{ color: operatorApproved ? "#ffffff" : "#71717a" }}
          >
            {operatorApproved ? "Approved" : "Locked"}
          </span>
          <span className="t-xs subtle">VeilMarket ERC 7984 operator</span>
        </div>
      </div>

      {/* Manual Step-by-Step Controls */}
      <div className="grid-3">
        <div className="glass-card stack-md">
          <div className="row-between">
            <div className="row">
              <Drop size={20} weight="duotone" color="#FFFFFF" />
              <h2 className="h-card">1. Mint test USDC</h2>
            </div>
            {hasUsdc && <CheckCircle size={18} weight="fill" color="#FFFFFF" />}
          </div>
          <p className="t-sm muted" style={{ margin: 0 }}>
            Request 1,000 test USDCMock from the open BSC Testnet faucet contract directly to your
            wallet.
          </p>
          <button
            type="button"
            className="btn btn-pill btn-glass"
            style={{ marginTop: "auto" }}
            disabled={busy || (!isSim && !connected) || needsGas}
            onClick={() => onMint(1_000n * 1_000_000n)}
          >
            Mint 1,000 USDCMock
          </button>
        </div>

        <div className="glass-card stack-md">
          <div className="row-between">
            <div className="row">
              <Lock size={20} weight="duotone" color="#FFFFFF" />
              <h2 className="h-card">2. Wrap to cUSDC</h2>
            </div>
            {hasShielded && <CheckCircle size={18} weight="fill" color="#FFFFFF" />}
          </div>

          <div className="stack-xs">
            <input
              className="input mono"
              value={wrapInput}
              onChange={(e) => {
                setWrapInput(e.target.value);
                setError(null);
              }}
              placeholder="250"
              aria-label="USDC amount to shield"
            />
            <div className="row">
              {["250", "500"].map((val) => (
                <button
                  key={val}
                  type="button"
                  className="btn btn-sm"
                  onClick={() => setWrapInput(val)}
                >
                  {val}
                </button>
              ))}
              <button
                type="button"
                className="btn btn-sm"
                disabled={usdcBalance === 0n}
                onClick={() => setWrapInput((usdcBalance / 1_000_000n).toString())}
              >
                Max
              </button>
            </div>
          </div>

          {error && (
            <div className="banner banner-error" role="alert">
              {error}
            </div>
          )}

          <button
            type="button"
            className="btn btn-pill btn-white"
            style={{ marginTop: "auto" }}
            disabled={busy || (!isSim && !connected) || needsGas}
            onClick={handleWrap}
          >
            Shield {wrapInput || "0"} USDC
          </button>
        </div>

        <div className="glass-card stack-md">
          <div className="row-between">
            <div className="row">
              <Key size={20} weight="duotone" color="#FFFFFF" />
              <h2 className="h-card">3. Enable trading</h2>
            </div>
            {operatorApproved && <CheckCircle size={18} weight="fill" color="#FFFFFF" />}
          </div>
          <p className="t-sm muted" style={{ margin: 0 }}>
            Grant VeilMarket operator permission so it can move encrypted cUSDC when you submit
            trades.
          </p>

          {!isSim && !connected ? (
            <button
              type="button"
              className="btn btn-pill btn-white"
              style={{ marginTop: "auto" }}
              onClick={onConnect}
            >
              Connect wallet
            </button>
          ) : operatorApproved ? (
            <div className="banner banner-ok" style={{ marginTop: "auto", justifyContent: "center" }}>
              <CheckCircle size={16} weight="fill" />
              <span>Ready to place encrypted trades</span>
            </div>
          ) : (
            <button
              type="button"
              className="btn btn-pill btn-orchid"
              style={{ marginTop: "auto" }}
              disabled={busy || needsGas}
              onClick={onApproveOperator}
            >
              Approve VeilMarket operator
            </button>
          )}
        </div>
      </div>

      {/* Visual ERC-7984 Flow Explainer */}
      <div className="glass-card stack-md">
        <h2 className="h-card">Why wrap into private cUSDC?</h2>
        <div className="grid-3">
          <div className="inner-panel stack-xs">
            <span className="badge" style={{ width: "fit-content" }}>Step A</span>
            <strong className="t-sm">Public ERC 20</strong>
            <span className="t-xs muted">
              Standard balances and transfers are readable by anyone on BscScan.
            </span>
          </div>
          <div className="inner-panel stack-xs">
            <span className="badge badge-orchid" style={{ width: "fit-content" }}>Step B</span>
            <strong className="t-sm">1 to 1 Shielded Wrapper</strong>
            <span className="t-xs muted">
              Locks USDCMock and mints an encrypted <code className="mono">euint64</code> balance.
            </span>
          </div>
          <div className="inner-panel stack-xs">
            <span className="badge badge-yes" style={{ width: "fit-content" }}>Step C</span>
            <strong className="t-sm">No balance leak on fail</strong>
            <span className="t-xs muted">
              Over-spending silently transfers 0 instead of reverting, and Veil credits only what
              actually arrived.
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
