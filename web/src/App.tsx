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
  readAllMarkets,
  readLiveBnbUsdPrice,
  readMarketHistory,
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
} from "./lib/chain";
import { Navbar } from "./components/Navbar";
import { BrandMark } from "./components/BrandMark";
import { VaultraHero } from "./components/VaultraHero";
import { MarketsPage } from "./pages/MarketsPage";
import { MarketDetailPage, type FheProgress } from "./pages/MarketDetailPage";
import { ShieldPage, type OnboardingProgress } from "./pages/ShieldPage";
import { PortfolioPage } from "./pages/PortfolioPage";
import { CreateMarketPage } from "./pages/CreateMarketPage";
import { PrivacyPage } from "./pages/PrivacyPage";
import type {
  ActivityLog,
  DecryptedPosition,
  MarketData,
  MarketHistory,
  PositionHandles,
  WalletState,
} from "./types";

// Lazy-load @zama-fhe/sdk so the initial landing page bundle stays fast and tiny.
const loadFheClient = () => import("./lib/fheClient");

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
  handles: Hex[],
  attempts = 5
) {
  const { publicDecryptHandleArray } = await loadFheClient();
  let lastErr: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await publicDecryptHandleArray(account, handles);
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
  const [onboardingProgress, setOnboardingProgress] = useState<OnboardingProgress>({
    step: 0,
    label: "",
  });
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
  const [liveHistoryByMarket, setLiveHistoryByMarket] = useState<Record<number, MarketHistory>>({});
  const [liveLastTxByMarket, setLiveLastTxByMarket] = useState<Record<number, string>>({});
  const [liveNativeBal, setLiveNativeBal] = useState<bigint>(1n);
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

  const refreshMarketHistory = useCallback(
    async (marketId: number, marketsList?: MarketData[]) => {
      if (isSim || !activeVeilAddr) return;
      const list = marketsList ?? liveMarkets;
      const m = list.find((x) => x.id === marketId);
      if (!m) return;
      try {
        const hist = await readMarketHistory(
          activeVeilAddr,
          marketId,
          m.minBatchSize,
          m.outcomes,
          wallet.address
        );
        setLiveHistoryByMarket((prev) => ({ ...prev, [marketId]: hist }));
        if (hist.lastBetTxByUser) {
          setLiveLastTxByMarket((prev) => ({ ...prev, [marketId]: hist.lastBetTxByUser! }));
        }
      } catch {
        // Non-fatal: public RPCs may briefly throttle getLogs
      }
    },
    [isSim, activeVeilAddr, liveMarkets, wallet.address]
  );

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
        setLiveNativeBal(tok.nativeBalance);

        const posMap: Record<number, PositionHandles> = {};
        await Promise.all(
          markets.map(async (m) => {
            posMap[m.id] = await readPositionHandles(activeVeilAddr, m.id, account);
          })
        );
        setLiveHandles(posMap);
      }

      if (route.page === "market-detail") {
        void refreshMarketHistory(route.marketId, markets);
      }
    } catch (err) {
      addLog("RPC refresh error", (err as Error).message, "error");
    } finally {
      setLoadingMarkets(false);
    }
  }, [isSim, activeVeilAddr, wallet.address, route, addLog, refreshMarketHistory]);

  useEffect(() => {
    if (!isSim && activeVeilAddr) {
      void refreshLive();
    }
  }, [isSim, activeVeilAddr, wallet.address]);

  useEffect(() => {
    if (!isSim && activeVeilAddr && route.page === "market-detail" && liveMarkets.length > 0) {
      void refreshMarketHistory(route.marketId, liveMarkets);
    }
  }, [route, isSim, activeVeilAddr, liveMarkets.length]);

  const runAction = async (label: string, fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } catch (err) {
      const msg = (err as Error).message || "Unexpected error";
      addLog(`${label} failed`, msg, "error");
      notify("error", msg);
      setFheProgress({ step: 0, label: "" });
      setOnboardingProgress({ step: 0, label: "" });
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

  const handleTryDemo = () => {
    setIsSim(true);
    addLog("Demo mode started", "Exploring Veil without a wallet", "info");
    notify("ok", "Demo mode active — no wallet needed");
    navigate({ page: "markets" });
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

  const onGetStarted = async (wrapAmount: bigint) => {
    await runAction("Get started", async () => {
      if (isSim) {
        setOnboardingProgress({ step: 1, label: "Minting 1,000 test USDC..." });
        await wait(240);
        let next = simMintUsdc(sim, 1_000n * 1_000_000n);
        setOnboardingProgress({ step: 2, label: `Wrapping ${formatUsdc(wrapAmount, 0)} USDC to private cUSDC...` });
        await wait(260);
        next = simWrapUsdc(next, wrapAmount);
        setOnboardingProgress({ step: 3, label: "Enabling private trading..." });
        await wait(220);
        next = simSetOperator(next, true);
        setSim(next);
        setSimCusdcRevealed(true);
        setOnboardingProgress({ step: 4, label: "All set! You can trade privately now." });
        addLog("Quick setup done (demo)", `Minted, shielded ${formatUsdc(wrapAmount, 0)} cUSDC, enabled trading`, "encrypt");
        notify("ok", "Setup complete — ready to trade privately");
        return;
      }

      if (!wallet.address || !activeVeilAddr) throw new Error("Connect your wallet first.");
      const account = wallet.address as Address;

      if (liveUsdcBal < wrapAmount) {
        setOnboardingProgress({ step: 1, label: "Step 1/3: Minting 1,000 test USDCMock..." });
        const mintHash = await txMintUsdc(account, 1_000n * 1_000_000n);
        addLog("Faucet minted", "1,000 USDCMock", "tx", mintHash);
      }

      setOnboardingProgress({
        step: 2,
        label: `Step 2/3: Approving & wrapping ${formatUsdc(wrapAmount, 0)} USDC into private cUSDC...`,
      });
      const wrapHash = await txWrapUsdc(account, wrapAmount);
      addLog("Shielded to cUSDC", `${formatUsdc(wrapAmount, 0)} cUSDC`, "tx", wrapHash);
      setLiveCusdcDecrypted(null);

      if (!liveOperator) {
        setOnboardingProgress({ step: 3, label: "Step 3/3: Enabling private trading..." });
        const opHash = await txSetOperator(account, activeVeilAddr);
        addLog("Operator approved", `VeilMarket ${shortAddr(activeVeilAddr)}`, "tx", opHash);
        setLiveOperator(true);
      }

      setOnboardingProgress({ step: 4, label: "All set! Ready for encrypted trades." });
      notify("ok", "Setup complete — ready to trade privately");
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
      const { userDecryptHandles } = await loadFheClient();
      const res = await userDecryptHandles(wallet.address as Address, [
        { handle: liveCusdcHandle as Hex, contractAddress: ADDRESSES.CUSDC_MOCK },
      ]);
      const val = res[liveCusdcHandle as Hex] ?? 0n;
      setLiveCusdcDecrypted(val);
      addLog("Balance revealed (EIP 712)", `${formatUsdc(val)} cUSDC`, "decrypt");
    });
  };

  const onPlaceBet = async (marketId: number, outcomeIndex: number, amount: bigint) => {
    await runAction("Encrypted trade", async () => {
      if (isSim) {
        setFheProgress({ step: 1, label: "Encrypting outcome choice and stake" });
        await wait(240);
        setFheProgress({ step: 2, label: "Generating zero knowledge input proof" });
        await wait(260);
        setFheProgress({ step: 3, label: "Updating all outcome slots evenly" });
        await wait(240);
        const { next, transferred } = simPlaceBet(sim, marketId, outcomeIndex, amount);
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
            `Requested ${formatUsdc(amount)} exceeded balance or invalid index. Credited 0 cUSDC.`,
            "encrypt"
          );
          notify("ok", "Guard triggered silent zero credit.");
        } else {
          addLog(
            "Trade sealed (demo)",
            `Market #${marketId} updated evenly across all outcomes`,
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
        setFheProgress({ step: 1, label: "Approving VeilMarketV2 operator access" });
        await txSetOperator(account, activeVeilAddr);
        setLiveOperator(true);
      }

      setFheProgress({ step: 2, label: "Encrypting in browser (~15–30s on Zama FHE)" });
      const { encryptBetInputs } = await loadFheClient();
      const { encOutcomeIndex, encAmount, inputProof } = await encryptBetInputs(
        activeVeilAddr,
        account,
        outcomeIndex,
        amount
      );

      setFheProgress({ step: 3, label: "Confirming transaction on BNB Testnet" });
      const hash = await txPlaceBet(
        account,
        activeVeilAddr,
        marketId,
        encOutcomeIndex,
        encAmount,
        inputProof
      );

      setLiveLastTxByMarket((prev) => ({ ...prev, [marketId]: hash }));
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
      if (!market?.pendingSnapshotHandles?.length) {
        throw new Error("Snapshot handles unavailable. Refresh and try again.");
      }
      const dec = await decryptPublicWithRetry(
        account,
        market.pendingSnapshotHandles as Hex[]
      );
      const hash = await txFinalizeOddsSnapshot(
        account,
        activeVeilAddr,
        marketId,
        dec.clearValues,
        dec.decryptionProof
      );
      addLog(
        "Batch odds verified",
        `Market #${marketId} (${dec.clearValues.length} pools updated)`,
        "decrypt",
        hash
      );
      notify("ok", `Batch odds verified for market #${marketId}`);
      await refreshLive();
    });
  };

  const onResolveAndSettle = async (marketId: number, winningOutcome?: number) => {
    await runAction("Resolve and settle", async () => {
      if (isSim) {
        const cur = sim.markets.find((x) => x.id === marketId);
        let state = sim;
        if (cur?.status === "Open") {
          state = simResolve(state, marketId, winningOutcome);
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
        if (market.resolutionType === "ChainlinkBrackets") {
          await txResolveWithOracle(account, activeVeilAddr, marketId);
        } else {
          await txResolveManual(account, activeVeilAddr, marketId, winningOutcome ?? 0);
        }
        const refreshed = await readAllMarkets(activeVeilAddr);
        setLiveMarkets(refreshed);
        market = refreshed.find((x) => x.id === marketId);
      }
      if (!market?.pendingSettlementHandles?.length) {
        throw new Error("Settlement handles unavailable. Refresh and retry.");
      }
      const dec = await decryptPublicWithRetry(
        account,
        market.pendingSettlementHandles as Hex[]
      );
      const hash = await txFinalizeSettlement(
        account,
        activeVeilAddr,
        marketId,
        dec.clearValues,
        dec.decryptionProof
      );
      addLog(
        "Settlement verified",
        `Market #${marketId} (${dec.clearValues.length} pools finalized)`,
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
    outcomes: string[];
    resolutionType: "ManualArbiter" | "ChainlinkBrackets";
    upperBoundsUsd?: string[];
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
          `Market #${marketId} decrypted locally`,
          "decrypt"
        );
        return;
      }
      if (!wallet.address || !activeVeilAddr) throw new Error("Connect your wallet first.");
      const h = liveHandles[marketId];
      if (!h) throw new Error("No position found for this market.");
      const account = wallet.address as Address;
      const items = [
        ...h.stakeHandles.map((handle) => ({
          handle: handle as Hex,
          contractAddress: activeVeilAddr,
        })),
        { handle: h.payoutHandle as Hex, contractAddress: activeVeilAddr },
      ];
      const { userDecryptHandles } = await loadFheClient();
      const res = await userDecryptHandles(account, items);
      const d: DecryptedPosition = {
        stakes: h.stakeHandles.map((handle) => res[handle as Hex] ?? 0n),
        payout: res[h.payoutHandle as Hex] ?? 0n,
      };
      setLiveDecrypted((prev) => ({ ...prev, [marketId]: d }));
      addLog(
        "Position revealed (EIP 712)",
        `Market #${marketId} (${d.stakes.length} outcome slots decrypted)`,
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
  const featuredMarket =
    markets.find((m) => m.id === 0 && m.status === "Open") ||
    markets.find((m) => m.status === "Open" && m.outcomes.length >= 3) ||
    markets[0] ||
    null;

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

  const activeDetailMarketId = route.page === "market-detail" ? route.marketId : -1;
  const detailHistory: MarketHistory | null = isSim
    ? (() => {
        const sm = sim.markets.find((x) => x.id === activeDetailMarketId);
        return sm ? { events: sm.simEvents, snapshots: sm.simSnapshots } : null;
      })()
    : liveHistoryByMarket[activeDetailMarketId] ?? null;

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
              featuredMarket={featuredMarket}
              bnbUsdPrice={bnbUsdPrice}
              onNavigate={navigate}
              onTryDemo={handleTryDemo}
            />
          )}

          {route.page === "markets" && (
            <MarketsPage
              markets={markets}
              loading={loadingMarkets}
              bnbUsdPrice={bnbUsdPrice}
              isSim={isSim}
              connected={wallet.connected}
              onOpenMarket={(marketId) => navigate({ page: "market-detail", marketId })}
              onCreateMarket={() => navigate({ page: "create" })}
              onTryDemo={handleTryDemo}
            />
          )}

          {route.page === "market-detail" && (
            <MarketDetailPage
              market={markets.find((m) => m.id === route.marketId) || null}
              history={detailHistory}
              positionHandles={handlesByMarket[route.marketId] || null}
              bnbUsdPrice={bnbUsdPrice}
              nativeBalance={isSim ? 1n : liveNativeBal}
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
              onRefreshHistory={(id) => void refreshMarketHistory(id)}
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
              nativeBalance={isSim ? 1n : liveNativeBal}
              usdcBalance={isSim ? sim.usdcBalance : liveUsdcBal}
              cusdcBalance={cusdcBalance}
              cusdcHandle={isSim ? sim.cusdcHandle : liveCusdcHandle}
              operatorApproved={isSim ? sim.operatorApproved : liveOperator}
              busy={busy}
              onboardingProgress={onboardingProgress}
              onMint={onMint}
              onWrap={onWrap}
              onApproveOperator={onApproveOperator}
              onGetStarted={onGetStarted}
              onDecryptCusdc={onDecryptCusdc}
              onConnect={handleConnect}
              onTryDemo={handleTryDemo}
              onGoMarkets={() => navigate({ page: "markets" })}
            />
          )}

          {route.page === "portfolio" && (
            <PortfolioPage
              markets={markets}
              handlesByMarket={handlesByMarket}
              decryptedByMarket={decryptedByMarket}
              lastTxByMarket={liveLastTxByMarket}
              walletAddress={wallet.address}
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
                style={{
                  background: "transparent",
                  border: "none",
                  color: "#d4d4d8",
                  cursor: "pointer",
                  padding: 0,
                }}
                onClick={() => navigate({ page: "privacy" })}
              >
                Privacy &amp; Logs
              </button>
              <button
                type="button"
                className="t-xs"
                style={{
                  background: "transparent",
                  border: "none",
                  color: "#d4d4d8",
                  cursor: "pointer",
                  padding: 0,
                }}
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
