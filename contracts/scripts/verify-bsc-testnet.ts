import { JsonRpcProvider, Contract } from "ethers";

const BSC_TESTNET_RPC =
  process.env.BSC_TESTNET_RPC_URL || "https://bsc-testnet-rpc.publicnode.com";

const ADDRESSES = {
  WRAPPERS_REGISTRY: "0x84c5B9669b1BA109D31096c64AFEF1473Ac4Db43",
  CUSDC_MOCK: "0xbD875FBC6048461f703691793049Da082CeF9e78",
  USDC_MOCK: "0xf468c93b4f9c5fc72698d0674b7c5c61ced124dc",
  CHAINLINK_BNB_USD: "0x2514895c72f50D8bd4B4F9b1110F0D6bD2c97526",
} as const;

const ERC20_ABI = [
  "function name() view returns (string)",
  "function symbol() view returns (string)",
  "function decimals() view returns (uint8)",
  "function totalSupply() view returns (uint256)",
];

const ERC7984_WRAPPER_ABI = [
  "function name() view returns (string)",
  "function symbol() view returns (string)",
  "function decimals() view returns (uint8)",
  "function underlying() view returns (address)",
  "function rate() view returns (uint256)",
  "function isOperator(address holder, address spender) view returns (bool)",
  "function confidentialBalanceOf(address account) view returns (bytes32)",
  "function confidentialTotalSupply() view returns (bytes32)",
  "function protocolId() view returns (uint256)",
  // Selectors to verify ERC-7984 ABI presence via bytecode/staticCall checks
  "function setOperator(address operator, uint48 until)",
  "function confidentialTransfer(address to, bytes32 amount) returns (bytes32)",
  "function confidentialTransferFrom(address from, address to, bytes32 amount) returns (bytes32)",
  "function wrap(address to, uint256 amount)",
];

const CHAINLINK_ABI = [
  "function decimals() view returns (uint8)",
  "function description() view returns (string)",
  "function latestRoundData() view returns (uint80, int256, uint256, uint256, uint80)",
];

async function checkSelectorInCode(bytecode: string, signature: string): Promise<{ signature: string; selector: string; found: boolean }> {
  const { id } = await import("ethers");
  const selector = id(signature).slice(2, 10).toLowerCase();
  return {
    signature,
    selector: "0x" + selector,
    found: bytecode.toLowerCase().includes(selector),
  };
}

async function main() {
  console.log("=== Veil BSC Testnet (Chain 97) Live Probe ===");
  console.log("RPC:", BSC_TESTNET_RPC);

  const provider = new JsonRpcProvider(BSC_TESTNET_RPC);
  const network = await provider.getNetwork();
  const blockNumber = await provider.getBlockNumber();
  console.log(`Connected: chainId=${network.chainId.toString()}, block=${blockNumber}\n`);

  // 1. Check bytecode existence for all 4 contracts
  const codes: Record<string, string> = {};
  for (const [label, addr] of Object.entries(ADDRESSES)) {
    const code = await provider.getCode(addr);
    codes[label] = code;
    const exists = code !== "0x" && code.length > 2;
    console.log(`[${label}] ${addr} -> bytecode: ${exists ? `${(code.length - 2) / 2} bytes` : "MISSING"}`);
  }

  // 2. Probe USDCMock metadata
  console.log("\n--- USDCMock ---");
  try {
    const usdc = new Contract(ADDRESSES.USDC_MOCK, ERC20_ABI, provider);
    const [name, symbol, decimals, totalSupply] = await Promise.all([
      usdc.name(),
      usdc.symbol(),
      usdc.decimals(),
      usdc.totalSupply(),
    ]);
    console.log({ name, symbol, decimals: Number(decimals), totalSupply: totalSupply.toString() });
  } catch (err) {
    console.error("USDCMock probe failed:", (err as Error).message);
  }

  // 3. Probe cUSDCMock metadata & ERC-7984 selectors
  console.log("\n--- cUSDCMock (ERC-7984 Wrapper Probe) ---");
  try {
    const cusdc = new Contract(ADDRESSES.CUSDC_MOCK, ERC7984_WRAPPER_ABI, provider);
    const results = await Promise.allSettled([
      cusdc.name(),
      cusdc.symbol(),
      cusdc.decimals(),
      cusdc.underlying(),
      cusdc.rate(),
      cusdc.protocolId(),
      cusdc.isOperator("0x0000000000000000000000000000000000000001", "0x0000000000000000000000000000000000000002"),
      cusdc.confidentialBalanceOf("0x0000000000000000000000000000000000000001"),
      cusdc.confidentialTotalSupply(),
    ]);
    const labels = [
      "name",
      "symbol",
      "decimals",
      "underlying",
      "rate",
      "protocolId",
      "isOperator",
      "confidentialBalanceOf",
      "confidentialTotalSupply",
    ];
    for (let i = 0; i < labels.length; i++) {
      const r = results[i];
      if (r.status === "fulfilled") {
        console.log(`  ${labels[i]}:`, String(r.value));
      } else {
        console.log(`  ${labels[i]}: FAILED (${r.reason?.shortMessage || r.reason?.message})`);
      }
    }

    // Check function selectors directly in deployed bytecode (handles proxy note)
    const sigs = [
      "setOperator(address,uint48)",
      "confidentialTransfer(address,bytes32)",
      "confidentialTransfer(address,bytes32,bytes)",
      "confidentialTransferFrom(address,address,bytes32)",
      "confidentialTransferFrom(address,address,bytes32,bytes)",
      "wrap(address,uint256)",
      "unwrap(address,address,bytes32)",
      "unwrap(address,address,bytes32,bytes)",
      "underlying()",
      "rate()",
    ];
    console.log("  Bytecode selector checks:");
    for (const sig of sigs) {
      const res = await checkSelectorInCode(codes.CUSDC_MOCK, sig);
      console.log(`    ${res.found ? "YES" : "no "} ${res.selector}  ${res.signature}`);
    }
  } catch (err) {
    console.error("cUSDCMock probe failed:", (err as Error).message);
  }

  // 4. Probe Chainlink BNB/USD
  console.log("\n--- Chainlink BNB/USD ---");
  try {
    const feed = new Contract(ADDRESSES.CHAINLINK_BNB_USD, CHAINLINK_ABI, provider);
    const [decimals, description, roundData] = await Promise.all([
      feed.decimals(),
      feed.description(),
      feed.latestRoundData(),
    ]);
    const price = Number(roundData[1]) / 10 ** Number(decimals);
    console.log({
      description,
      decimals: Number(decimals),
      rawAnswer: roundData[1].toString(),
      formattedPriceUSD: price.toFixed(2),
      updatedAt: new Date(Number(roundData[3]) * 1000).toISOString(),
    });
  } catch (err) {
    console.error("Chainlink BNB/USD probe failed:", (err as Error).message);
  }

  console.log("\n=== Probe Complete ===");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
