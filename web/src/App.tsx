import { useCallback, useEffect, useState } from "react";
import { ArrowSquareOut } from "@phosphor-icons/react";
import type { Address, Hex } from "viem";
import {
  ADDRESSES,
  BSC_TESTNET_CHAIN_ID,
  bscScanAddress,
  formatUsdc,
  hasDeployedVeilMarket,
  shortAddr,
} from "./config/contracts";
import { useHashRouter } from "./lib/router";
import { connectEvmWallet, switchToBscTestnet } from "./lib/wallet";
import {
  createInitialSimState,
  getSimDecryptedPosition,
  getSimPositionHandles,
  simCancel,
  simClaim,
  simCreateMarket,
  simFinalizeSettlement,
  simFinalizeSnapshot,
  simMintUsdc,
  simPlaceBet,
  simRequestSnapshot,
  simResolve,
  simSetOperator,
  simWrapUsdc,
  type SimState,
} from "./lib/simulator";
import {
  encryptBetInputs,
  publicDecryptHandles,
  readAllMarkets,
  readLiveBnbUsdPrice,
  readPositionHandles,
  readUserTokenState,
  txCancelMarket,
  txClaim,
  txCreateMarket,
  txFinalizeOddsSnapshot,
  txFinalizeSettlement,
  txMintUsdc,
  txPlaceBet,
  txRequestOddsSnapshot,
  txResolveManual,
  txResolveWithOracle,
  txSetOperator,
  txWrapUsdc,
  userDecryptHandles,
} from "./lib/fhe";
import { Navbar } from "./components/Navbar";
import { BrandMark } from "./components/BrandMark";
import { VaultraHero } from "./components/VaultraHero";
import { MarketsPage } from "./pages/MarketsPage";
import { MarketDetailPage, type FheProgress } from "./pages/MarketDetailPage";
import { ShieldPage } from "./pages/ShieldPage";
import { PortfolioPage } from "./pages/PortfolioPage";
import { CreateMarketPage } from "./pages/CreateMarketPage";
import { PrivacyPage } from "./pages/PrivacyPage";
import type {
  ActivityLog,
  DecryptedPosition,
  MarketData,
  PositionHandles,
  WalletState,
} from "./types";

function makeLog(
  label: string,
  detail: string,
  kind: ActivityLog["kind"],
  txHash?: string
): ActivityLog {
  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    ts: new Date().toLocaleTimeString(),
    label,
    detail,
    kind,
    txHash,
  };
}

async function wait(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

async function decryptPublicWithRetry(
  account: Address,
  yesHandle: Hex,
  noHandle: Hex,
  attempts = 5
) {
  let lastErr: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await publicDecryptHandles(account, yesHandle, noHandle);
    } catch (err) {
      lastErr = err;
      await wait(2500);
    }
  }
  throw lastErr;
}

export default function App() {
  const [route, navigate] = useHashRouter();
  const [isSim, setIsSim] = useState<boolean>(!hasDeployedVeilMarket());
  const [veilAddressOverride, setVeilAddressOverride] = useState<string>(
    ADDRESSES.VEIL_MARKET || ""
  );
  const [wallet, setWallet] = useState<WalletState>({
    address: null,
    chainId: null,
    connected: false,
  });
  const [busy, setBusy] = useState(false);
  const [loadingMarkets, setLoadingMarkets] = useState(false);
  const [fheProgress, setFheProgress] = useState<FheProgress>({ step: 0, label: "" });
  const [toast, setToast] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [logs, setLogs] = useState<ActivityLog[]>([
    makeLog(
      "Veil ready",
      hasDeployedVeilMarket()
        ? `Connected to live BSC Testnet VeilMarket ${shortAddr(ADDRESSES.VEIL_MARKET)}.`
        : "Running interactive browser demo mode.",
      "info"
    ),
  ]);

  // Simulator state
  const [sim, setSim] = useState<SimState>(() => createInitialSimState());
  const [simCusdcRevealed, setSimCusdcRevealed] = useState(false);
  const [simDecryptedByMarket, setSimDecryptedByMarket] = useState<
    Record<number, DecryptedPosition>
  >({});

  // Live Chain 97 state
  const [liveMarkets, setLiveMarkets] = useState<MarketData[]>([]);
  const [liveUsdcBal, setLiveUsdcBal] = useState<bigint>(0n);
  const [liveCusdcHandle, setLiveCusdcHandle] = useState<string>("0x" + "0".repeat(64));
  const [liveCusdcDecrypted, setLiveCusdcDecrypted] = useState<bigint | null>(null);
  const [liveOperator, setLiveOperator] = useState<boolean>(false);
  const [liveBnbPrice, setLiveBnbPrice] = useState<bigint>(439_79000000n);
  const [liveHandles, setLiveHandles] = useState<Record<number, PositionHandles>>({});
  const [liveDecrypted, setLiveDecrypted] = useState<Record<number, DecryptedPosition>>({});

  const addLog = useCallback(
    (label: string, detail: string, kind: ActivityLog["kind"], txHash?: string) => {
      setLogs((prev) => [makeLog(label, detail, kind, txHash), ...prev].slice(0, 60));
    },
    []
  );

  const notify = useCallback((kind: "ok" | "error", text: string) => {
    setToast({ kind, text });
    setTimeout(() => setToast((cur) => (cur?.text === text ? null : cur)), 4500);
  }, []);

  const activeVeilAddr = /^0x[a-fA-F0-9]{40}$/.test(veilAddressOverride)
    ? (veilAddressOverride as Address)
    : null;

  const wrongChain = wallet.connected && wallet.chainId !== BSC_TESTNET_CHAIN_ID;

  const refreshLive = useCallback(async () => {
    if (isSim || !activeVeilAddr) return;
    setLoadingMarkets(true);
    try {
      const [price, markets] = await Promise.all([
        readLiveBnbUsdPrice(),
        readAllMarkets(activeVeilAddr),
      ]);
      setLiveBnbPrice(price);
      setLiveMarkets(markets);

      if (wallet.address) {
        const account = wallet.address as Address;
        const tok = await readUserTokenState(account, activeVeilAddr);
        setLiveUsdcBal(tok.usdcBalance);
        setLiveCusdcHandle(tok.cusdcHandle);
        setLiveOperator(tok.operatorApproved);

        const posMap: Record<number, PositionHandles> = {};
        await Promise.all(
          markets.map(async (m) => {
            posMap[m.id] = await readPositionHandles(activeVeilAddr, m.id, account);
          })
        );
        setLiveHandles(posMap);
      }
    } catch (err) {
      addLog("RPC refresh error", (err as Error).message, "error");
    } finally {
      setLoadingMarkets(false);
    }
  }, [isSim, activeVeilAddr, wallet.address, addLog]);

  useEffect(() => {
    if (!isSim && activeVeilAddr) {
      void refreshLive();
    }
  }, [isSim, activeVeilAddr, refreshLive]);

  const runAction = async (label: string, fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } catch (err) {
      const msg = (err as Error).message || "Unexpected error";
      addLog(`${label} failed`, msg, "error");
      notify("error", msg);
      setFheProgress({ step: 0, label: "" });
    } finally {
      setBusy(false);
    }
  };

  const handleConnect = async () => {
    await runAction("Connect wallet", async () => {
      const res = await connectEvmWallet();
      setWallet({ address: res.address, chainId: res.chainId, connected: true });
      addLog("Wallet connected", `${shortAddr(res.address)} on chain ${res.chainId}`, "info");
      if (res.chainId !== BSC_TESTNET_CHAIN_ID) {
        await switchToBscTestnet();
        setWallet({ address: res.address, chainId: BSC_TESTNET_CHAIN_ID, connected: true });
        addLog("Network switched", "Connected to BNB Smart Chain Testnet 97", "info");
      }
      notify("ok", `Wallet connected: ${shortAddr(res.address)}`);
    });
  };

  const handleSwitchChain = async () => {
    await runAction("Switch network", async () => {
      await switchToBscTestnet();
      setWallet((w) => ({ ...w, chainId: BSC_TESTNET_CHAIN_ID }));
      notify("ok", "Switched to BNB Smart Chain Testnet 97");
    });
  };

  const handleToggleMode = () => {
    if (isSim) {
      if (!activeVeilAddr) {
        notify("error", "Enter a deployed Chain 97 VeilMarket address on the Privacy page first.");
        return;
      }
      setIsSim(false);
      addLog("Live mode enabled", `Reading VeilMarket ${shortAddr(activeVeilAddr)}`, "info");
      notify("ok", "Switched to live BSC Testnet Chain 97");
    } else {
      setIsSim(true);
      addLog("Interactive demo enabled", "Running local browser simulation", "info");
      notify("ok", "Switched to interactive browser demo");
    }
  };

  const onMint = async (amount: bigint) => {
    await runAction("Faucet mint", async () => {
      if (isSim) {
        setSim((s) => simMintUsdc(s, amount));
        addLog("Faucet minted (demo)", `${formatUsdc(amount)} USDCMock`, "tx");
        notify("ok", `Minted ${formatUsdc(amount)} test USDC`);
        return;
      }
      if (!wallet.address) throw new Error("Connect your wallet first.");
      const hash = await txMintUsdc(wallet.address as Address, amount);
      addLog("Faucet minted", `${formatUsdc(amount)} USDCMock`, "tx", hash);
      notify("ok", `Minted ${formatUsdc(amount)} test USDC on Chain 97`);
      await refreshLive();
    });
  };

  const onWrap = async (amount: bigint) => {
    await runAction("Shield USDC", async () => {
      if (isSim) {
        setSim((s) => simWrapUsdc(s, amount));
        setSimCusdcRevealed(true);
        addLog("Shielded (demo)", `${formatUsdc(amount)} USDC to encrypted cUSDC`, "encrypt");
        notify("ok", `Shielded ${formatUsdc(amount)} cUSDC`);
        return;
      }
      if (!wallet.address) throw new Error("Connect your wallet first.");
      const hash = await txWrapUsdc(wallet.address as Address, amount);
      setLiveCusdcDecrypted(null);
      addLog("Shielded to cUSDC", `${formatUsdc(amount)} ERC 7984 cUSDC`, "tx", hash);
      notify("ok", `Shielded ${formatUsdc(amount)} cUSDC on Chain 97`);
      await refreshLive();
    });
  };

  const onApproveOperator = async () => {
    await runAction("Enable trading", async () => {
      if (isSim) {
        setSim((s) => simSetOperator(s, true));
        addLog("Trading enabled (demo)", "VeilMarket approved as ERC 7984 operator", "tx");
        notify("ok", "Private trading enabled");
        return;
      }
      if (!wallet.address || !activeVeilAddr) throw new Error("Connect your wallet first.");
      const hash = await txSetOperator(wallet.address as Address, activeVeilAddr);
      addLog("Operator approved", `VeilMarket ${shortAddr(activeVeilAddr)}`, "tx", hash);
      notify("ok", "VeilMarket approved for private trading");
      await refreshLive();
    });
  };

  const onDecryptCusdc = async () => {
    await runAction("Reveal balance", async () => {
      if (isSim) {
        setSimCusdcRevealed(true);
        addLog("Balance revealed (demo)", `${formatUsdc(sim.cusdcBalance)} cUSDC`, "decrypt");
        return;
      }
      if (!wallet.address) throw new Error("Connect your wallet first.");
      const res = await userDecryptHandles(wallet.address as Address, [
        { handle: liveCusdcHandle as Hex, contractAddress: ADDRESSES.CUSDC_MOCK },
      ]);
      const val = res[liveCusdcHandle as Hex] ?? 0n;
      setLiveCusdcDecrypted(val);
      addLog("Balance revealed (EIP 712)", `${formatUsdc(val)} cUSDC`, "decrypt");
    });
  };

  const onPlaceBet = async (marketId: number, isYes: boolean, amount: bigint) => {
    await runAction("Encrypted trade", async () => {
      if (isSim) {
        setFheProgress({ step: 1, label: "Encrypting direction and stake size" });
        await wait(240);
        setFheProgress({ step: 2, label: "Generating zero knowledge input proof" });
        await wait(260);
        setFheProgress({ step: 3, label: "Submitting symmetric update" });
        await wait(240);
        const { next, transferred } = simPlaceBet(sim, marketId, isYes, amount);
        setSim(next);
        setSimDecryptedByMarket((prev) => {
          const copy = { ...prev };
          delete copy[marketId];
          return copy;
        });
        setFheProgress({ step: 4, label: "Trade sealed onchain" });
        if (transferred === 0n) {
          addLog(
            "Silent zero transfer defense",
            `Requested ${formatUsdc(amount)} exceeded balance. Credited 0 cUSDC.`,
            "encrypt"
          );
          notify("ok", "Insufficient balance triggered silent zero credit.");
        } else {
          addLog(
            "Trade sealed (demo)",
            `Market #${marketId} updated symmetrically with zero leak`,
            "encrypt"
          );
          notify("ok", `Encrypted trade sealed in market #${marketId}`);
        }
        setTimeout(() => setFheProgress({ step: 0, label: "" }), 1600);
        return;
      }

      if (!wallet.address || !activeVeilAddr) throw new Error("Connect your wallet first.");
      const account = wallet.address as Address;

      if (!liveOperator) {
        setFheProgress({ step: 1, label: "Approving VeilMarket operator access" });
        await txSetOperator(account, activeVeilAddr);
        setLiveOperator(true);
      }

      setFheProgress({ step: 2, label: "Encrypting inputs and generating ZK proof" });
      const { encIsYes, encAmount, inputProof } = await encryptBetInputs(
        activeVeilAddr,
        account,
        isYes,
        amount
      );

      setFheProgress({ step: 3, label: "Confirming transaction on BNB Testnet" });
      const hash = await txPlaceBet(
        account,
        activeVeilAddr,
        marketId,
        encIsYes,
        encAmount,
        inputProof
      );

      setFheProgress({ step: 4, label: "Trade sealed onchain" });
      setLiveCusdcDecrypted(null);
      addLog("Trade confirmed", `Market #${marketId} sealed on Chain 97`, "tx", hash);
      notify("ok", `Encrypted trade confirmed on market #${marketId}`);
      await refreshLive();
      setTimeout(() => setFheProgress({ step: 0, label: "" }), 1600);
    });
  };

  const onRevealBatchOdds = async (marketId: number) => {
    await runAction("Reveal batch odds", async () => {
      if (isSim) {
        const cur = sim.markets.find((x) => x.id === marketId);
        let state = sim;
        if (!cur?.snapshotPending) {
          state = simRequestSnapshot(state, marketId);
        }
        state = simFinalizeSnapshot(state, marketId);
        setSim(state);
        addLog("Batch odds verified (demo)", `Market #${marketId} snapshot updated`, "decrypt");
        notify("ok", `Batch odds updated for market #${marketId}`);
        return;
      }

      if (!wallet.address || !activeVeilAddr) throw new Error("Connect your wallet first.");
      const account = wallet.address as Address;
      let market = liveMarkets.find((x) => x.id === marketId);
      if (!market?.snapshotPending) {
        await txRequestOddsSnapshot(account, activeVeilAddr, marketId);
        const refreshed = await readAllMarkets(activeVeilAddr);
        setLiveMarkets(refreshed);
        market = refreshed.find((x) => x.id === marketId);
      }
      if (!market?.pendingSnapshotYesHandle || !market?.pendingSnapshotNoHandle) {
        throw new Error("Snapshot handles unavailable. Refresh and try again.");
      }
      const dec = await decryptPublicWithRetry(
        account,
        market.pendingSnapshotYesHandle as Hex,
        market.pendingSnapshotNoHandle as Hex
      );
      const hash = await txFinalizeOddsSnapshot(
        account,
        activeVeilAddr,
        marketId,
        dec.clearYes,
        dec.clearNo,
        dec.decryptionProof
      );
      addLog(
        "Batch odds verified",
        `YES ${formatUsdc(dec.clearYes)} / NO ${formatUsdc(dec.clearNo)}`,
        "decrypt",
        hash
      );
      notify("ok", `Batch odds verified for market #${marketId}`);
      await refreshLive();
    });
  };

  const onResolveAndSettle = async (marketId: number, yesWon?: boolean) => {
    await runAction("Resolve and settle", async () => {
      if (isSim) {
        const cur = sim.markets.find((x) => x.id === marketId);
        let state = sim;
        if (cur?.status === "Open") {
          state = simResolve(state, marketId, yesWon);
        }
        state = simFinalizeSettlement(state, marketId);
        setSim(state);
        addLog("Market settled (demo)", `Market #${marketId} ready for claims`, "decrypt");
        notify("ok", `Market #${marketId} settled`);
        return;
      }

      if (!wallet.address || !activeVeilAddr) throw new Error("Connect your wallet first.");
      const account = wallet.address as Address;
      let market = liveMarkets.find((x) => x.id === marketId);
      if (market?.status === "Open") {
        if (market.resolutionType === "ChainlinkAboveOrEqual") {
          await txResolveWithOracle(account, activeVeilAddr, marketId);
        } else {
          await txResolveManual(account, activeVeilAddr, marketId, Boolean(yesWon));
        }
        const refreshed = await readAllMarkets(activeVeilAddr);
        setLiveMarkets(refreshed);
        market = refreshed.find((x) => x.id === marketId);
      }
      if (!market?.pendingSettlementYesHandle || !market?.pendingSettlementNoHandle) {
        throw new Error("Settlement handles unavailable. Refresh and retry.");
      }
      const dec = await decryptPublicWithRetry(
        account,
        market.pendingSettlementYesHandle as Hex,
        market.pendingSettlementNoHandle as Hex
      );
      const hash = await txFinalizeSettlement(
        account,
        activeVeilAddr,
        marketId,
        dec.clearYes,
        dec.clearNo,
        dec.decryptionProof
      );
      addLog(
        "Settlement verified",
        `YES ${formatUsdc(dec.clearYes)} / NO ${formatUsdc(dec.clearNo)}`,
        "decrypt",
        hash
      );
      notify("ok", `Market #${marketId} settled and open for claims`);
      await refreshLive();
    });
  };

  const onCancel = async (marketId: number) => {
    await runAction("Cancel market", async () => {
      if (isSim) {
        setSim((s) => simCancel(s, marketId));
        addLog("Market cancelled (demo)", `Market #${marketId} unlocked for refunds`, "tx");
        notify("ok", `Market #${marketId} cancelled`);
        return;
      }
      if (!wallet.address || !activeVeilAddr) throw new Error("Connect your wallet first.");
      const hash = await txCancelMarket(wallet.address as Address, activeVeilAddr, marketId);
      addLog("Market cancelled", `Market #${marketId} open for private refunds`, "tx", hash);
      notify("ok", `Market #${marketId} cancelled for refunds`);
      await refreshLive();
    });
  };

  const onCreateMarket = async (params: {
    question: string;
    resolutionType: "ManualArbiter" | "ChainlinkAboveOrEqual";
    targetPriceUsd?: string;
    minBatchSize: number;
    durationSeconds: number;
  }) => {
    await runAction("Create market", async () => {
      if (isSim) {
        const nextId = sim.markets.length;
        setSim((s) => simCreateMarket(s, params));
        addLog("Market created (demo)", params.question, "tx");
        notify("ok", "New confidential market created");
        navigate({ page: "market-detail", marketId: nextId });
        return;
      }
      if (!wallet.address || !activeVeilAddr) throw new Error("Connect your wallet first.");
      const hash = await txCreateMarket(wallet.address as Address, activeVeilAddr, params);
      addLog("Market created", params.question, "tx", hash);
      notify("ok", "New market deployed on Chain 97");
      await refreshLive();
      navigate({ page: "markets" });
    });
  };

  const onDecryptPosition = async (marketId: number) => {
    await runAction("Reveal position", async () => {
      if (isSim) {
        const d = getSimDecryptedPosition(sim, marketId);
        setSimDecryptedByMarket((prev) => ({ ...prev, [marketId]: d }));
        addLog(
          "Position revealed (demo)",
          `Market #${marketId} YES ${formatUsdc(d.yesStake)} / NO ${formatUsdc(d.noStake)}`,
          "decrypt"
        );
        return;
      }
      if (!wallet.address || !activeVeilAddr) throw new Error("Connect your wallet first.");
      const h = liveHandles[marketId];
      if (!h) throw new Error("No position found for this market.");
      const account = wallet.address as Address;
      const res = await userDecryptHandles(account, [
        { handle: h.yesStakeHandle as Hex, contractAddress: activeVeilAddr },
        { handle: h.noStakeHandle as Hex, contractAddress: activeVeilAddr },
        { handle: h.payoutHandle as Hex, contractAddress: activeVeilAddr },
      ]);
      const d: DecryptedPosition = {
        yesStake: res[h.yesStakeHandle as Hex] ?? 0n,
        noStake: res[h.noStakeHandle as Hex] ?? 0n,
        payout: res[h.payoutHandle as Hex] ?? 0n,
      };
      setLiveDecrypted((prev) => ({ ...prev, [marketId]: d }));
      addLog(
        "Position revealed (EIP 712)",
        `Market #${marketId} YES ${formatUsdc(d.yesStake)} / NO ${formatUsdc(d.noStake)}`,
        "decrypt"
      );
    });
  };

  const onClaim = async (marketId: number) => {
    await runAction("Claim payout", async () => {
      if (isSim) {
        const { next, payout } = simClaim(sim, marketId);
        setSim(next);
        setSimDecryptedByMarket((prev) => ({
          ...prev,
          [marketId]: getSimDecryptedPosition(next, marketId),
        }));
        addLog("Claimed (demo)", `Market #${marketId} paid ${formatUsdc(payout)} cUSDC`, "tx");
        notify("ok", `Claimed ${formatUsdc(payout)} cUSDC privately`);
        return;
      }
      if (!wallet.address || !activeVeilAddr) throw new Error("Connect your wallet first.");
      const hash = await txClaim(wallet.address as Address, activeVeilAddr, marketId);
      setLiveCusdcDecrypted(null);
      addLog("Claim confirmed", `Market #${marketId} confidential transfer sent`, "tx", hash);
      notify("ok", `Confidential payout claimed for market #${marketId}`);
      await refreshLive();
    });
  };

  const markets: MarketData[] = isSim ? sim.markets : liveMarkets;
  const bnbUsdPrice = isSim ? sim.bnbUsdPrice : liveBnbPrice;
  const cusdcBalance = isSim
    ? simCusdcRevealed
      ? sim.cusdcBalance
      : null
    : liveCusdcDecrypted;
  const handlesByMarket: Record<number, PositionHandles> = isSim
    ? Object.fromEntries(sim.markets.map((m) => [m.id, getSimPositionHandles(sim, m.id)]))
    : liveHandles;
  const decryptedByMarket = isSim ? simDecryptedByMarket : liveDecrypted;

  return (
    <>
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>

      <div className="page-ambient" aria-hidden="true" />

      <div className="app-layer">
        <Navbar
          route={route}
          isSim={isSim}
          connected={wallet.connected}
          address={wallet.address}
          onNavigate={navigate}
          onToggleMode={handleToggleMode}
          onConnect={handleConnect}
        />

        <main id="main-content" style={{ flex: 1 }}>
          {route.page === "home" && (
            <VaultraHero
              isLive={!isSim}
              marketCount={markets.length}
              bnbUsdPrice={bnbUsdPrice}
              onNavigate={navigate}
            />
          )}

          {route.page === "markets" && (
            <MarketsPage
              markets={markets}
              loading={loadingMarkets}
              bnbUsdPrice={bnbUsdPrice}
              isSim={isSim}
              onOpenMarket={(marketId) => navigate({ page: "market-detail", marketId })}
              onCreateMarket={() => navigate({ page: "create" })}
            />
          )}

          {route.page === "market-detail" && (
            <MarketDetailPage
              market={markets.find((m) => m.id === route.marketId) || null}
              bnbUsdPrice={bnbUsdPrice}
              cusdcBalance={cusdcBalance}
              busy={busy}
              fheProgress={fheProgress}
              isSim={isSim}
              connected={wallet.connected}
              wrongChain={wrongChain}
              operatorApproved={isSim ? sim.operatorApproved : liveOperator}
              onBack={() => navigate({ page: "markets" })}
              onGoShield={() => navigate({ page: "shield" })}
              onGoPortfolio={() => navigate({ page: "portfolio" })}
              onConnect={handleConnect}
              onSwitchChain={handleSwitchChain}
              onPlaceBet={onPlaceBet}
              onRevealBatchOdds={onRevealBatchOdds}
              onResolveAndSettle={onResolveAndSettle}
              onCancel={onCancel}
            />
          )}

          {route.page === "shield" && (
            <ShieldPage
              isSim={isSim}
              connected={wallet.connected}
              usdcBalance={isSim ? sim.usdcBalance : liveUsdcBal}
              cusdcBalance={cusdcBalance}
              cusdcHandle={isSim ? sim.cusdcHandle : liveCusdcHandle}
              operatorApproved={isSim ? sim.operatorApproved : liveOperator}
              busy={busy}
              onMint={onMint}
              onWrap={onWrap}
              onApproveOperator={onApproveOperator}
              onDecryptCusdc={onDecryptCusdc}
              onConnect={handleConnect}
              onGoMarkets={() => navigate({ page: "markets" })}
            />
          )}

          {route.page === "portfolio" && (
            <PortfolioPage
              markets={markets}
              handlesByMarket={handlesByMarket}
              decryptedByMarket={decryptedByMarket}
              busy={busy}
              onDecryptPosition={onDecryptPosition}
              onClaim={onClaim}
              onOpenMarket={(marketId) => navigate({ page: "market-detail", marketId })}
              onBrowseMarkets={() => navigate({ page: "markets" })}
            />
          )}

          {route.page === "create" && (
            <CreateMarketPage
              busy={busy}
              isSim={isSim}
              connected={wallet.connected}
              onConnect={handleConnect}
              onCreateMarket={onCreateMarket}
            />
          )}

          {route.page === "privacy" && (
            <PrivacyPage
              activeVeilAddress={veilAddressOverride}
              logs={logs}
              onOverrideAddress={setVeilAddressOverride}
            />
          )}
        </main>

        <footer className="v-footer">
          <div className="section-shell row-between">
            <div className="row" style={{ gap: 10 }}>
              <BrandMark size={22} />
              <span className="t-xs muted">
                Veil — Confidential Batch Odds Markets on BNB Smart Chain Testnet (Unaudited Hackathon Build)
              </span>
            </div>
            <div className="row" style={{ gap: 16 }}>
              {ADDRESSES.VEIL_MARKET && (
                <a
                  className="t-xs"
                  href={bscScanAddress(ADDRESSES.VEIL_MARKET)}
                  target="_blank"
                  rel="noreferrer"
                >
                  BscScan <ArrowSquareOut size={11} style={{ verticalAlign: "-1px" }} />
                </a>
              )}
              <button
                type="button"
                className="t-xs"
                style={{ background: "transparent", border: "none", color: "#d4d4d8", cursor: "pointer", padding: 0 }}
                onClick={() => navigate({ page: "privacy" })}
              >
                Privacy &amp; Logs
              </button>
              <button
                type="button"
                className="t-xs"
                style={{ background: "transparent", border: "none", color: "#d4d4d8", cursor: "pointer", padding: 0 }}
                onClick={() => navigate({ page: "markets" })}
              >
                Markets
              </button>
            </div>
          </div>
        </footer>
      </div>

      {toast && (
        <div
          className={`banner toast-floating ${
            toast.kind === "error" ? "banner-error" : "banner-ok"
          }`}
          role="status"
          aria-live="polite"
        >
          {toast.text}
        </div>
      )}
    </>
  );
}
