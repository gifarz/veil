import * as dotenv from "dotenv";
import * as fs from "fs";
import * as path from "path";
import { Contract, ContractFactory, JsonRpcProvider, Wallet, ZeroAddress, formatEther } from "ethers";

dotenv.config();

const CANONICAL_BSC_TESTNET = {
  WRAPPERS_REGISTRY: "0x84c5B9669b1BA109D31096c64AFEF1473Ac4Db43",
  CUSDC_MOCK: "0xbD875FBC6048461f703691793049Da082CeF9e78",
  USDC_MOCK: "0xf468c93b4f9c5fc72698d0674b7c5c61ced124dc",
  CHAINLINK_BNB_USD: "0x2514895c72f50D8bd4B4F9b1110F0D6bD2c97526",
};

async function main() {
  const rpcUrl = process.env.BSC_TESTNET_RPC_URL || "https://bsc-testnet-rpc.publicnode.com";
  const rawKey = process.env.DEPLOYER_PRIVATE_KEY || "";
  if (!rawKey) throw new Error("DEPLOYER_PRIVATE_KEY missing in contracts/.env");
  const privateKey = rawKey.startsWith("0x") ? rawKey : `0x${rawKey}`;

  const provider = new JsonRpcProvider(rpcUrl);
  const net = await provider.getNetwork();
  if (Number(net.chainId) !== 97) {
    throw new Error(`Expected BSC Testnet (97), got ${net.chainId.toString()}`);
  }

  const deployer = new Wallet(privateKey, provider);
  console.log("=== Deploying Hardened VeilMarketV2 to BSC Testnet (97) ===");
  console.log("Deployer:", deployer.address, "| Balance:", formatEther(await provider.getBalance(deployer.address)), "tBNB");

  const cUsdcAddress = process.env.CUSDC_MOCK || CANONICAL_BSC_TESTNET.CUSDC_MOCK;
  const priceFeedAddress = process.env.CHAINLINK_BNB_USD || CANONICAL_BSC_TESTNET.CHAINLINK_BNB_USD;

  const artifactPath = path.resolve(
    __dirname,
    "../artifacts/contracts/VeilMarketV2.sol/VeilMarketV2.json"
  );
  const artifact = JSON.parse(fs.readFileSync(artifactPath, "utf8"));

  const factory = new ContractFactory(artifact.abi, artifact.bytecode, deployer);
  const veil = await factory.deploy(cUsdcAddress, [priceFeedAddress]);
  await veil.waitForDeployment();
  const veilAddress = await veil.getAddress();
  const deployTx = veil.deploymentTransaction();
  const receipt = deployTx ? await deployTx.wait() : null;
  const deployBlock = receipt ? receipt.blockNumber : 0;
  console.log("VeilMarketV2 deployed at:", veilAddress);
  console.log("Deploy tx:", deployTx?.hash, "| Block:", deployBlock);

  const veilContract = new Contract(veilAddress, artifact.abi, deployer);

  const block = await provider.getBlock("latest");
  const now = BigInt(block ? block.timestamp : Math.floor(Date.now() / 1000));
  const thirtyDays = 30n * 24n * 3600n;
  const fortyEightHours = 48n * 3600n;

  // Market #0: 4-outcome Chainlink Bracket (48h — settles during judging!)
  const tx0 = await veilContract.createMarket({
    question: "Where will BNB/USD close in 48 hours?",
    outcomes: ["Under $400", "$400 to $450", "$450 to $500", "$500 or above"],
    resolver: deployer.address,
    bettingDeadline: now + fortyEightHours,
    resolutionTime: now + fortyEightHours,
    tailBuffer: 300n,
    minBatchSize: 3,
    minBatchDuration: 60n,
    resolutionType: 1,
    priceFeed: priceFeedAddress,
    upperBounds: [400_00000000n, 450_00000000n, 500_00000000n],
  });
  await tx0.wait();
  console.log("Seeded #0 (4-outcome Chainlink bracket, 48h) tx:", tx0.hash);

  // Market #1: Binary Chainlink BNB/USD >= $450 (30d)
  const tx1 = await veilContract.createMarket({
    question: "Will BNB/USD trade at or above $450.00 at settlement?",
    outcomes: ["NO", "YES"],
    resolver: deployer.address,
    bettingDeadline: now + thirtyDays,
    resolutionTime: now + thirtyDays,
    tailBuffer: 600n,
    minBatchSize: 3,
    minBatchDuration: 60n,
    resolutionType: 1,
    priceFeed: priceFeedAddress,
    upperBounds: [450_00000000n],
  });
  await tx1.wait();
  console.log("Seeded #1 (Binary Chainlink BNB >= $450, 30d) tx:", tx1.hash);

  // Market #2: 4-outcome Manual Arbiter (30d)
  const tx2 = await veilContract.createMarket({
    question: "Which track leads BNB Privacy Hackathon submissions?",
    outcomes: ["Zama FHE", "Nym Mixnet", "AnomaPay", "Hinkal"],
    resolver: deployer.address,
    bettingDeadline: now + thirtyDays,
    resolutionTime: now + thirtyDays,
    tailBuffer: 600n,
    minBatchSize: 3,
    minBatchDuration: 60n,
    resolutionType: 0,
    priceFeed: ZeroAddress,
    upperBounds: [],
  });
  await tx2.wait();
  console.log("Seeded #2 (4-outcome Manual Arbiter, 30d) tx:", tx2.hash);

  // Market #3: 3-outcome Chainlink Bracket (48h quick judge demo)
  const tx3 = await veilContract.createMarket({
    question: "Judge Demo: BNB/USD 48h price bracket",
    outcomes: ["Under $420", "$420 to $460", "$460 or above"],
    resolver: deployer.address,
    bettingDeadline: now + fortyEightHours,
    resolutionTime: now + fortyEightHours,
    tailBuffer: 0n,
    minBatchSize: 3,
    minBatchDuration: 60n,
    resolutionType: 1,
    priceFeed: priceFeedAddress,
    upperBounds: [420_00000000n, 460_00000000n],
  });
  await tx3.wait();
  console.log("Seeded #3 (Judge Demo 3-outcome Chainlink, 48h) tx:", tx3.hash);

  // Authorize new VeilMarketV2 as operator on cUSDCMock for deployer
  try {
    const cusdc = new Contract(
      cUsdcAddress,
      ["function setOperator(address operator, uint48 until)"],
      deployer
    );
    const opTx = await cusdc.setOperator(veilAddress, (1n << 48n) - 1n);
    await opTx.wait();
    console.log("Approved setOperator(VeilMarketV2) tx:", opTx.hash);
  } catch (err) {
    console.warn("setOperator skipped:", (err as Error).message);
  }

  // Persist to web/src/config/deployments.json
  const outPath = path.resolve(__dirname, "../../web/src/config/deployments.json");
  const existing = fs.existsSync(outPath) ? JSON.parse(fs.readFileSync(outPath, "utf8")) : {};
  const prev97 = existing["97"] || {};
  existing["97"] = {
    ...prev97,
    network: "bscTestnet",
    chainId: 97,
    veilMarketV1: prev97.veilMarketV1 || "",
    veilMarketV2Prev: prev97.veilMarketV2 || prev97.veilMarket || "",
    veilMarket: veilAddress,
    veilMarketV2: veilAddress,
    deployV2TxHash: deployTx?.hash || null,
    deployV2Block: deployBlock,
    cUsdcMock: cUsdcAddress,
    usdcMock: CANONICAL_BSC_TESTNET.USDC_MOCK,
    wrappersRegistry: CANONICAL_BSC_TESTNET.WRAPPERS_REGISTRY,
    chainlinkBnbUsd: priceFeedAddress,
    deployedAt: new Date().toISOString(),
  };
  fs.writeFileSync(outPath, JSON.stringify(existing, null, 2) + "\n", "utf8");
  console.log("Updated deployment manifest:", outPath);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
