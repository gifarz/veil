import { useState } from "react";
import {
  Drop,
  Lock,
  LockOpen,
  Key,
  CheckCircle,
  ArrowRight,
  ShieldCheck,
} from "@phosphor-icons/react";
import { formatUsdc, parseUsdc, shortHandle } from "../config/contracts";

interface Props {
  isSim: boolean;
  connected: boolean;
  usdcBalance: bigint;
  cusdcBalance: bigint | null;
  cusdcHandle: string;
  operatorApproved: boolean;
  busy: boolean;
  onMint: (amount: bigint) => Promise<void>;
  onWrap: (amount: bigint) => Promise<void>;
  onApproveOperator: () => Promise<void>;
  onDecryptCusdc: () => Promise<void>;
  onConnect: () => void;
  onGoMarkets: () => void;
}

export function ShieldPage({
  isSim,
  connected,
  usdcBalance,
  cusdcBalance,
  cusdcHandle,
  operatorApproved,
  busy,
  onMint,
  onWrap,
  onApproveOperator,
  onDecryptCusdc,
  onConnect,
  onGoMarkets,
}: Props) {
  const [wrapInput, setWrapInput] = useState("250");
  const [error, setError] = useState<string | null>(null);

  const hasUsdc = usdcBalance > 0n;
  const hasShielded =
    cusdcHandle !== "0x" + "0".repeat(64) || (cusdcBalance !== null && cusdcBalance > 0n);

  const handleWrap = async () => {
    setError(null);
    try {
      const amt = parseUsdc(wrapInput);
      await onWrap(amt);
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
              Convert public test USDCMock 1 to 1 into encrypted cUSDCMock handles before entering a
              market.
            </p>
          </div>
        </div>

        <button type="button" className="btn btn-pill btn-glass" onClick={onGoMarkets}>
          Go to markets <ArrowRight size={14} />
        </button>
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

      {/* 3-Step Guided Setup */}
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
            disabled={busy || (!isSim && !connected)}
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
            disabled={busy || (!isSim && !connected)}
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
              disabled={busy}
              onClick={onApproveOperator}
            >
              Approve VeilMarket operator
            </button>
          )}
        </div>
      </div>

      {/* Visual ERC-7984 Flow Explainer */}
      <div className="glass-card stack-md">
        <h2 className="h-card">Why wrap into ERC 7984 cUSDC?</h2>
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
            <strong className="t-sm">Silent Zero Transfer Safe</strong>
            <span className="t-xs muted">
              Insufficient balance never reverts and Veil credits only actual transferred ciphertext.
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
