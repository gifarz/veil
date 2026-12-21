export type MarketStatus = "Open" | "Resolving" | "Settled" | "Cancelled";
export type ResolutionType = "ManualArbiter" | "ChainlinkAboveOrEqual";
export type Outcome = "Unresolved" | "No" | "Yes";

export interface MarketData {
  id: number;
  question: string;
  creator: string;
  resolver: string;
  bettingDeadline: number; // unix sec
  resolutionTime: number; // unix sec
  tailBuffer: number; // sec
  resolutionType: ResolutionType;
  priceFeed: string;
  targetPrice: bigint; // 8 decimals for Chainlink
  resolvedPrice: bigint;
  status: MarketStatus;
  outcome: Outcome;
  totalBetCount: number;
  minBatchSize: number;
  betsSinceSnapshot: number;
  lastSnapshotBetCount: number;
  snapshotPending: boolean;
  publicSnapshotYes: bigint;
  publicSnapshotNo: bigint;
  lastSnapshotAt: number;
  settledYesPool: bigint;
  settledNoPool: bigint;
  // Pending handles for publicDecrypt
  pendingSnapshotYesHandle?: string;
  pendingSnapshotNoHandle?: string;
  pendingSettlementYesHandle?: string;
  pendingSettlementNoHandle?: string;
}

export interface PositionHandles {
  hasPosition: boolean;
  claimed: boolean;
  yesStakeHandle: string;
  noStakeHandle: string;
  payoutHandle: string;
}

export interface DecryptedPosition {
  yesStake: bigint;
  noStake: bigint;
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
