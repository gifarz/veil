export type MarketStatus = "Open" | "Resolving" | "Settled" | "Cancelled";
export type ResolutionType = "ManualArbiter" | "ChainlinkBrackets";

export interface MarketData {
  id: number;
  question: string;
  outcomes: string[];
  creator: string;
  resolver: string;
  bettingDeadline: number;
  resolutionTime: number;
  tailBuffer: number;
  resolutionType: ResolutionType;
  priceFeed: string;
  upperBounds: bigint[]; // 8 decimals, len == outcomes.length - 1
  resolvedPrice: bigint;
  status: MarketStatus;
  winningOutcome: number;
  hasOutcome: boolean;
  totalBetCount: number;
  minBatchSize: number;
  minBatchDuration: number;
  batchOpenedAt: number;
  betsSinceSnapshot: number;
  lastSnapshotBetCount: number;
  snapshotPending: boolean;
  publicSnapshotPools: bigint[];
  lastSnapshotAt: number;
  settledPools: bigint[];
  pendingSnapshotHandles?: string[];
  pendingSettlementHandles?: string[];
}

export interface MarketEventItem {
  id: string;
  marketId: number;
  kind: "bet" | "snapshot_req" | "snapshot" | "resolved" | "settled" | "claimed" | "cancelled";
  actor?: string;
  summary: string;
  detail?: string;
  timestamp?: number;
  blockNumber?: number;
  txHash?: string;
}

export interface OddsSnapshotPoint {
  betCount: number;
  timestamp?: number;
  pools: bigint[];
  txHash?: string;
}

export interface MarketHistory {
  events: MarketEventItem[];
  snapshots: OddsSnapshotPoint[];
  lastBetTxByUser?: string;
}

export interface PositionHandles {
  hasPosition: boolean;
  claimed: boolean;
  stakeHandles: string[];
  payoutHandle: string;
}

export interface DecryptedPosition {
  stakes: bigint[];
  payout: bigint;
}

export interface WalletState {
  address: string | null;
  chainId: number | null;
  connected: boolean;
}

export interface ActivityLog {
  id: string;
  ts: string;
  label: string;
  detail: string;
  txHash?: string;
  kind: "info" | "encrypt" | "decrypt" | "tx" | "error";
}
