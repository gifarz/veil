import { ZamaSDK, indexedDBStorage, isEncryptedValueZero } from "@zama-fhe/sdk";
import { createConfig } from "@zama-fhe/sdk/viem";
import { web } from "@zama-fhe/sdk/web";
import { bscTestnet } from "@zama-fhe/sdk/chains";
import {
  createPublicClient,
  createWalletClient,
  custom,
  http,
  zeroAddress,
  type Abi,
  type Address,
  type EIP1193Provider,
  type Hex,
} from "viem";
import { bscTestnet as viemBscTestnet } from "viem/chains";

import VeilMarketAbi from "../abi/VeilMarket.json";
import USDCMockAbi from "../abi/USDCMock.json";
import ConfidentialUSDCMockAbi from "../abi/ConfidentialUSDCMock.json";
import ChainlinkAbi from "../abi/IChainlinkAggregatorV3.json";
import {
  ADDRESSES,
  BSC_TESTNET_PARAMS,
  MAX_UINT48,
} from "../config/contracts";
import type { MarketData, MarketStatus, Outcome, PositionHandles, ResolutionType } from "../types";

const VEIL_ABI = VeilMarketAbi as Abi;
const USDC_ABI = USDCMockAbi as Abi;
const CUSDC_ABI = ConfidentialUSDCMockAbi as Abi;
const CHAINLINK_ABI = ChainlinkAbi as Abi;

const STATUS_MAP: MarketStatus[] = ["Open", "Resolving", "Settled", "Cancelled"];
const RES_TYPE_MAP: ResolutionType[] = ["ManualArbiter", "ChainlinkAboveOrEqual"];
const OUTCOME_MAP: Outcome[] = ["Unresolved", "No", "Yes"];

let cachedSdk: { account: string; sdk: ZamaSDK } | null = null;

export function getPublicClient() {
  return createPublicClient({
    chain: viemBscTestnet,
    transport: http(BSC_TESTNET_PARAMS.rpcUrls[0]),
  });
}

export function getWalletClient(account: Address) {
  if (!window.ethereum) {
    throw new Error("No EVM wallet detected");
  }
  return createWalletClient({
    account,
    chain: viemBscTestnet,
    transport: custom(window.ethereum as EIP1193Provider),
  });
}

export function getZamaSdk(account: Address): ZamaSDK {
  if (cachedSdk && cachedSdk.account.toLowerCase() === account.toLowerCase()) {
    return cachedSdk.sdk;
  }
  const publicClient = getPublicClient();
  const walletClient = getWalletClient(account);
  const config = createConfig({
    chains: [bscTestnet],
    publicClient,
    walletClient,
    ethereum: window.ethereum as EIP1193Provider,
    relayers: {
      [bscTestnet.id]: web({ offloadEncrypt: "auto" }),
    },
    storage: indexedDBStorage,
  });
  const sdk = new ZamaSDK(config);
  cachedSdk = { account, sdk };
  return sdk;
}

export async function encryptBetInputs(
  veilMarketAddress: Address,
  userAddress: Address,
  isYes: boolean,
  amount: bigint
): Promise<{ encIsYes: Hex; encAmount: Hex; inputProof: Hex }> {
  const sdk = getZamaSdk(userAddress);
  const res = await sdk.encrypt({
    values: [
      { type: "ebool", value: isYes },
      { type: "euint64", value: amount },
    ],
    contractAddress: veilMarketAddress,
    userAddress,
  });
  return {
    encIsYes: res.encryptedValues[0],
    encAmount: res.encryptedValues[1],
    inputProof: res.inputProof,
  };
}

export async function userDecryptHandles(
  account: Address,
  items: { handle: Hex; contractAddress: Address }[]
): Promise<Record<Hex, bigint>> {
  const out: Record<Hex, bigint> = {};
  const nonZero = items.filter((x) => {
    if (isEncryptedValueZero(x.handle)) {
      out[x.handle] = 0n;
      return false;
    }
    return true;
  });

  if (nonZero.length === 0) return out;

  const sdk = getZamaSdk(account);
  const decrypted = await sdk.decryption.decryptValues(
    nonZero.map((x) => ({
      encryptedValue: x.handle,
      contractAddress: x.contractAddress,
    }))
  );

  for (const item of nonZero) {
    const val = decrypted[item.handle];
    out[item.handle] = typeof val === "bigint" ? val : BigInt(val ?? 0);
  }
  return out;
}

export async function publicDecryptHandles(
  account: Address,
  yesHandle: Hex,
  noHandle: Hex
): Promise<{ clearYes: bigint; clearNo: bigint; decryptionProof: Hex }> {
  const sdk = getZamaSdk(account);
  const res = await sdk.decryption.decryptPublicValues([yesHandle, noHandle]);
  const rawYes = res.clearValues[yesHandle];
  const rawNo = res.clearValues[noHandle];
  return {
    clearYes: typeof rawYes === "bigint" ? rawYes : BigInt(rawYes ?? 0),
    clearNo: typeof rawNo === "bigint" ? rawNo : BigInt(rawNo ?? 0),
    decryptionProof: res.decryptionProof,
  };
}

// ---------------------------------------------------------------------------
// On-Chain Reads (BSC Testnet Chain ID 97)
// ---------------------------------------------------------------------------

export async function readLiveBnbUsdPrice(): Promise<bigint> {
  const client = getPublicClient();
  const data = (await client.readContract({
    address: ADDRESSES.CHAINLINK_BNB_USD,
    abi: CHAINLINK_ABI,
    functionName: "latestRoundData",
  })) as readonly [bigint, bigint, bigint, bigint, bigint];
  return data[1];
}

export async function readUserTokenState(account: Address, veilMarketAddress: Address) {
  const client = getPublicClient();
  const [usdcBalance, cusdcHandle, operatorApproved] = await Promise.all([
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
  ]);
  return { usdcBalance, cusdcHandle, operatorApproved };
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
        creator: string;
        resolver: string;
        bettingDeadline: bigint;
        resolutionTime: bigint;
        tailBuffer: bigint;
        resolutionType: number;
        priceFeed: string;
        targetPrice: bigint;
        resolvedPrice: bigint;
        status: number;
        outcome: number;
        totalBetCount: number;
        minBatchSize: number;
        betsSinceSnapshot: number;
        lastSnapshotBetCount: number;
        snapshotPending: boolean;
        publicSnapshotYes: bigint;
        publicSnapshotNo: bigint;
        lastSnapshotAt: bigint;
        settledYesPool: bigint;
        settledNoPool: bigint;
      }>,
      client.readContract({
        address: veilMarketAddress,
        abi: VEIL_ABI,
        functionName: "getPendingHandles",
        args: [i],
      }) as Promise<readonly [boolean, Hex, Hex, boolean, Hex, Hex]>,
    ]);

    markets.push({
      id: Number(mv.id),
      question: mv.question,
      creator: mv.creator,
      resolver: mv.resolver,
      bettingDeadline: Number(mv.bettingDeadline),
      resolutionTime: Number(mv.resolutionTime),
      tailBuffer: Number(mv.tailBuffer),
      resolutionType: RES_TYPE_MAP[mv.resolutionType] || "ManualArbiter",
      priceFeed: mv.priceFeed,
      targetPrice: mv.targetPrice,
      resolvedPrice: mv.resolvedPrice,
      status: STATUS_MAP[mv.status] || "Open",
      outcome: OUTCOME_MAP[mv.outcome] || "Unresolved",
      totalBetCount: Number(mv.totalBetCount),
      minBatchSize: Number(mv.minBatchSize),
      betsSinceSnapshot: Number(mv.betsSinceSnapshot),
      lastSnapshotBetCount: Number(mv.lastSnapshotBetCount),
      snapshotPending: mv.snapshotPending,
      publicSnapshotYes: mv.publicSnapshotYes,
      publicSnapshotNo: mv.publicSnapshotNo,
      lastSnapshotAt: Number(mv.lastSnapshotAt),
      settledYesPool: mv.settledYesPool,
      settledNoPool: mv.settledNoPool,
      pendingSnapshotYesHandle: pending[1],
      pendingSnapshotNoHandle: pending[2],
      pendingSettlementYesHandle: pending[4],
      pendingSettlementNoHandle: pending[5],
    });
  }
  return markets;
}

export async function readPositionHandles(
  veilMarketAddress: Address,
  marketId: number,
  user: Address
): Promise<PositionHandles> {
  const client = getPublicClient();
  const res = (await client.readContract({
    address: veilMarketAddress,
    abi: VEIL_ABI,
    functionName: "getPositionHandles",
    args: [BigInt(marketId), user],
  })) as readonly [boolean, boolean, Hex, Hex, Hex];
  return {
    hasPosition: res[0],
    claimed: res[1],
    yesStakeHandle: res[2],
    noStakeHandle: res[3],
    payoutHandle: res[4],
  };
}

// ---------------------------------------------------------------------------
// On-Chain Writes (BSC Testnet Chain ID 97)
// ---------------------------------------------------------------------------

async function sendAndWait(
  account: Address,
  address: Address,
  abi: Abi,
  functionName: string,
  args: readonly unknown[]
): Promise<Hex> {
  const wallet = getWalletClient(account);
  const pub = getPublicClient();
  const hash = await wallet.writeContract({
    address,
    abi,
    functionName,
    args,
    account,
  });
  await pub.waitForTransactionReceipt({ hash });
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

export async function txSetOperator(
  account: Address,
  veilMarketAddress: Address
): Promise<Hex> {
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
    resolutionType: ResolutionType;
    targetPriceUsd?: string;
    minBatchSize: number;
    durationSeconds?: number;
  }
): Promise<Hex> {
  const now = BigInt(Math.floor(Date.now() / 1000));
  const duration = BigInt(Math.max(300, params.durationSeconds ?? 7 * 86400));
  const deadline = now + duration;
  const resolutionTime = deadline;
  const tailBuffer = duration <= 1800n ? 0n : 600n;
  const isOracle = params.resolutionType === "ChainlinkAboveOrEqual";
  const targetPrice = isOracle
    ? BigInt(Math.round(Number(params.targetPriceUsd || "450") * 1e8))
    : 0n;

  return sendAndWait(account, veilMarketAddress, VEIL_ABI, "createMarket", [
    {
      question: params.question,
      resolver: account,
      bettingDeadline: deadline,
      resolutionTime,
      tailBuffer,
      minBatchSize: Math.max(3, params.minBatchSize),
      resolutionType: isOracle ? 1 : 0,
      priceFeed: isOracle ? ADDRESSES.CHAINLINK_BNB_USD : zeroAddress,
      targetPrice,
    },
  ]);
}

export async function txPlaceBet(
  account: Address,
  veilMarketAddress: Address,
  marketId: number,
  encIsYes: Hex,
  encAmount: Hex,
  inputProof: Hex
): Promise<Hex> {
  return sendAndWait(account, veilMarketAddress, VEIL_ABI, "placeBet", [
    BigInt(marketId),
    encIsYes,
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
  clearYes: bigint,
  clearNo: bigint,
  decryptionProof: Hex
): Promise<Hex> {
  return sendAndWait(account, veilMarketAddress, VEIL_ABI, "finalizeOddsSnapshot", [
    BigInt(marketId),
    clearYes,
    clearNo,
    decryptionProof,
  ]);
}

export async function txResolveManual(
  account: Address,
  veilMarketAddress: Address,
  marketId: number,
  yesWon: boolean
): Promise<Hex> {
  return sendAndWait(account, veilMarketAddress, VEIL_ABI, "resolveManual", [
    BigInt(marketId),
    yesWon,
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
  clearYesPool: bigint,
  clearNoPool: bigint,
  decryptionProof: Hex
): Promise<Hex> {
  return sendAndWait(account, veilMarketAddress, VEIL_ABI, "finalizeSettlement", [
    BigInt(marketId),
    clearYesPool,
    clearNoPool,
    decryptionProof,
  ]);
}

export async function txCancelMarket(
  account: Address,
  veilMarketAddress: Address,
  marketId: number
): Promise<Hex> {
  return sendAndWait(account, veilMarketAddress, VEIL_ABI, "cancelMarket", [
    BigInt(marketId),
  ]);
}

export async function txClaim(
  account: Address,
  veilMarketAddress: Address,
  marketId: number
): Promise<Hex> {
  return sendAndWait(account, veilMarketAddress, VEIL_ABI, "claim", [BigInt(marketId)]);
}
