import { ethers, network } from "hardhat";
import * as fs from "fs";
import * as path from "path";

const CANONICAL_BSC_TESTNET = {
  WRAPPERS_REGISTRY: "0x84c5B9669b1BA109D31096c64AFEF1473Ac4Db43",
  CUSDC_MOCK: "0xbD875FBC6048461f703691793049Da082CeF9e78",
  USDC_MOCK: "0xf468c93b4f9c5fc72698d0674b7c5c61ced124dc",
  CHAINLINK_BNB_USD: "0x2514895c72f50D8bd4B4F9b1110F0D6bD2c97526",
};

async function main() {
  const [deployer] = await ethers.getSigners();
  const chainId = Number((await ethers.provider.getNetwork()).chainId);

  console.log("=== Deploying VeilMarket ===");
  console.log("Network:", network.name, `(chainId=${chainId})`);
  console.log("Deployer:", deployer.address);
  console.log(
    "Balance:",
    ethers.formatEther(await ethers.provider.getBalance(deployer.address)),
    "native"
  );

  let usdcAddress: string;
  let cUsdcAddress: string;
  let priceFeedAddress: string;

  if (chainId === 97) {
    usdcAddress = process.env.USDC_MOCK || CANONICAL_BSC_TESTNET.USDC_MOCK;
    cUsdcAddress = process.env.CUSDC_MOCK || CANONICAL_BSC_TESTNET.CUSDC_MOCK;
    priceFeedAddress =
      process.env.CHAINLINK_BNB_USD || CANONICAL_BSC_TESTNET.CHAINLINK_BNB_USD;
    console.log("Using canonical BSC Testnet contracts:");
    console.log("  USDCMock:", usdcAddress);
    console.log("  cUSDCMock:", cUsdcAddress);
    console.log("  Chainlink BNB/USD:", priceFeedAddress);
  } else {
    console.log("Local network detected — deploying mock USDCMock, cUSDCMock, and Chainlink BNB/USD...");
    const usdcFactory = await ethers.getContractFactory("USDCMock");
    const usdc = await usdcFactory.deploy();
    await usdc.waitForDeployment();
    usdcAddress = await usdc.getAddress();

    const cusdcFactory = await ethers.getContractFactory("ConfidentialUSDCMock");
    const cusdc = await cusdcFactory.deploy(usdcAddress);
    await cusdc.waitForDeployment();
    cUsdcAddress = await cusdc.getAddress();

    const feedFactory = await ethers.getContractFactory("MockV3Aggregator");
    const feed = await feedFactory.deploy(8, "BNB / USD", 440_00000000n);
    await feed.waitForDeployment();
    priceFeedAddress = await feed.getAddress();

    console.log("  USDCMock:", usdcAddress);
    console.log("  cUSDCMock:", cUsdcAddress);
    console.log("  MockV3Aggregator (BNB/USD):", priceFeedAddress);
  }

  const veilFactory = await ethers.getContractFactory("VeilMarket");
  const veil = await veilFactory.deploy(cUsdcAddress);
  await veil.waitForDeployment();
  const veilAddress = await veil.getAddress();
  console.log("VeilMarket deployed at:", veilAddress);

  // Seed initial markets if requested (default: true on testnet/local)
  const seedMarkets = process.env.SEED_MARKETS !== "false";
  if (seedMarkets) {
    const latestBlock = await ethers.provider.getBlock("latest");
    const now = BigInt(latestBlock ? latestBlock.timestamp : Math.floor(Date.now() / 1000));
    const thirtyThreeDays = 33n * 24n * 3600n;
    const twentyMinutes = 1200n;

    // Market 0: Evergreen Chainlink BNB/USD >= $450.00 (33 days)
    const tx0 = await veil.createMarket({
      question: "Will BNB/USD trade at or above $450.00 at settlement (Chainlink Feed)?",
      resolver: deployer.address,
      bettingDeadline: now + thirtyThreeDays,
      resolutionTime: now + thirtyThreeDays,
      tailBuffer: 600n,
      minBatchSize: 3,
      resolutionType: 1, // ChainlinkAboveOrEqual
      priceFeed: priceFeedAddress,
      targetPrice: 450_00000000n,
    });
    await tx0.wait();
    console.log("Seeded Market #0 (Chainlink BNB/USD >= $450.00, 33d)");

    // Market 1: Evergreen Manual Arbiter ecosystem market (33 days)
    const tx1 = await veil.createMarket({
      question: "Will BNB Chain weekly DEX volume exceed $10B next epoch?",
      resolver: deployer.address,
      bettingDeadline: now + thirtyThreeDays,
      resolutionTime: now + thirtyThreeDays,
      tailBuffer: 600n,
      minBatchSize: 3,
      resolutionType: 0, // ManualArbiter
      priceFeed: ethers.ZeroAddress,
      targetPrice: 0n,
    });
    await tx1.wait();
    console.log("Seeded Market #1 (Manual Arbiter, 33d)");

    // Market 2: Quick-Settlement Demo Market (20 minutes, zero tail buffer)
    const tx2 = await veil.createMarket({
      question: "Quick Demo: Will BNB/USD hold at or above $400.00 at close (Chainlink Feed)?",
      resolver: deployer.address,
      bettingDeadline: now + twentyMinutes,
      resolutionTime: now + twentyMinutes,
      tailBuffer: 0n,
      minBatchSize: 3,
      resolutionType: 1, // ChainlinkAboveOrEqual
      priceFeed: priceFeedAddress,
      targetPrice: 400_00000000n,
    });
    await tx2.wait();
    console.log("Seeded Market #2 (Quick Demo Chainlink BNB/USD >= $400.00, 20m)");
  }

  // Optional starter setup so the deployer wallet can trade on the very first click
  if (process.env.SKIP_STARTER_SETUP !== "true") {
    try {
      const usdc = new ethers.Contract(
        usdcAddress,
        [
          "function mint(address to, uint256 amount)",
          "function approve(address spender, uint256 amount) returns (bool)",
        ],
        deployer
      );
      const cusdc = new ethers.Contract(
        cUsdcAddress,
        [
          "function wrap(address to, uint256 amount)",
          "function setOperator(address operator, uint48 until)",
        ],
        deployer
      );

      const mintTx = await usdc.mint(deployer.address, 1_000_000_000n);
      await mintTx.wait();
      console.log("Starter setup: minted 1,000 USDCMock to deployer");

      const approveTx = await usdc.approve(cUsdcAddress, 500_000_000n);
      await approveTx.wait();

      const wrapTx = await cusdc.wrap(deployer.address, 500_000_000n);
      await wrapTx.wait();
      console.log("Starter setup: wrapped 500 USDCMock -> 500 cUSDCMock");

      const maxUint48 = (1n << 48n) - 1n;
      const opTx = await cusdc.setOperator(veilAddress, maxUint48);
      await opTx.wait();
      console.log("Starter setup: setOperator(VeilMarket) approved");
    } catch (err) {
      console.warn(
        "Starter setup skipped due to error (deployment itself succeeded):",
        (err as Error).message
      );
    }
  }

  // Persist deployment metadata for the web frontend
  const outPath = path.resolve(__dirname, "../../web/src/config/deployments.json");
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  let existing: Record<string, unknown> = {};
  if (fs.existsSync(outPath)) {
    existing = JSON.parse(fs.readFileSync(outPath, "utf8"));
  }
  existing[String(chainId)] = {
    network: network.name,
    chainId,
    veilMarket: veilAddress,
    cUsdcMock: cUsdcAddress,
    usdcMock: usdcAddress,
    wrappersRegistry: chainId === 97 ? CANONICAL_BSC_TESTNET.WRAPPERS_REGISTRY : null,
    chainlinkBnbUsd: priceFeedAddress,
    deployedAt: new Date().toISOString(),
  };
  fs.writeFileSync(outPath, JSON.stringify(existing, null, 2) + "\n", "utf8");
  console.log("Saved deployment info to:", outPath);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
