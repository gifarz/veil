import deployments from "./deployments.json";

export const BSC_TESTNET_CHAIN_ID = 97;
export const BSC_TESTNET_HEX = "0x61";

export const BSC_TESTNET_PARAMS = {
  chainId: BSC_TESTNET_HEX,
  chainName: "BNB Smart Chain Testnet",
  nativeCurrency: {
    name: "tBNB",
    symbol: "tBNB",
    decimals: 18,
  },
  rpcUrls: [
    import.meta.env.VITE_BSC_TESTNET_RPC_URL || "https://bsc-testnet-rpc.publicnode.com",
  ],
  blockExplorerUrls: ["https://testnet.bscscan.com"],
};

const d97 = (deployments as Record<string, {
  veilMarket: string;
  cUsdcMock: string;
  usdcMock: string;
  wrappersRegistry: string | null;
  chainlinkBnbUsd: string;
  deployV2Block?: number;
}>)["97"];

export const DEPLOY_BLOCK = d97?.deployV2Block ?? 0;

export const ADDRESSES = {
  WRAPPERS_REGISTRY: (d97?.wrappersRegistry ||
    "0x84c5B9669b1BA109D31096c64AFEF1473Ac4Db43") as `0x${string}`,
  CUSDC_MOCK: (d97?.cUsdcMock ||
    "0xbD875FBC6048461f703691793049Da082CeF9e78") as `0x${string}`,
  USDC_MOCK: (d97?.usdcMock ||
    "0xf468c93b4f9c5fc72698d0674b7c5c61ced124dc") as `0x${string}`,
  CHAINLINK_BNB_USD: (d97?.chainlinkBnbUsd ||
    "0x2514895c72f50D8bd4B4F9b1110F0D6bD2c97526") as `0x${string}`,
  VEIL_MARKET: (import.meta.env.VITE_VEIL_MARKET_ADDRESS ||
    d97?.veilMarket ||
    "") as `0x${string}` | "",
};

export const ZAMA_BSC_TESTNET_HOST = {
  ACL: "0x9Adac873Ae2f737AF011f0778305Cff0B220ac36",
  COPROCESSOR: "0x24f6bBCd97E2FE90E43cb9C32B89A9828d8Ece08",
  KMS_VERIFIER: "0x1F7CAD0c05fDED5F988683AdfDB4F242b310cdcB",
  INPUT_VERIFIER: "0xDd378841F0125656b97818d9d371e1027Df4c424",
  PROTOCOL_CONFIG: "0xC320dd3d4e15D8E4c20dff42fE09Aa936A88b3ED",
} as const;

export const USDC_DECIMALS = 6;
export const ONE_USDC = 1_000_000n;
export const MAX_UINT48 = (1n << 48n) - 1n;

export function hasDeployedVeilMarket(): boolean {
  return /^0x[a-fA-F0-9]{40}$/.test(ADDRESSES.VEIL_MARKET);
}

export function formatUsdc(raw: bigint, decimals = 2): string {
  const whole = raw / ONE_USDC;
  const frac = (raw % ONE_USDC).toString().padStart(6, "0").slice(0, decimals);
  return `${whole.toLocaleString("en-US")}.${frac}`;
}

export function parseUsdc(input: string): bigint {
  const cleaned = input.trim();
  if (!cleaned || isNaN(Number(cleaned)) || Number(cleaned) <= 0) {
    throw new Error("Enter a positive cUSDC amount");
  }
  const [w, f = ""] = cleaned.split(".");
  const frac = (f + "000000").slice(0, 6);
  return BigInt(w || "0") * ONE_USDC + BigInt(frac);
}

export function shortAddr(addr: string): string {
  if (!addr || addr.length < 10) return addr;
  return `${addr.slice(0, 6)}…${addr.slice(-4)}`;
}

export function shortHandle(h: string): string {
  if (!h || h === "0x" + "0".repeat(64)) return "0x0000…0000 (empty)";
  return `${h.slice(0, 10)}…${h.slice(-8)}`;
}

export function bscScanAddress(addr: string): string {
  return `https://testnet.bscscan.com/address/${addr}`;
}

export function bscScanTx(txHash: string): string {
  return `https://testnet.bscscan.com/tx/${txHash}`;
}

export const BSC_TESTNET_FAUCET_URL = "https://www.bnbchain.org/en/testnet-faucet";
