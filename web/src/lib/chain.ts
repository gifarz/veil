import {
  createPublicClient,
  createWalletClient,
  custom,
  fallback,
  http,
  parseAbiItem,
  zeroAddress,
  type Abi,
  type Address,
  type EIP1193Provider,
  type Hex,
} from "viem";
import { bscTestnet as viemBscTestnet } from "viem/chains";

import VeilMarketV2Abi from "../abi/VeilMarketV2.json";
import USDCMockAbi from "../abi/USDCMock.json";
import ConfidentialUSDCMockAbi from "../abi/ConfidentialUSDCMock.json";
import ChainlinkAbi from "../abi/IChainlinkAggregatorV3.json";
import { ADDRESSES, BSC_TESTNET_PARAMS, DEPLOY_BLOCK, MAX_UINT48, shortAddr } from "../config/contracts";
import type {
  MarketData,
  MarketEventItem,
  MarketHistory,
  MarketStatus,
  OddsSnapshotPoint,
  PositionHandles,
  ResolutionType,
} from "../types";

const VEIL_ABI = VeilMarketV2Abi as Abi;
const USDC_ABI = USDCMockAbi as Abi;
const CUSDC_ABI = ConfidentialUSDCMockAbi as Abi;
const CHAINLINK_ABI = ChainlinkAbi as Abi;

const STATUS_MAP: MarketStatus[] = ["Open", "Resolving", "Settled", "Cancelled"];
const RES_TYPE_MAP: ResolutionType[] = ["ManualArbiter", "ChainlinkBrackets"];

const EVT_BET = parseAbiItem(
  "event EncryptedBetPlaced(uint256 indexed marketId, address indexed bettor, uint32 totalBetCount, uint32 betsSinceSnapshot)"
);
const EVT_SNAP_FINAL = parseAbiItem(
  "event OddsSnapshotFinalized(uint256 indexed marketId, uint64[] clearPools, uint32 snapshotBetCount)"
);
const EVT_SETTLED = parseAbiItem(
  "event MarketSettled(uint256 indexed marketId, uint8 winningOutcome, uint64[] settledPools)"
);
const EVT_CLAIMED = parseAbiItem(
  "event PositionClaimed(uint256 indexed marketId, address indexed bettor)"
);
const EVT_CANCELLED = parseAbiItem(
  "event MarketCancelled(uint256 indexed marketId, address indexed caller)"
);

export function getPublicClient() {
  return createPublicClient({
    chain: viemBscTestnet,
    transport: fallback([
      http(BSC_TESTNET_PARAMS.rpcUrls[0]),
      http("https://data-seed-prebsc-1-s1.bnbchain.org:8545"),
    ]),
  });
}

export function getWalletClient(account: Address) {
  if (!window.ethereum) throw new Error("No EVM wallet detected");
  return createWalletClient({
    account,
    chain: viemBscTestnet,
    transport: custom(window.ethereum as EIP1193Provider),
  });
}

export async function readLiveBnbUsdPrice(): Promise<bigint> {
  const data = (await getPublicClient().readContract({
    address: ADDRESSES.CHAINLINK_BNB_USD,
    abi: CHAINLINK_ABI,
    functionName: "latestRoundData",
  })) as readonly [bigint, bigint, bigint, bigint, bigint];
  return data[1];
}

export async function readNativeBalance(account: Address): Promise<bigint> {
  return getPublicClient().getBalance({ address: account });
}

export async function readUserTokenState(account: Address, veilMarketAddress: Address) {
  const client = getPublicClient();
  const [usdcBalance, cusdcHandle, operatorApproved, nativeBalance] = await Promise.all([
    client.readContract({
      address: ADDRESSES.USDC_MOCK,
      abi: USDC_ABI,
      functionName: "balanceOf",
      args: [account],
    }) as Promise<bigint>,
    client.readContract({
      address: ADDRESSES.CUSDC_MOCK,
      abi: CUSDC_ABI,
      functionName: "confidentialBalanceOf",
      args: [account],
    }) as Promise<Hex>,
    client.readContract({
      address: ADDRESSES.CUSDC_MOCK,
      abi: CUSDC_ABI,
      functionName: "isOperator",
      args: [account, veilMarketAddress],
    }) as Promise<boolean>,
    client.getBalance({ address: account }),
  ]);
  return { usdcBalance, cusdcHandle, operatorApproved, nativeBalance };
}

export async function readAllMarkets(veilMarketAddress: Address): Promise<MarketData[]> {
  const client = getPublicClient();
  const count = (await client.readContract({
    address: veilMarketAddress,
    abi: VEIL_ABI,
    functionName: "marketCount",
  })) as bigint;

  const markets: MarketData[] = [];
  for (let i = 0n; i < count; i++) {
    const [mv, pending] = await Promise.all([
      client.readContract({
        address: veilMarketAddress,
        abi: VEIL_ABI,
        functionName: "getMarket",
        args: [i],
      }) as Promise<{
        id: bigint;
        question: string;
        outcomes: string[];
        creator: string;
        resolver: string;
        bettingDeadline: bigint;
        resolutionTime: bigint;
        tailBuffer: bigint;
        resolutionType: number;
        priceFeed: string;
        upperBounds: bigint[];
        resolvedPrice: bigint;
        status: number;
        winningOutcome: number;
        hasOutcome: boolean;
        totalBetCount: number;
        minBatchSize: number;
        minBatchDuration: bigint;
        batchOpenedAt: bigint;
        betsSinceSnapshot: number;
        lastSnapshotBetCount: number;
        snapshotPending: boolean;
        publicSnapshotPools: bigint[];
        lastSnapshotAt: bigint;
        settledPools: bigint[];
      }>,
      client.readContract({
        address: veilMarketAddress,
        abi: VEIL_ABI,
        functionName: "getPendingHandles",
        args: [i],
      }) as Promise<readonly [boolean, Hex[], boolean, Hex[]]>,
    ]);

    markets.push({
      id: Number(mv.id),
      question: mv.question,
      outcomes: [...mv.outcomes],
      creator: mv.creator,
      resolver: mv.resolver,
      bettingDeadline: Number(mv.bettingDeadline),
      resolutionTime: Number(mv.resolutionTime),
      tailBuffer: Number(mv.tailBuffer),
      resolutionType: RES_TYPE_MAP[mv.resolutionType] || "ManualArbiter",
      priceFeed: mv.priceFeed,
      upperBounds: [...mv.upperBounds],
      resolvedPrice: mv.resolvedPrice,
      status: STATUS_MAP[mv.status] || "Open",
      winningOutcome: Number(mv.winningOutcome),
      hasOutcome: mv.hasOutcome,
      totalBetCount: Number(mv.totalBetCount),
      minBatchSize: Number(mv.minBatchSize),
      minBatchDuration: Number(mv.minBatchDuration),
      batchOpenedAt: Number(mv.batchOpenedAt),
      betsSinceSnapshot: Number(mv.betsSinceSnapshot),
      lastSnapshotBetCount: Number(mv.lastSnapshotBetCount),
      snapshotPending: mv.snapshotPending,
      publicSnapshotPools: [...mv.publicSnapshotPools],
      lastSnapshotAt: Number(mv.lastSnapshotAt),
      settledPools: [...mv.settledPools],
      pendingSnapshotHandles: [...pending[1]],
      pendingSettlementHandles: [...pending[3]],
    });
  }
  return markets;
}

export async function readPositionHandles(
  veilMarketAddress: Address,
  marketId: number,
  user: Address
): Promise<PositionHandles> {
  const res = (await getPublicClient().readContract({
    address: veilMarketAddress,
    abi: VEIL_ABI,
    functionName: "getPositionHandles",
    args: [BigInt(marketId), user],
  })) as readonly [boolean, boolean, Hex[], Hex];
  return {
    hasPosition: res[0],
    claimed: res[1],
    stakeHandles: [...res[2]],
    payoutHandle: res[3],
  };
}

/**
 * Fetches recent on-chain activity & batch snapshot history for a market
 * using safe chunked getLogs queries compatible with public BSC Testnet RPCs.
 */
export async function readMarketHistory(
  veilMarketAddress: Address,
  marketId: number,
  minBatchSize: number,
  outcomes: string[],
  userAddress?: string | null
): Promise<MarketHistory> {
  const client = getPublicClient();
  const latest = await client.getBlockNumber();
  const chunkSize = 20000n;
  // Scan from exact contract deployment block (or safe 100k fallback) so seeded trades never age out.
  const deployStart = DEPLOY_BLOCK > 0 ? BigInt(DEPLOY_BLOCK) : 0n;
  const fallbackStart = latest > 100000n ? latest - 100000n : 0n;
  const startBlock = deployStart > 0n && latest - deployStart <= 300000n ? deployStart : fallbackStart;
  const mId = BigInt(marketId);

  const bets: MarketEventItem[] = [];
  const snaps: { item: MarketEventItem; point: OddsSnapshotPoint }[] = [];
  const settledEvts: MarketEventItem[] = [];
  const claimedEvts: MarketEventItem[] = [];
  const cancelledEvts: MarketEventItem[] = [];
  let lastBetTxByUser: string | undefined;

  const safeLogs = async <TEvent>(
    event: TEvent,
    fromBlock: bigint,
    toBlock: bigint
  ) => {
    try {
      return await client.getLogs({
        address: veilMarketAddress,
        event: event as typeof EVT_BET,
        args: { marketId: mId },
        fromBlock,
        toBlock,
      });
    } catch {
      return [];
    }
  };

  for (let from = startBlock; from <= latest; from += chunkSize) {
    const to = from + chunkSize - 1n > latest ? latest : from + chunkSize - 1n;
    const [betLogs, snapLogs, setLogs, claimLogs, cancelLogs] = await Promise.all([
      safeLogs(EVT_BET, from, to),
      safeLogs(EVT_SNAP_FINAL, from, to),
      safeLogs(EVT_SETTLED, from, to),
      safeLogs(EVT_CLAIMED, from, to),
      safeLogs(EVT_CANCELLED, from, to),
    ]);

    for (const log of betLogs as Array<{
      args: { bettor?: string; totalBetCount?: number; betsSinceSnapshot?: number };
      blockNumber: bigint;
      transactionHash: Hex;
      logIndex: number;
    }>) {
      const bettor = log.args.bettor || "";
      const since = Number(log.args.betsSinceSnapshot ?? 0);
      const total = Number(log.args.totalBetCount ?? 0);
      if (userAddress && bettor.toLowerCase() === userAddress.toLowerCase()) {
        lastBetTxByUser = log.transactionHash;
      }
      bets.push({
        id: `${log.transactionHash}-${log.logIndex}`,
        marketId,
        kind: "bet",
        actor: bettor,
        summary: `${shortAddr(bettor)} placed a sealed trade`,
        detail: `${since} of ${minBatchSize} in batch • trade #${total}`,
        blockNumber: Number(log.blockNumber),
        txHash: log.transactionHash,
      });
    }

    for (const log of snapLogs as Array<{
      args: { clearPools?: readonly bigint[]; snapshotBetCount?: number };
      blockNumber: bigint;
      transactionHash: Hex;
      logIndex: number;
    }>) {
      const pools = [...(log.args.clearPools || [])].map((v) => BigInt(v));
      const betCount = Number(log.args.snapshotBetCount ?? 0);
      snaps.push({
        item: {
          id: `${log.transactionHash}-${log.logIndex}`,
          marketId,
          kind: "snapshot",
          summary: "Batch revealed: odds updated",
          detail: `Aggregate snapshot after trade #${betCount}`,
          blockNumber: Number(log.blockNumber),
          txHash: log.transactionHash,
        },
        point: {
          betCount,
          pools,
          txHash: log.transactionHash,
        },
      });
    }

    for (const log of setLogs as Array<{
      args: { winningOutcome?: number; settledPools?: readonly bigint[] };
      blockNumber: bigint;
      transactionHash: Hex;
      logIndex: number;
    }>) {
      const winIdx = Number(log.args.winningOutcome ?? 0);
      const label = outcomes[winIdx] || `Option ${winIdx + 1}`;
      settledEvts.push({
        id: `${log.transactionHash}-${log.logIndex}`,
        marketId,
        kind: "settled",
        summary: `Market settled: ${label}`,
        detail: "Final encrypted pools verified onchain",
        blockNumber: Number(log.blockNumber),
        txHash: log.transactionHash,
      });
      if (log.args.settledPools?.length) {
        snaps.push({
          item: {
            id: `${log.transactionHash}-pt`,
            marketId,
            kind: "settled",
            summary: "",
            blockNumber: Number(log.blockNumber),
            txHash: log.transactionHash,
          },
          point: {
            betCount: Number.MAX_SAFE_INTEGER,
            pools: [...log.args.settledPools].map((v) => BigInt(v)),
            txHash: log.transactionHash,
          },
        });
      }
    }

    for (const log of claimLogs as Array<{
      args: { bettor?: string };
      blockNumber: bigint;
      transactionHash: Hex;
      logIndex: number;
    }>) {
      const bettor = log.args.bettor || "";
      claimedEvts.push({
        id: `${log.transactionHash}-${log.logIndex}`,
        marketId,
        kind: "claimed",
        actor: bettor,
        summary: `${shortAddr(bettor)} claimed a private payout`,
        detail: "Encrypted cUSDC transfer completed",
        blockNumber: Number(log.blockNumber),
        txHash: log.transactionHash,
      });
    }

    for (const log of cancelLogs as Array<{
      args: { caller?: string };
      blockNumber: bigint;
      transactionHash: Hex;
      logIndex: number;
    }>) {
      const caller = log.args.caller || "";
      cancelledEvts.push({
        id: `${log.transactionHash}-${log.logIndex}`,
        marketId,
        kind: "cancelled",
        actor: caller,
        summary: "Market cancelled for private refunds",
        detail: `Triggered by ${shortAddr(caller)}`,
        blockNumber: Number(log.blockNumber),
        txHash: log.transactionHash,
      });
    }
  }

  const allEvents = [
    ...bets,
    ...snaps.filter((s) => Boolean(s.item.summary)).map((s) => s.item),
    ...settledEvts,
    ...claimedEvts,
    ...cancelledEvts,
  ].sort((a, b) => (b.blockNumber ?? 0) - (a.blockNumber ?? 0));

  const sortedPoints = snaps
    .map((s) => s.point)
    .sort((a, b) => a.betCount - b.betCount);

  return {
    events: allEvents.slice(0, 40),
    snapshots: sortedPoints,
    lastBetTxByUser,
  };
}

async function sendAndWait(
  account: Address,
  address: Address,
  abi: Abi,
  functionName: string,
  args: readonly unknown[]
): Promise<Hex> {
  const hash = await getWalletClient(account).writeContract({
    address,
    abi,
    functionName,
    args,
    account,
  });
  await getPublicClient().waitForTransactionReceipt({ hash });
  return hash;
}

export async function txMintUsdc(account: Address, amount: bigint): Promise<Hex> {
  return sendAndWait(account, ADDRESSES.USDC_MOCK, USDC_ABI, "mint", [account, amount]);
}

export async function txWrapUsdc(account: Address, amount: bigint): Promise<Hex> {
  await sendAndWait(account, ADDRESSES.USDC_MOCK, USDC_ABI, "approve", [
    ADDRESSES.CUSDC_MOCK,
    amount,
  ]);
  return sendAndWait(account, ADDRESSES.CUSDC_MOCK, CUSDC_ABI, "wrap", [account, amount]);
}

export async function txSetOperator(account: Address, veilMarketAddress: Address): Promise<Hex> {
  return sendAndWait(account, ADDRESSES.CUSDC_MOCK, CUSDC_ABI, "setOperator", [
    veilMarketAddress,
    MAX_UINT48,
  ]);
}

export async function txCreateMarket(
  account: Address,
  veilMarketAddress: Address,
  params: {
    question: string;
    outcomes: string[];
    resolutionType: ResolutionType;
    upperBoundsUsd?: string[];
    minBatchSize: number;
    durationSeconds: number;
  }
): Promise<Hex> {
  const now = BigInt(Math.floor(Date.now() / 1000));
  const duration = BigInt(Math.max(300, params.durationSeconds));
  const deadline = now + duration;
  const isOracle = params.resolutionType === "ChainlinkBrackets";
  const upperBounds = isOracle
    ? (params.upperBoundsUsd || []).map((v) => BigInt(Math.round(Number(v) * 1e8)))
    : [];

  return sendAndWait(account, veilMarketAddress, VEIL_ABI, "createMarket", [
    {
      question: params.question,
      outcomes: params.outcomes,
      resolver: account,
      bettingDeadline: deadline,
      resolutionTime: deadline,
      tailBuffer: duration <= 1800n ? 0n : 600n,
      minBatchSize: Math.max(3, params.minBatchSize),
      minBatchDuration: duration <= 1800n ? 60n : 300n,
      resolutionType: isOracle ? 1 : 0,
      priceFeed: isOracle ? ADDRESSES.CHAINLINK_BNB_USD : zeroAddress,
      upperBounds,
    },
  ]);
}

export async function txPlaceBet(
  account: Address,
  veilMarketAddress: Address,
  marketId: number,
  encOutcomeIndex: Hex,
  encAmount: Hex,
  inputProof: Hex
): Promise<Hex> {
  return sendAndWait(account, veilMarketAddress, VEIL_ABI, "placeBet", [
    BigInt(marketId),
    encOutcomeIndex,
    encAmount,
    inputProof,
  ]);
}

export async function txRequestOddsSnapshot(
  account: Address,
  veilMarketAddress: Address,
  marketId: number
): Promise<Hex> {
  return sendAndWait(account, veilMarketAddress, VEIL_ABI, "requestOddsSnapshot", [
    BigInt(marketId),
  ]);
}

export async function txFinalizeOddsSnapshot(
  account: Address,
  veilMarketAddress: Address,
  marketId: number,
  clearPools: bigint[],
  decryptionProof: Hex
): Promise<Hex> {
  return sendAndWait(account, veilMarketAddress, VEIL_ABI, "finalizeOddsSnapshot", [
    BigInt(marketId),
    clearPools,
    decryptionProof,
  ]);
}

export async function txResolveManual(
  account: Address,
  veilMarketAddress: Address,
  marketId: number,
  winningOutcome: number
): Promise<Hex> {
  return sendAndWait(account, veilMarketAddress, VEIL_ABI, "resolveManual", [
    BigInt(marketId),
    winningOutcome,
  ]);
}

export async function txResolveWithOracle(
  account: Address,
  veilMarketAddress: Address,
  marketId: number
): Promise<Hex> {
  return sendAndWait(account, veilMarketAddress, VEIL_ABI, "resolveWithOracle", [
    BigInt(marketId),
  ]);
}

export async function txFinalizeSettlement(
  account: Address,
  veilMarketAddress: Address,
  marketId: number,
  clearPools: bigint[],
  decryptionProof: Hex
): Promise<Hex> {
  return sendAndWait(account, veilMarketAddress, VEIL_ABI, "finalizeSettlement", [
    BigInt(marketId),
    clearPools,
    decryptionProof,
  ]);
}

export async function txCancelMarket(
  account: Address,
  veilMarketAddress: Address,
  marketId: number
): Promise<Hex> {
  return sendAndWait(account, veilMarketAddress, VEIL_ABI, "cancelMarket", [BigInt(marketId)]);
}

export async function txClaim(
  account: Address,
  veilMarketAddress: Address,
  marketId: number
): Promise<Hex> {
  return sendAndWait(account, veilMarketAddress, VEIL_ABI, "claim", [BigInt(marketId)]);
}
