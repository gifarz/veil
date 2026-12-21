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
  if (!rawKey) {
    throw new Error("DEPLOYER_PRIVATE_KEY is missing in contracts/.env");
  }
  const privateKey = rawKey.startsWith("0x") ? rawKey : `0x${rawKey}`;

  const provider = new JsonRpcProvider(rpcUrl);
  const network = await provider.getNetwork();
  if (Number(network.chainId) !== 97) {
    throw new Error(`Expected BSC Testnet (chainId 97), got ${network.chainId.toString()}`);
  }

  const deployer = new Wallet(privateKey, provider);
  const balance = await provider.getBalance(deployer.address);
  console.log("=== Direct Deploy VeilMarket to BSC Testnet (Chain 97) ===");
  console.log("Deployer:", deployer.address);
  console.log("Balance:", formatEther(balance), "tBNB");

  const usdcAddress = process.env.USDC_MOCK || CANONICAL_BSC_TESTNET.USDC_MOCK;
  const cUsdcAddress = process.env.CUSDC_MOCK || CANONICAL_BSC_TESTNET.CUSDC_MOCK;
  const priceFeedAddress = process.env.CHAINLINK_BNB_USD || CANONICAL_BSC_TESTNET.CHAINLINK_BNB_USD;

  const artifactPath = path.resolve(
    __dirname,
    "../artifacts/contracts/VeilMarket.sol/VeilMarket.json"
  );
  const artifact = JSON.parse(fs.readFileSync(artifactPath, "utf8"));

  console.log("Deploying VeilMarket with bettingToken =", cUsdcAddress);
  const factory = new ContractFactory(artifact.abi, artifact.bytecode, deployer);
  const veil = await factory.deploy(cUsdcAddress);
  await veil.waitForDeployment();
  const veilAddress = await veil.getAddress();
  const deployTx = veil.deploymentTransaction();
  console.log("VeilMarket deployed at:", veilAddress);
  console.log("Deploy tx:", deployTx?.hash);

  const veilContract = new Contract(veilAddress, artifact.abi, deployer);

  // Seed 3 calibrated markets
  if (process.env.SEED_MARKETS !== "false") {
    const block = await provider.getBlock("latest");
    const now = BigInt(block ? block.timestamp : Math.floor(Date.now() / 1000));
    const thirtyThreeDays = 33n * 24n * 3600n;
    const twentyMinutes = 1200n;

    // Market #0: Evergreen Chainlink BNB/USD >= $450.00 (33d)
    const tx0 = await veilContract.createMarket({
      question: "Will BNB/USD trade at or above $450.00 at settlement (Chainlink Feed)?",
      resolver: deployer.address,
      bettingDeadline: now + thirtyThreeDays,
      resolutionTime: now + thirtyThreeDays,
      tailBuffer: 600n,
      minBatchSize: 3,
      resolutionType: 1,
      priceFeed: priceFeedAddress,
      targetPrice: 450_00000000n,
    });
    await tx0.wait();
    console.log("Seeded Market #0 (Chainlink BNB/USD >= $450.00, 33d) tx:", tx0.hash);

    // Market #1: Evergreen Manual Arbiter (33d)
    const tx1 = await veilContract.createMarket({
      question: "Will BNB Chain weekly DEX volume exceed $10B next epoch?",
      resolver: deployer.address,
      bettingDeadline: now + thirtyThreeDays,
      resolutionTime: now + thirtyThreeDays,
      tailBuffer: 600n,
      minBatchSize: 3,
      resolutionType: 0,
      priceFeed: ZeroAddress,
      targetPrice: 0n,
    });
    await tx1.wait();
    console.log("Seeded Market #1 (Manual Arbiter, 33d) tx:", tx1.hash);

    // Market #2: Quick Demo Chainlink BNB/USD >= $400.00 (20m, zero tail buffer)
    const tx2 = await veilContract.createMarket({
      question: "Quick Demo: Will BNB/USD hold at or above $400.00 at close (Chainlink Feed)?",
      resolver: deployer.address,
      bettingDeadline: now + twentyMinutes,
      resolutionTime: now + twentyMinutes,
      tailBuffer: 0n,
      minBatchSize: 3,
      resolutionType: 1,
      priceFeed: priceFeedAddress,
      targetPrice: 400_00000000n,
    });
    await tx2.wait();
    console.log("Seeded Market #2 (Quick Demo Chainlink BNB/USD >= $400.00, 20m) tx:", tx2.hash);
  }

  // Optional post-deploy starter setup so deployer can trade on the very first click
  if (process.env.SKIP_STARTER_SETUP !== "true") {
    try {
      const usdc = new Contract(
        usdcAddress,
        [
          "function mint(address to, uint256 amount)",
          "function approve(address spender, uint256 amount) returns (bool)",
        ],
        deployer
      );
      const cusdc = new Contract(
        cUsdcAddress,
        [
          "function wrap(address to, uint256 amount)",
          "function setOperator(address operator, uint48 until)",
        ],
        deployer
      );

      const mintTx = await usdc.mint(deployer.address, 1_000_000_000n);
      await mintTx.wait();
      console.log("Starter setup: minted 1,000 USDCMock tx:", mintTx.hash);

      const approveTx = await usdc.approve(cUsdcAddress, 500_000_000n);
      await approveTx.wait();

      const wrapTx = await cusdc.wrap(deployer.address, 500_000_000n);
      await wrapTx.wait();
      console.log("Starter setup: wrapped 500 USDCMock -> 500 cUSDCMock tx:", wrapTx.hash);

      const maxUint48 = (1n << 48n) - 1n;
      const opTx = await cusdc.setOperator(veilAddress, maxUint48);
      await opTx.wait();
      console.log("Starter setup: setOperator(VeilMarket) approved tx:", opTx.hash);
    } catch (err) {
      console.warn(
        "Starter setup skipped due to error (deployment itself succeeded):",
        (err as Error).message
      );
    }
  }

  // Save deployment JSON for the frontend
  const outPath = path.resolve(__dirname, "../../web/src/config/deployments.json");
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  let existing: Record<string, unknown> = {};
  if (fs.existsSync(outPath)) {
    existing = JSON.parse(fs.readFileSync(outPath, "utf8"));
  }
  existing["97"] = {
    network: "bscTestnet",
    chainId: 97,
    veilMarket: veilAddress,
    cUsdcMock: cUsdcAddress,
    usdcMock: usdcAddress,
    wrappersRegistry: CANONICAL_BSC_TESTNET.WRAPPERS_REGISTRY,
    chainlinkBnbUsd: priceFeedAddress,
    deployTxHash: deployTx?.hash || null,
    deployedAt: new Date().toISOString(),
  };
  fs.writeFileSync(outPath, JSON.stringify(existing, null, 2) + "\n", "utf8");
  console.log("Saved deployment info to:", outPath);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
