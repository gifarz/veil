import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  createPublicClient,
  createWalletClient,
  formatEther,
  formatUnits,
  http,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { bscTestnet as viemBscTestnet } from "viem/chains";
import { ZamaSDK } from "@zama-fhe/sdk";
import { createConfig } from "@zama-fhe/sdk/viem";
import { node, bscTestnet as zamaBscTestnet } from "@zama-fhe/sdk/node";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_ROOT = path.resolve(__dirname, "..");
const CONTRACTS_ENV = path.resolve(WEB_ROOT, "../contracts/.env");

function loadEnv(filePath) {
  const out = {};
  if (!fs.existsSync(filePath)) return out;
  for (const line of fs.readFileSync(filePath, "utf8").split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith("#")) continue;
    const eq = t.indexOf("=");
    if (eq === -1) continue;
    out[t.slice(0, eq).trim()] = t.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
  }
  return out;
}

function readJson(rel) {
  return JSON.parse(fs.readFileSync(path.resolve(WEB_ROOT, rel), "utf8"));
}

function makeMemoryStorage() {
  const map = new Map();
  return {
    async get(k) { return map.has(k) ? map.get(k) : null; },
    async set(k, v) { map.set(k, v); },
    async delete(k) { map.delete(k); },
  };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function withTimeout(label, promise, ms = 90_000) {
  let timer;
  return Promise.race([
    promise.finally(() => clearTimeout(timer)),
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms / 1000}s`)), ms);
    }),
  ]);
}

async function retryAsync(label, fn, attempts = 6, delayMs = 4000, timeoutMs = 90_000) {
  let lastErr;
  for (let i = 1; i <= attempts; i++) {
    try {
      return await withTimeout(label, fn(), timeoutMs);
    } catch (err) {
      lastErr = err;
      const msg = err?.shortMessage || err?.message || String(err);
      console.log(`  [retry ${i}/${attempts}] ${label}: ${msg.slice(0, 180)}`);
      if (i < attempts) await sleep(delayMs);
    }
  }
  throw lastErr;
}

async function main() {
  const args = new Set(process.argv.slice(2));
  const createDemo = args.has("--create-demo");
  const demoMinutes = 60;

  const env = loadEnv(CONTRACTS_ENV);
  const rpcUrl =
    process.env.BSC_TESTNET_RPC_URL ||
    env.BSC_TESTNET_RPC_URL ||
    "https://bsc-testnet-rpc.publicnode.com";
  const rawKey = process.env.DEPLOYER_PRIVATE_KEY || env.DEPLOYER_PRIVATE_KEY || "";
  if (!rawKey) throw new Error("DEPLOYER_PRIVATE_KEY missing in contracts/.env");
  const deployerKey = rawKey.startsWith("0x") ? rawKey : `0x${rawKey}`;

  const deployments = readJson("src/config/deployments.json")["97"];
  const VEIL_ADDR = process.env.VEIL_MARKET_ADDRESS || deployments.veilMarketV2 || deployments.veilMarket;
  const USDC_ADDR = deployments.usdcMock;
  const CUSDC_ADDR = deployments.cUsdcMock;
  const CHAINLINK_BNB_USD = deployments.chainlinkBnbUsd;

  const VEIL_ABI = readJson("src/abi/VeilMarketV2.json");
  const USDC_ABI = readJson("src/abi/USDCMock.json");
  const CUSDC_ABI = readJson("src/abi/ConfidentialUSDCMock.json");

  const publicClient = createPublicClient({
    chain: viemBscTestnet,
    transport: http(rpcUrl),
  });
  const account = privateKeyToAccount(deployerKey);
  const wallet = createWalletClient({
    account,
    chain: viemBscTestnet,
    transport: http(rpcUrl),
  });

  const sdk = new ZamaSDK(
    createConfig({
      chains: [zamaBscTestnet],
      publicClient,
      walletClient: wallet,
      relayers: { [zamaBscTestnet.id]: node({ timeout: 60_000 }) },
      storage: makeMemoryStorage(),
    })
  );

  console.log("=== Veil Market Seeder (Chain 97) ===");
  console.log("VeilMarketV2:", VEIL_ADDR);
  console.log("Wallet:", account.address, "| tBNB:", formatEther(await publicClient.getBalance({ address: account.address })));

  // Top up cUSDCMock so deployer can comfortably seed all markets
  const usdcBal = await publicClient.readContract({
    address: USDC_ADDR,
    abi: USDC_ABI,
    functionName: "balanceOf",
    args: [account.address],
  });
  if (usdcBal < 2_500_000000n) {
    const mh = await wallet.writeContract({ address: USDC_ADDR, abi: USDC_ABI, functionName: "mint", args: [account.address, 5_000_000000n] });
    await publicClient.waitForTransactionReceipt({ hash: mh });
    const ah = await wallet.writeContract({ address: USDC_ADDR, abi: USDC_ABI, functionName: "approve", args: [CUSDC_ADDR, 3_000_000000n] });
    await publicClient.waitForTransactionReceipt({ hash: ah });
    const wh = await wallet.writeContract({ address: CUSDC_ADDR, abi: CUSDC_ABI, functionName: "wrap", args: [account.address, 3_000_000000n] });
    await publicClient.waitForTransactionReceipt({ hash: wh });
    console.log("Minted & wrapped 3,000 cUSDC for seeding | tx:", wh);
  }

  const placeEncrypted = async (marketId, outcome, amount) => {
    const enc = await retryAsync(
      `encrypt(m${marketId}, o${outcome})`,
      () =>
        sdk.encrypt({
          values: [
            { type: "euint8", value: BigInt(outcome) },
            { type: "euint64", value: amount },
          ],
          contractAddress: VEIL_ADDR,
          userAddress: account.address,
        }),
      3,
      2000,
      90_000
    );
    const tx = await wallet.writeContract({
      address: VEIL_ADDR,
      abi: VEIL_ABI,
      functionName: "placeBet",
      args: [BigInt(marketId), enc.encryptedValues[0], enc.encryptedValues[1], enc.inputProof],
    });
    await publicClient.waitForTransactionReceipt({ hash: tx });
    console.log(`  m#${marketId} bet (${outcome}, ${formatUnits(amount, 6)} cUSDC) -> ${tx}`);
    return tx;
  };

  const revealBatch = async (marketId) => {
    const mv = await publicClient.readContract({
      address: VEIL_ADDR,
      abi: VEIL_ABI,
      functionName: "getMarket",
      args: [BigInt(marketId)],
    });
    const readyAt = BigInt(mv.batchOpenedAt) + BigInt(mv.minBatchDuration);
    while (true) {
      const blk = await publicClient.getBlock();
      const waitRem = Number(readyAt - blk.timestamp);
      if (waitRem <= 0) break;
      console.log(`  m#${marketId}: waiting ${waitRem}s for minBatchDuration gate...`);
      await sleep(Math.min(waitRem + 2, 15) * 1000);
    }

    const reqTx = await wallet.writeContract({
      address: VEIL_ADDR,
      abi: VEIL_ABI,
      functionName: "requestOddsSnapshot",
      args: [BigInt(marketId)],
    });
    await publicClient.waitForTransactionReceipt({ hash: reqTx });
    const pending = await publicClient.readContract({
      address: VEIL_ADDR,
      abi: VEIL_ABI,
      functionName: "getPendingHandles",
      args: [BigInt(marketId)],
    });
    const handles = pending[1];
    const dec = await retryAsync(
      `decryptPublicValues(m${marketId})`,
      () => sdk.decryption.decryptPublicValues(handles),
      8,
      5000,
      90_000
    );
    const clearPools = handles.map((h) => BigInt(dec.clearValues[h] ?? 0));
    const finTx = await wallet.writeContract({
      address: VEIL_ADDR,
      abi: VEIL_ABI,
      functionName: "finalizeOddsSnapshot",
      args: [BigInt(marketId), clearPools, dec.decryptionProof],
    });
    await publicClient.waitForTransactionReceipt({ hash: finTx });
    console.log(`  m#${marketId} snapshot FINALIZED: [${clearPools.map((v) => formatUnits(v, 0)).join(", ")}] -> ${finTx}`);
    return finTx;
  };

  const seedPlan = [
    // Market #0: 4-outcome Chainlink bracket -> 1 revealed batch (3 bets) + 2 pending in batch 2
    {
      marketId: 0,
      batch1: [
        { outcome: 1, amount: 40_000000n },
        { outcome: 2, amount: 25_000000n },
        { outcome: 0, amount: 15_000000n },
      ],
      batch2: [
        { outcome: 3, amount: 12_000000n },
        { outcome: 1, amount: 18_000000n },
      ],
    },
    // Market #1: Binary Chainlink -> 1 revealed batch (3 bets) + 1 pending
    {
      marketId: 1,
      batch1: [
        { outcome: 1, amount: 30_000000n },
        { outcome: 0, amount: 20_000000n },
        { outcome: 1, amount: 15_000000n },
      ],
      batch2: [
        { outcome: 0, amount: 10_000000n },
      ],
    },
    // Market #2: 4-outcome Arbiter -> 1 revealed batch (3 bets) + 2 pending
    {
      marketId: 2,
      batch1: [
        { outcome: 0, amount: 50_000000n },
        { outcome: 1, amount: 25_000000n },
        { outcome: 2, amount: 15_000000n },
      ],
      batch2: [
        { outcome: 3, amount: 10_000000n },
        { outcome: 0, amount: 20_000000n },
      ],
    },
    // Market #3: 3-outcome Chainlink Bracket (48h quick judge demo)
    {
      marketId: 3,
      batch1: [
        { outcome: 1, amount: 30_000000n },
        { outcome: 2, amount: 15_000000n },
        { outcome: 0, amount: 10_000000n },
      ],
      batch2: [
        { outcome: 1, amount: 12_000000n },
      ],
    },
  ];

  const report = {};
  for (const plan of seedPlan) {
    const mv = await publicClient.readContract({
      address: VEIL_ADDR,
      abi: VEIL_ABI,
      functionName: "getMarket",
      args: [BigInt(plan.marketId)],
    });
    if (mv.totalBetCount > 0) {
      console.log(`\nMarket #${plan.marketId} already has ${mv.totalBetCount} bets; skipping seed.`);
      continue;
    }
    console.log(`\nSeeding Market #${plan.marketId}: "${mv.question}"`);
    const txs = [];
    for (const b of plan.batch1) txs.push(await placeEncrypted(plan.marketId, b.outcome, b.amount));
    const snapTx = await revealBatch(plan.marketId);
    for (const b of plan.batch2) txs.push(await placeEncrypted(plan.marketId, b.outcome, b.amount));
    report[plan.marketId] = { betTxs: txs, snapshotTx: snapTx };
  }

  if (createDemo) {
    const blk = await publicClient.getBlock();
    const deadline = blk.timestamp + BigInt(demoMinutes * 60);
    const nextId = await publicClient.readContract({
      address: VEIL_ADDR,
      abi: VEIL_ABI,
      functionName: "marketCount",
    });
    const tx = await wallet.writeContract({
      address: VEIL_ADDR,
      abi: VEIL_ABI,
      functionName: "createMarket",
      args: [
        {
          question: "Live Demo: Where will BNB/USD close in 60 minutes?",
          outcomes: ["Under $420", "$420 to $460", "$460 or above"],
          resolver: account.address,
          bettingDeadline: deadline,
          resolutionTime: deadline,
          tailBuffer: 0n,
          minBatchSize: 3,
          minBatchDuration: 60n,
          resolutionType: 1, // ChainlinkBrackets
          priceFeed: CHAINLINK_BNB_USD,
          upperBounds: [420_00000000n, 460_00000000n],
        },
      ],
    });
    await publicClient.waitForTransactionReceipt({ hash: tx });
    console.log(`\nCreated fresh demo market #${nextId} (${demoMinutes}m) | tx: ${tx}`);
    report.demoMarket = { id: nextId.toString(), tx };
  }

  console.log("\n=== SEED COMPLETE ===");
  console.log(JSON.stringify(report, null, 2));
  process.exit(0);
}

main().catch((err) => {
  console.error("SEED FAILED:", err?.shortMessage || err?.message || err);
  process.exit(1);
});
