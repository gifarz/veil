import { ONE_USDC, ADDRESSES, shortAddr } from "../config/contracts";
import type {
  MarketData,
  MarketEventItem,
  OddsSnapshotPoint,
  PositionHandles,
  DecryptedPosition,
} from "../types";

function fakeHandle(tag: string, seed: number): string {
  let hash = 2166136261;
  const s = `${tag}:${seed}:${Date.now()}:${Math.random()}`;
  for (let i = 0; i < s.length; i++) {
    hash ^= s.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const body = (hash >>> 0).toString(16).padStart(8, "0").repeat(6);
  return `0x${body}000000000000610500`;
}

export interface SimPositionInternal {
  hasPosition: boolean;
  claimed: boolean;
  stakes: bigint[];
  stakeHandles: string[];
  payout: bigint;
  payoutHandle: string;
}

export interface SimMarketInternal extends MarketData {
  livePools: bigint[];
  frozenSnapshotPools: bigint[];
  frozenSettlementPools: bigint[];
  positions: Record<string, SimPositionInternal>;
  simEvents: MarketEventItem[];
  simSnapshots: OddsSnapshotPoint[];
}

export interface SimState {
  userAddress: string;
  usdcBalance: bigint;
  cusdcBalance: bigint;
  cusdcHandle: string;
  operatorApproved: boolean;
  bnbUsdPrice: bigint;
  markets: SimMarketInternal[];
}

export function createInitialSimState(): SimState {
  const now = Math.floor(Date.now() / 1000);
  const simUser = "0xA11cE00000000000000000000000000000007984";
  return {
    userAddress: simUser,
    usdcBalance: 5_000n * ONE_USDC,
    cusdcBalance: 2_500n * ONE_USDC,
    cusdcHandle: fakeHandle("cusdc", 1),
    operatorApproved: true,
    bnbUsdPrice: 439_79000000n,
    markets: [
      {
        id: 0,
        question: "Where will BNB/USD close at settlement?",
        outcomes: ["Under $400", "$400 to $450", "$450 to $500", "$500 or above"],
        creator: "0xD3p10y3r00000000000000000000000000000001",
        resolver: "0xD3p10y3r00000000000000000000000000000001",
        bettingDeadline: now + 33 * 86400,
        resolutionTime: now + 33 * 86400,
        tailBuffer: 600,
        resolutionType: "ChainlinkBrackets",
        priceFeed: ADDRESSES.CHAINLINK_BNB_USD,
        upperBounds: [400_00000000n, 450_00000000n, 500_00000000n],
        resolvedPrice: 0n,
        status: "Open",
        winningOutcome: 0,
        hasOutcome: false,
        totalBetCount: 5,
        minBatchSize: 3,
        minBatchDuration: 300,
        batchOpenedAt: now - 1800,
        betsSinceSnapshot: 2,
        lastSnapshotBetCount: 3,
        snapshotPending: false,
        publicSnapshotPools: [180n * ONE_USDC, 420n * ONE_USDC, 260n * ONE_USDC, 140n * ONE_USDC],
        lastSnapshotAt: now - 1800,
        settledPools: [0n, 0n, 0n, 0n],
        livePools: [220n * ONE_USDC, 540n * ONE_USDC, 300n * ONE_USDC, 180n * ONE_USDC],
        frozenSnapshotPools: [180n * ONE_USDC, 420n * ONE_USDC, 260n * ONE_USDC, 140n * ONE_USDC],
        frozenSettlementPools: [0n, 0n, 0n, 0n],
        positions: {},
        simSnapshots: [
          { betCount: 3, pools: [180n * ONE_USDC, 420n * ONE_USDC, 260n * ONE_USDC, 140n * ONE_USDC] },
        ],
        simEvents: [
          { id: "s0-5", marketId: 0, kind: "bet", actor: "0x7f3a0000000000000000000000000000000091c2", summary: "0x7f3a…91c2 placed a sealed trade", detail: "2 of 3 in batch • trade #5" },
          { id: "s0-4", marketId: 0, kind: "bet", actor: "0x44c10000000000000000000000000000000028ab", summary: "0x44c1…28ab placed a sealed trade", detail: "1 of 3 in batch • trade #4" },
          { id: "s0-snap", marketId: 0, kind: "snapshot", summary: "Batch revealed: odds updated", detail: "Aggregate snapshot after trade #3" },
          { id: "s0-3", marketId: 0, kind: "bet", actor: "0x91e2000000000000000000000000000000000a44", summary: "0x91e2…0a44 placed a sealed trade", detail: "3 of 3 in batch • trade #3" },
        ],
      },
      {
        id: 1,
        question: "Will BNB/USD trade at or above $450.00 at settlement?",
        outcomes: ["NO", "YES"],
        creator: "0xD3p10y3r00000000000000000000000000000001",
        resolver: "0xD3p10y3r00000000000000000000000000000001",
        bettingDeadline: now + 33 * 86400,
        resolutionTime: now + 33 * 86400,
        tailBuffer: 600,
        resolutionType: "ChainlinkBrackets",
        priceFeed: ADDRESSES.CHAINLINK_BNB_USD,
        upperBounds: [450_00000000n],
        resolvedPrice: 0n,
        status: "Open",
        winningOutcome: 0,
        hasOutcome: false,
        totalBetCount: 3,
        minBatchSize: 3,
        minBatchDuration: 300,
        batchOpenedAt: now - 600,
        betsSinceSnapshot: 3,
        lastSnapshotBetCount: 0,
        snapshotPending: false,
        publicSnapshotPools: [0n, 0n],
        lastSnapshotAt: 0,
        settledPools: [0n, 0n],
        livePools: [300n * ONE_USDC, 450n * ONE_USDC],
        frozenSnapshotPools: [0n, 0n],
        frozenSettlementPools: [0n, 0n],
        positions: {},
        simSnapshots: [],
        simEvents: [
          { id: "s1-3", marketId: 1, kind: "bet", actor: "0x2a8800000000000000000000000000000000d912", summary: "0x2a88…d912 placed a sealed trade", detail: "3 of 3 in batch • ready to reveal" },
        ],
      },
      {
        id: 2,
        question: "Which track leads BNB Privacy Hackathon submissions?",
        outcomes: ["Zama FHE", "Nym Mixnet", "AnomaPay", "Hinkal"],
        creator: "0xD3p10y3r00000000000000000000000000000001",
        resolver: simUser,
        bettingDeadline: now + 33 * 86400,
        resolutionTime: now + 33 * 86400,
        tailBuffer: 600,
        resolutionType: "ManualArbiter",
        priceFeed: "0x0000000000000000000000000000000000000000",
        upperBounds: [],
        resolvedPrice: 0n,
        status: "Open",
        winningOutcome: 0,
        hasOutcome: false,
        totalBetCount: 4,
        minBatchSize: 3,
        minBatchDuration: 300,
        batchOpenedAt: now - 900,
        betsSinceSnapshot: 1,
        lastSnapshotBetCount: 3,
        snapshotPending: false,
        publicSnapshotPools: [520n * ONE_USDC, 260n * ONE_USDC, 140n * ONE_USDC, 80n * ONE_USDC],
        lastSnapshotAt: now - 900,
        settledPools: [0n, 0n, 0n, 0n],
        livePools: [620n * ONE_USDC, 260n * ONE_USDC, 140n * ONE_USDC, 80n * ONE_USDC],
        frozenSnapshotPools: [520n * ONE_USDC, 260n * ONE_USDC, 140n * ONE_USDC, 80n * ONE_USDC],
        frozenSettlementPools: [0n, 0n, 0n, 0n],
        positions: {},
        simSnapshots: [
          { betCount: 3, pools: [520n * ONE_USDC, 260n * ONE_USDC, 140n * ONE_USDC, 80n * ONE_USDC] },
        ],
        simEvents: [
          { id: "s2-4", marketId: 2, kind: "bet", actor: "0x55d0000000000000000000000000000000001c7b", summary: "0x55d0…1c7b placed a sealed trade", detail: "1 of 3 in batch • trade #4" },
          { id: "s2-snap", marketId: 2, kind: "snapshot", summary: "Batch revealed: odds updated", detail: "Aggregate snapshot after trade #3" },
        ],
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
  outcomeIndex: number,
  requestedAmount: bigint
): { next: SimState; transferred: bigint } {
  if (!state.operatorApproved) throw new Error("Approve VeilMarketV2 operator first");
  const target = state.markets.find((x) => x.id === marketId);
  if (!target) throw new Error("Market not found");
  const validIdx = outcomeIndex >= 0 && outcomeIndex < target.outcomes.length;
  const safeReq = validIdx ? requestedAmount : 0n;
  const transferred = safeReq <= state.cusdcBalance ? safeReq : 0n;

  const markets = state.markets.map((m) => {
    if (m.id !== marketId) return m;
    if (m.status !== "Open") throw new Error("Market is not open");
    const n = m.outcomes.length;
    const prev = m.positions[state.userAddress] || {
      hasPosition: false,
      claimed: false,
      stakes: Array(n).fill(0n),
      stakeHandles: Array(n).fill("0x" + "0".repeat(64)),
      payout: 0n,
      payoutHandle: "0x" + "0".repeat(64),
    };
    const nextPools = m.livePools.map((p, i) => (i === outcomeIndex ? p + transferred : p));
    const nextStakes = prev.stakes.map((s, i) => (i === outcomeIndex ? s + transferred : s));
    const nextHandles = prev.stakeHandles.map((_, i) =>
      fakeHandle(`m${marketId}-o${i}`, m.totalBetCount + 1)
    );
    const nextTotal = m.totalBetCount + 1;
    const nextSince = m.betsSinceSnapshot + 1;
    const evt: MarketEventItem = {
      id: `sim-bet-${marketId}-${nextTotal}-${Date.now()}`,
      marketId,
      kind: "bet",
      actor: state.userAddress,
      summary: `${shortAddr(state.userAddress)} placed a sealed trade`,
      detail: `${nextSince} of ${m.minBatchSize} in batch • trade #${nextTotal}`,
    };
    return {
      ...m,
      livePools: nextPools,
      totalBetCount: nextTotal,
      betsSinceSnapshot: nextSince,
      simEvents: [evt, ...m.simEvents].slice(0, 30),
      positions: {
        ...m.positions,
        [state.userAddress]: {
          ...prev,
          hasPosition: true,
          stakes: nextStakes,
          stakeHandles: nextHandles,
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
        throw new Error(`Need ${m.minBatchSize - m.betsSinceSnapshot} more trade(s) for batch`);
      }
      return {
        ...m,
        snapshotPending: true,
        frozenSnapshotPools: [...m.livePools],
        lastSnapshotBetCount: m.totalBetCount,
        betsSinceSnapshot: 0,
        batchOpenedAt: Math.floor(Date.now() / 1000),
        pendingSnapshotHandles: m.livePools.map((_, i) =>
          fakeHandle(`snap-${marketId}-${i}`, m.totalBetCount)
        ),
      };
    }),
  };
}

export function simFinalizeSnapshot(state: SimState, marketId: number): SimState {
  return {
    ...state,
    markets: state.markets.map((m) => {
      if (m.id !== marketId) return m;
      const evt: MarketEventItem = {
        id: `sim-snap-${marketId}-${m.lastSnapshotBetCount}-${Date.now()}`,
        marketId,
        kind: "snapshot",
        summary: "Batch revealed: odds updated",
        detail: `Aggregate snapshot after trade #${m.lastSnapshotBetCount}`,
      };
      return {
        ...m,
        snapshotPending: false,
        publicSnapshotPools: [...m.frozenSnapshotPools],
        lastSnapshotAt: Math.floor(Date.now() / 1000),
        simSnapshots: [
          ...m.simSnapshots,
          { betCount: m.lastSnapshotBetCount, pools: [...m.frozenSnapshotPools] },
        ],
        simEvents: [evt, ...m.simEvents].slice(0, 30),
      };
    }),
  };
}

export function simResolve(
  state: SimState,
  marketId: number,
  winningOutcome?: number
): SimState {
  return {
    ...state,
    markets: state.markets.map((m) => {
      if (m.id !== marketId) return m;
      let winner = winningOutcome ?? 0;
      let resolvedPrice = 0n;
      if (m.resolutionType === "ChainlinkBrackets") {
        resolvedPrice = state.bnbUsdPrice;
        winner = m.upperBounds.length;
        for (let i = 0; i < m.upperBounds.length; i++) {
          if (state.bnbUsdPrice < m.upperBounds[i]) {
            winner = i;
            break;
          }
        }
      }
      return {
        ...m,
        status: "Resolving",
        winningOutcome: winner,
        hasOutcome: true,
        resolvedPrice,
        frozenSettlementPools: [...m.livePools],
        pendingSettlementHandles: m.livePools.map((_, i) =>
          fakeHandle(`settle-${marketId}-${i}`, m.totalBetCount)
        ),
      };
    }),
  };
}

export function simFinalizeSettlement(state: SimState, marketId: number): SimState {
  return {
    ...state,
    markets: state.markets.map((m) => {
      if (m.id !== marketId) return m;
      const winLabel = m.outcomes[m.winningOutcome] || `Option ${m.winningOutcome + 1}`;
      const evt: MarketEventItem = {
        id: `sim-settled-${marketId}-${Date.now()}`,
        marketId,
        kind: "settled",
        summary: `Market settled: ${winLabel}`,
        detail: "Final encrypted pools verified onchain",
      };
      return {
        ...m,
        status: "Settled",
        settledPools: [...m.frozenSettlementPools],
        publicSnapshotPools: [...m.frozenSettlementPools],
        simSnapshots: [
          ...m.simSnapshots,
          { betCount: Number.MAX_SAFE_INTEGER, pools: [...m.frozenSettlementPools] },
        ],
        simEvents: [evt, ...m.simEvents].slice(0, 30),
      };
    }),
  };
}

export function simCancel(state: SimState, marketId: number): SimState {
  return {
    ...state,
    markets: state.markets.map((m) => {
      if (m.id !== marketId) return m;
      const evt: MarketEventItem = {
        id: `sim-cancel-${marketId}-${Date.now()}`,
        marketId,
        kind: "cancelled",
        actor: state.userAddress,
        summary: "Market cancelled for private refunds",
        detail: `Triggered by ${shortAddr(state.userAddress)}`,
      };
      return { ...m, status: "Cancelled", simEvents: [evt, ...m.simEvents].slice(0, 30) };
    }),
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
      payout = pos.stakes.reduce((a, b) => a + b, 0n);
    } else {
      const total = m.settledPools.reduce((a, b) => a + b, 0n);
      const winPool = m.settledPools[m.winningOutcome] ?? 0n;
      if (winPool === 0n) {
        payout = pos.stakes.reduce((a, b) => a + b, 0n);
      } else {
        const userWin = pos.stakes[m.winningOutcome] ?? 0n;
        payout = (userWin * total) / winPool;
      }
    }
    payoutOut = payout;

    const evt: MarketEventItem = {
      id: `sim-claim-${marketId}-${Date.now()}`,
      marketId,
      kind: "claimed",
      actor: state.userAddress,
      summary: `${shortAddr(state.userAddress)} claimed a private payout`,
      detail: "Encrypted cUSDC transfer completed",
    };

    return {
      ...m,
      simEvents: [evt, ...m.simEvents].slice(0, 30),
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
    outcomes: string[];
    resolutionType: "ManualArbiter" | "ChainlinkBrackets";
    upperBoundsUsd?: string[];
    minBatchSize: number;
    durationSeconds: number;
  }
): SimState {
  const now = Math.floor(Date.now() / 1000);
  const id = state.markets.length;
  const n = params.outcomes.length;
  const upperBounds =
    params.resolutionType === "ChainlinkBrackets"
      ? (params.upperBoundsUsd || []).map((v) => BigInt(Math.round(Number(v) * 1e8)))
      : [];

  return {
    ...state,
    markets: [
      ...state.markets,
      {
        id,
        question: params.question,
        outcomes: params.outcomes,
        creator: state.userAddress,
        resolver: state.userAddress,
        bettingDeadline: now + params.durationSeconds,
        resolutionTime: now + params.durationSeconds,
        tailBuffer: params.durationSeconds <= 1800 ? 0 : 600,
        resolutionType: params.resolutionType,
        priceFeed:
          params.resolutionType === "ChainlinkBrackets"
            ? ADDRESSES.CHAINLINK_BNB_USD
            : "0x0000000000000000000000000000000000000000",
        upperBounds,
        resolvedPrice: 0n,
        status: "Open",
        winningOutcome: 0,
        hasOutcome: false,
        totalBetCount: 0,
        minBatchSize: Math.max(3, params.minBatchSize),
        minBatchDuration: params.durationSeconds <= 1800 ? 60 : 300,
        batchOpenedAt: now,
        betsSinceSnapshot: 0,
        lastSnapshotBetCount: 0,
        snapshotPending: false,
        publicSnapshotPools: Array(n).fill(0n),
        lastSnapshotAt: 0,
        settledPools: Array(n).fill(0n),
        livePools: Array(n).fill(0n),
        frozenSnapshotPools: Array(n).fill(0n),
        frozenSettlementPools: Array(n).fill(0n),
        positions: {},
        simEvents: [],
        simSnapshots: [],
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
      stakeHandles: [],
      payoutHandle: "0x" + "0".repeat(64),
    };
  }
  return {
    hasPosition: pos.hasPosition,
    claimed: pos.claimed,
    stakeHandles: pos.stakeHandles,
    payoutHandle: pos.payoutHandle,
  };
}

export function getSimDecryptedPosition(state: SimState, marketId: number): DecryptedPosition {
  const m = state.markets.find((x) => x.id === marketId);
  const pos = m?.positions[state.userAddress];
  return {
    stakes: pos?.stakes ?? [],
    payout: pos?.payout ?? 0n,
  };
}
