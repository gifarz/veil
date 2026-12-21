import { ONE_USDC, ADDRESSES } from "../config/contracts";
import type { MarketData, PositionHandles, DecryptedPosition } from "../types";

/**
 * Deterministic in-browser FHE simulator mirroring VeilMarket.sol line-for-line.
 * Active automatically when VITE_VEIL_MARKET_ADDRESS is not yet deployed on BSC Testnet,
 * or toggled explicitly so reviewers can test every encrypted lifecycle step immediately.
 */

function fakeHandle(tag: string, seed: number): string {
  let hash = 2166136261;
  const s = `${tag}:${seed}:${Date.now()}:${Math.random()}`;
  for (let i = 0; i < s.length; i++) {
    hash ^= s.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const body = (hash >>> 0).toString(16).padStart(8, "0").repeat(6);
  // Mirror real BSC Testnet Zama handle suffix: chainId=0x61 (97), euint64=0x05, ver=0x00
  return `0x${body}000000000000610500`;
}

export interface SimPositionInternal {
  hasPosition: boolean;
  claimed: boolean;
  yesStake: bigint;
  noStake: bigint;
  payout: bigint;
  yesStakeHandle: string;
  noStakeHandle: string;
  payoutHandle: string;
}

export interface SimMarketInternal extends MarketData {
  liveYesPool: bigint;
  liveNoPool: bigint;
  frozenSnapshotYes: bigint;
  frozenSnapshotNo: bigint;
  frozenSettlementYes: bigint;
  frozenSettlementNo: bigint;
  positions: Record<string, SimPositionInternal>;
}

export interface SimState {
  userAddress: string;
  usdcBalance: bigint;
  usdcAllowance: bigint;
  cusdcBalance: bigint;
  cusdcHandle: string;
  operatorApproved: boolean;
  bnbUsdPrice: bigint; // 8 decimals
  markets: SimMarketInternal[];
}

export function createInitialSimState(): SimState {
  const now = Math.floor(Date.now() / 1000);
  const simUser = "0xA11cE00000000000000000000000000000007984";
  return {
    userAddress: simUser,
    usdcBalance: 5_000n * ONE_USDC,
    usdcAllowance: 0n,
    cusdcBalance: 2_500n * ONE_USDC,
    cusdcHandle: fakeHandle("cusdc", 1),
    operatorApproved: true,
    bnbUsdPrice: 439_79000000n, // matches live BSC Testnet Chainlink read ($439.79)
    markets: [
      {
        id: 0,
        question: "Will BNB/USD close at or above $500.00 (Chainlink Feed)?",
        creator: "0xD3p10y3r00000000000000000000000000000001",
        resolver: "0xD3p10y3r00000000000000000000000000000001",
        bettingDeadline: now + 7 * 86400,
        resolutionTime: now + 7 * 86400 + 3600,
        tailBuffer: 600,
        resolutionType: "ChainlinkAboveOrEqual",
        priceFeed: ADDRESSES.CHAINLINK_BNB_USD,
        targetPrice: 500_00000000n,
        resolvedPrice: 0n,
        status: "Open",
        outcome: "Unresolved",
        totalBetCount: 5,
        minBatchSize: 3,
        betsSinceSnapshot: 2,
        lastSnapshotBetCount: 3,
        snapshotPending: false,
        publicSnapshotYes: 620n * ONE_USDC,
        publicSnapshotNo: 380n * ONE_USDC,
        lastSnapshotAt: now - 1800,
        settledYesPool: 0n,
        settledNoPool: 0n,
        liveYesPool: 820n * ONE_USDC,
        liveNoPool: 580n * ONE_USDC,
        frozenSnapshotYes: 620n * ONE_USDC,
        frozenSnapshotNo: 380n * ONE_USDC,
        frozenSettlementYes: 0n,
        frozenSettlementNo: 0n,
        positions: {
          "0xB0b0000000000000000000000000000000000002": {
            hasPosition: true,
            claimed: false,
            yesStake: 0n,
            noStake: 580n * ONE_USDC,
            payout: 0n,
            yesStakeHandle: fakeHandle("pos-y", 2),
            noStakeHandle: fakeHandle("pos-n", 2),
            payoutHandle: "0x" + "0".repeat(64),
          },
          "0xCa20100000000000000000000000000000000003": {
            hasPosition: true,
            claimed: false,
            yesStake: 820n * ONE_USDC,
            noStake: 0n,
            payout: 0n,
            yesStakeHandle: fakeHandle("pos-y", 3),
            noStakeHandle: fakeHandle("pos-n", 3),
            payoutHandle: "0x" + "0".repeat(64),
          },
        },
      },
      {
        id: 1,
        question: "Will BNB Chain weekly DEX volume exceed $10B next epoch?",
        creator: "0xD3p10y3r00000000000000000000000000000001",
        resolver: simUser,
        bettingDeadline: now + 5 * 86400,
        resolutionTime: now + 5 * 86400 + 3600,
        tailBuffer: 600,
        resolutionType: "ManualArbiter",
        priceFeed: "0x0000000000000000000000000000000000000000",
        targetPrice: 0n,
        resolvedPrice: 0n,
        status: "Open",
        outcome: "Unresolved",
        totalBetCount: 3,
        minBatchSize: 3,
        betsSinceSnapshot: 3,
        lastSnapshotBetCount: 0,
        snapshotPending: false,
        publicSnapshotYes: 0n,
        publicSnapshotNo: 0n,
        lastSnapshotAt: 0,
        settledYesPool: 0n,
        settledNoPool: 0n,
        liveYesPool: 450n * ONE_USDC,
        liveNoPool: 300n * ONE_USDC,
        frozenSnapshotYes: 0n,
        frozenSnapshotNo: 0n,
        frozenSettlementYes: 0n,
        frozenSettlementNo: 0n,
        positions: {
          "0xB0b0000000000000000000000000000000000002": {
            hasPosition: true,
            claimed: false,
            yesStake: 450n * ONE_USDC,
            noStake: 0n,
            payout: 0n,
            yesStakeHandle: fakeHandle("m1-y", 2),
            noStakeHandle: fakeHandle("m1-n", 2),
            payoutHandle: "0x" + "0".repeat(64),
          },
          "0xCa20100000000000000000000000000000000003": {
            hasPosition: true,
            claimed: false,
            yesStake: 0n,
            noStake: 300n * ONE_USDC,
            payout: 0n,
            yesStakeHandle: fakeHandle("m1-y", 3),
            noStakeHandle: fakeHandle("m1-n", 3),
            payoutHandle: "0x" + "0".repeat(64),
          },
        },
      },
    ],
  };
}

export function simMintUsdc(state: SimState, amount: bigint): SimState {
  return { ...state, usdcBalance: state.usdcBalance + amount };
}

export function simWrapUsdc(state: SimState, amount: bigint): SimState {
  if (amount > state.usdcBalance) throw new Error("Insufficient USDCMock balance");
  return {
    ...state,
    usdcBalance: state.usdcBalance - amount,
    cusdcBalance: state.cusdcBalance + amount,
    cusdcHandle: fakeHandle("cusdc", Number(state.cusdcBalance + amount)),
  };
}

export function simSetOperator(state: SimState, approved: boolean): SimState {
  return { ...state, operatorApproved: approved };
}

export function simPlaceBet(
  state: SimState,
  marketId: number,
  isYes: boolean,
  requestedAmount: bigint
): { next: SimState; transferred: bigint } {
  if (!state.operatorApproved) throw new Error("Approve VeilMarket operator first");
  // ERC-7984 silent zero-transfer defense simulation!
  const transferred = requestedAmount <= state.cusdcBalance ? requestedAmount : 0n;

  const markets = state.markets.map((m) => {
    if (m.id !== marketId) return m;
    if (m.status !== "Open") throw new Error("Market is not open");
    const yesDelta = isYes ? transferred : 0n;
    const noDelta = isYes ? 0n : transferred;
    const prev = m.positions[state.userAddress] || {
      hasPosition: false,
      claimed: false,
      yesStake: 0n,
      noStake: 0n,
      payout: 0n,
      yesStakeHandle: "0x" + "0".repeat(64),
      noStakeHandle: "0x" + "0".repeat(64),
      payoutHandle: "0x" + "0".repeat(64),
    };
    return {
      ...m,
      liveYesPool: m.liveYesPool + yesDelta,
      liveNoPool: m.liveNoPool + noDelta,
      totalBetCount: m.totalBetCount + 1,
      betsSinceSnapshot: m.betsSinceSnapshot + 1,
      positions: {
        ...m.positions,
        [state.userAddress]: {
          ...prev,
          hasPosition: true,
          yesStake: prev.yesStake + yesDelta,
          noStake: prev.noStake + noDelta,
          yesStakeHandle: fakeHandle(`m${marketId}-y`, m.totalBetCount + 1),
          noStakeHandle: fakeHandle(`m${marketId}-n`, m.totalBetCount + 1),
        },
      },
    };
  });

  return {
    next: {
      ...state,
      cusdcBalance: state.cusdcBalance - transferred,
      cusdcHandle: fakeHandle("cusdc", Math.floor(Math.random() * 99999)),
      markets,
    },
    transferred,
  };
}

export function simRequestSnapshot(state: SimState, marketId: number): SimState {
  return {
    ...state,
    markets: state.markets.map((m) => {
      if (m.id !== marketId) return m;
      if (m.betsSinceSnapshot < m.minBatchSize) {
        throw new Error(`Need ${m.minBatchSize - m.betsSinceSnapshot} more bet(s) for K-anonymity batch`);
      }
      return {
        ...m,
        snapshotPending: true,
        frozenSnapshotYes: m.liveYesPool,
        frozenSnapshotNo: m.liveNoPool,
        lastSnapshotBetCount: m.totalBetCount,
        betsSinceSnapshot: 0,
        pendingSnapshotYesHandle: fakeHandle(`snap-y-${marketId}`, m.totalBetCount),
        pendingSnapshotNoHandle: fakeHandle(`snap-n-${marketId}`, m.totalBetCount),
      };
    }),
  };
}

export function simFinalizeSnapshot(state: SimState, marketId: number): SimState {
  return {
    ...state,
    markets: state.markets.map((m) => {
      if (m.id !== marketId) return m;
      return {
        ...m,
        snapshotPending: false,
        publicSnapshotYes: m.frozenSnapshotYes,
        publicSnapshotNo: m.frozenSnapshotNo,
        lastSnapshotAt: Math.floor(Date.now() / 1000),
      };
    }),
  };
}

export function simResolve(state: SimState, marketId: number, yesWon?: boolean): SimState {
  return {
    ...state,
    markets: state.markets.map((m) => {
      if (m.id !== marketId) return m;
      const isOracle = m.resolutionType === "ChainlinkAboveOrEqual";
      const outcomeBool = isOracle ? state.bnbUsdPrice >= m.targetPrice : Boolean(yesWon);
      return {
        ...m,
        status: "Resolving",
        outcome: outcomeBool ? "Yes" : "No",
        resolvedPrice: isOracle ? state.bnbUsdPrice : 0n,
        frozenSettlementYes: m.liveYesPool,
        frozenSettlementNo: m.liveNoPool,
        pendingSettlementYesHandle: fakeHandle(`set-y-${marketId}`, m.totalBetCount),
        pendingSettlementNoHandle: fakeHandle(`set-n-${marketId}`, m.totalBetCount),
      };
    }),
  };
}

export function simFinalizeSettlement(state: SimState, marketId: number): SimState {
  return {
    ...state,
    markets: state.markets.map((m) => {
      if (m.id !== marketId) return m;
      return {
        ...m,
        status: "Settled",
        settledYesPool: m.frozenSettlementYes,
        settledNoPool: m.frozenSettlementNo,
      };
    }),
  };
}

export function simCancel(state: SimState, marketId: number): SimState {
  return {
    ...state,
    markets: state.markets.map((m) =>
      m.id === marketId ? { ...m, status: "Cancelled" } : m
    ),
  };
}

export function simClaim(state: SimState, marketId: number): { next: SimState; payout: bigint } {
  let payoutOut = 0n;
  const markets = state.markets.map((m) => {
    if (m.id !== marketId) return m;
    const pos = m.positions[state.userAddress];
    if (!pos || !pos.hasPosition) throw new Error("No position to claim");
    if (pos.claimed) throw new Error("Already claimed");

    let payout = 0n;
    if (m.status === "Cancelled") {
      payout = pos.yesStake + pos.noStake;
    } else {
      const total = m.settledYesPool + m.settledNoPool;
      const winningPool = m.outcome === "Yes" ? m.settledYesPool : m.settledNoPool;
      if (winningPool === 0n) {
        payout = pos.yesStake + pos.noStake;
      } else {
        const userWin = m.outcome === "Yes" ? pos.yesStake : pos.noStake;
        payout = (userWin * total) / winningPool;
      }
    }
    payoutOut = payout;

    return {
      ...m,
      positions: {
        ...m.positions,
        [state.userAddress]: {
          ...pos,
          claimed: true,
          payout,
          payoutHandle: fakeHandle(`pay-${marketId}`, m.totalBetCount),
        },
      },
    };
  });

  return {
    next: {
      ...state,
      cusdcBalance: state.cusdcBalance + payoutOut,
      cusdcHandle: fakeHandle("cusdc", Math.floor(Math.random() * 99999)),
      markets,
    },
    payout: payoutOut,
  };
}

export function simCreateMarket(
  state: SimState,
  params: {
    question: string;
    resolutionType: "ManualArbiter" | "ChainlinkAboveOrEqual";
    targetPriceUsd?: string;
    minBatchSize: number;
    durationSeconds?: number;
  }
): SimState {
  const now = Math.floor(Date.now() / 1000);
  const duration = Math.max(300, params.durationSeconds ?? 7 * 86400);
  const id = state.markets.length;
  const targetPrice =
    params.resolutionType === "ChainlinkAboveOrEqual"
      ? BigInt(Math.round(Number(params.targetPriceUsd || "450") * 1e8))
      : 0n;

  return {
    ...state,
    markets: [
      ...state.markets,
      {
        id,
        question: params.question,
        creator: state.userAddress,
        resolver: state.userAddress,
        bettingDeadline: now + duration,
        resolutionTime: now + duration,
        tailBuffer: duration <= 1800 ? 0 : 600,
        resolutionType: params.resolutionType,
        priceFeed:
          params.resolutionType === "ChainlinkAboveOrEqual"
            ? ADDRESSES.CHAINLINK_BNB_USD
            : "0x0000000000000000000000000000000000000000",
        targetPrice,
        resolvedPrice: 0n,
        status: "Open",
        outcome: "Unresolved",
        totalBetCount: 0,
        minBatchSize: Math.max(3, params.minBatchSize),
        betsSinceSnapshot: 0,
        lastSnapshotBetCount: 0,
        snapshotPending: false,
        publicSnapshotYes: 0n,
        publicSnapshotNo: 0n,
        lastSnapshotAt: 0,
        settledYesPool: 0n,
        settledNoPool: 0n,
        liveYesPool: 0n,
        liveNoPool: 0n,
        frozenSnapshotYes: 0n,
        frozenSnapshotNo: 0n,
        frozenSettlementYes: 0n,
        frozenSettlementNo: 0n,
        positions: {},
      },
    ],
  };
}

export function getSimPositionHandles(state: SimState, marketId: number): PositionHandles {
  const m = state.markets.find((x) => x.id === marketId);
  const pos = m?.positions[state.userAddress];
  if (!pos || !pos.hasPosition) {
    return {
      hasPosition: false,
      claimed: false,
      yesStakeHandle: "0x" + "0".repeat(64),
      noStakeHandle: "0x" + "0".repeat(64),
      payoutHandle: "0x" + "0".repeat(64),
    };
  }
  return {
    hasPosition: pos.hasPosition,
    claimed: pos.claimed,
    yesStakeHandle: pos.yesStakeHandle,
    noStakeHandle: pos.noStakeHandle,
    payoutHandle: pos.payoutHandle,
  };
}

export function getSimDecryptedPosition(state: SimState, marketId: number): DecryptedPosition {
  const m = state.markets.find((x) => x.id === marketId);
  const pos = m?.positions[state.userAddress];
  return {
    yesStake: pos?.yesStake ?? 0n,
    noStake: pos?.noStake ?? 0n,
    payout: pos?.payout ?? 0n,
  };
}
