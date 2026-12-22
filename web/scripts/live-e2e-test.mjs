import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  createPublicClient,
  createWalletClient,
  encodeAbiParameters,
  formatEther,
  formatUnits,
  http,
  zeroAddress,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { bscTestnet as viemBscTestnet } from "viem/chains";
import { ZamaSDK, isEncryptedValueZero } from "@zama-fhe/sdk";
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
    async get(k) {
      return map.has(k) ? map.get(k) : null;
    },
    async set(k, v) {
      map.set(k, v);
    },
    async delete(k) {
      map.delete(k);
    },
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
      console.log(`  [retry ${i}/${attempts}] ${label}: ${msg.slice(0, 220)}`);
      if (i < attempts) await sleep(delayMs);
    }
  }
  throw lastErr;
}

async function main() {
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
  const CUSDC_ADDR = deployments.cUsdcMock;

  const VEIL_ABI = readJson("src/abi/VeilMarketV2.json");
  const CUSDC_ABI = readJson("src/abi/ConfidentialUSDCMock.json");

  const publicClient = createPublicClient({
    chain: viemBscTestnet,
    transport: http(rpcUrl),
  });
  const deployerAccount = privateKeyToAccount(deployerKey);
  const deployerWallet = createWalletClient({
    account: deployerAccount,
    chain: viemBscTestnet,
    transport: http(rpcUrl),
  });

  // Single shared ZamaSDK instance + shared storage (avoids re-fetching CRS/publicKey!)
  const sharedStorage = makeMemoryStorage();
  const sdk = new ZamaSDK(
    createConfig({
      chains: [zamaBscTestnet],
      publicClient,
      walletClient: deployerWallet,
      relayers: {
        [zamaBscTestnet.id]: node({ timeout: 60_000 }),
      },
      storage: sharedStorage,
    })
  );

  console.log("=== Veil Live Chain 97 KMS E2E Verification (Single Shared SDK) ===");
  console.log("VeilMarketV2:", VEIL_ADDR);
  console.log("Deployer:", deployerAccount.address);
  console.log("tBNB:", formatEther(await publicClient.getBalance({ address: deployerAccount.address })));

  const isOp = await publicClient.readContract({
    address: CUSDC_ADDR,
    abi: CUSDC_ABI,
    functionName: "isOperator",
    args: [deployerAccount.address, VEIL_ADDR],
  });
  console.log("Operator approved:", isOp);
  if (!isOp) {
    const oh = await deployerWallet.writeContract({
      address: CUSDC_ADDR,
      abi: CUSDC_ABI,
      functionName: "setOperator",
      args: [VEIL_ADDR, (1n << 48n) - 1n],
    });
    await publicClient.waitForTransactionReceipt({ hash: oh });
    console.log("Approved operator tx:", oh);
  }

  const txs = {};

  // 1. Create fresh short-duration 3-outcome E2E test market (deadline = now + 240s)
  const latestBlock = await publicClient.getBlock();
  const now = latestBlock.timestamp;
  const deadline = now + 240n;
  const marketId = await publicClient.readContract({
    address: VEIL_ADDR,
    abi: VEIL_ABI,
    functionName: "marketCount",
  });

  const createHash = await deployerWallet.writeContract({
    address: VEIL_ADDR,
    abi: VEIL_ABI,
    functionName: "createMarket",
    args: [
      {
        question: "Live E2E Verification: 3-Outcome KMS Proof Check",
        outcomes: ["Option A", "Option B", "Option C"],
        resolver: deployerAccount.address,
        bettingDeadline: deadline,
        resolutionTime: deadline,
        tailBuffer: 0n,
        minBatchSize: 3,
        minBatchDuration: 60n,
        resolutionType: 0,
        priceFeed: zeroAddress,
        upperBounds: [],
      },
    ],
  });
  await publicClient.waitForTransactionReceipt({ hash: createHash });
  txs.createMarket = createHash;
  console.log(`Created Market #${marketId} (deadline=${deadline}) | tx: ${createHash}`);

  // 2. Place 3 real encrypted bets (reusing single cached SDK)
  const bets = [
    { outcome: 0, amount: 10_000000n },
    { outcome: 1, amount: 15_000000n },
    { outcome: 0, amount: 5_000000n },
  ];
  txs.bets = [];
  for (let i = 0; i < bets.length; i++) {
    const b = bets[i];
    const t0 = Date.now();
    console.log(`Encrypting bet ${i + 1}/3 (outcome=${b.outcome}, stake=${formatUnits(b.amount, 6)} cUSDC)...`);
    const enc = await retryAsync(
      `encrypt(${i + 1})`,
      () =>
        sdk.encrypt({
          values: [
            { type: "euint8", value: BigInt(b.outcome) },
            { type: "euint64", value: b.amount },
          ],
          contractAddress: VEIL_ADDR,
          userAddress: deployerAccount.address,
        }),
      3,
      2000,
      90_000
    );
    console.log(`  encrypted in ${((Date.now() - t0) / 1000).toFixed(1)}s, sending placeBet...`);
    const betHash = await deployerWallet.writeContract({
      address: VEIL_ADDR,
      abi: VEIL_ABI,
      functionName: "placeBet",
      args: [marketId, enc.encryptedValues[0], enc.encryptedValues[1], enc.inputProof],
    });
    const receipt = await publicClient.waitForTransactionReceipt({ hash: betHash });
    txs.bets.push({ bet: i + 1, outcome: b.outcome, stake: formatUnits(b.amount, 6), tx: betHash, gasUsed: receipt.gasUsed.toString() });
    console.log(`  bet ${i + 1}/3 CONFIRMED | gas=${receipt.gasUsed} | tx: ${betHash}`);
  }

  // 3. Wait for minBatchDuration (60s) then request batch odds snapshot
  const mvBeforeSnap = await publicClient.readContract({
    address: VEIL_ADDR,
    abi: VEIL_ABI,
    functionName: "getMarket",
    args: [marketId],
  });
  const snapReadyAt = BigInt(mvBeforeSnap.batchOpenedAt) + BigInt(mvBeforeSnap.minBatchDuration);
  while (true) {
    const blk = await publicClient.getBlock();
    const waitRem = Number(snapReadyAt - blk.timestamp);
    if (waitRem <= 0) break;
    console.log(`Waiting ${waitRem}s for minBatchDuration gate...`);
    await sleep(Math.min(waitRem + 2, 15) * 1000);
  }

  const reqSnapHash = await deployerWallet.writeContract({
    address: VEIL_ADDR,
    abi: VEIL_ABI,
    functionName: "requestOddsSnapshot",
    args: [marketId],
  });
  await publicClient.waitForTransactionReceipt({ hash: reqSnapHash });
  txs.requestOddsSnapshot = reqSnapHash;
  console.log(`\nrequestOddsSnapshot CONFIRMED | tx: ${reqSnapHash}`);

  const pendingSnap = await publicClient.readContract({
    address: VEIL_ADDR,
    abi: VEIL_ABI,
    functionName: "getPendingHandles",
    args: [marketId],
  });
  const snapHandles = pendingSnap[1];
  console.log("Snapshot handles:", snapHandles);

  // 4. Real Zama KMS publicDecrypt + encoding verification
  console.log("Calling real Zama KMS decryptPublicValues...");
  const snapDec = await retryAsync(
    "decryptPublicValues(snapshot)",
    () => sdk.decryption.decryptPublicValues(snapHandles),
    8,
    5000,
    90_000
  );
  const snapClear = snapHandles.map((h) => BigInt(snapDec.clearValues[h] ?? 0));
  const expectedEncoded = encodeAbiParameters(
    snapClear.map(() => ({ type: "uint64" })),
    snapClear
  );
  const exactMatch =
    snapDec.abiEncodedClearValues.toLowerCase() === expectedEncoded.toLowerCase();
  console.log("KMS clearValues:", snapClear.map((v) => v.toString()));
  console.log("KMS abiEncodedClearValues:", snapDec.abiEncodedClearValues);
  console.log("Contract _encodeUint64Array:", expectedEncoded);
  console.log("ENCODING EXACT MATCH?:", exactMatch);

  // 5. Finalize odds snapshot on-chain (verifies live KMS signatures!)
  const finSnapHash = await deployerWallet.writeContract({
    address: VEIL_ADDR,
    abi: VEIL_ABI,
    functionName: "finalizeOddsSnapshot",
    args: [marketId, snapClear, snapDec.decryptionProof],
  });
  await publicClient.waitForTransactionReceipt({ hash: finSnapHash });
  txs.finalizeOddsSnapshot = finSnapHash;
  console.log(`finalizeOddsSnapshot CONFIRMED ON CHAIN 97! | tx: ${finSnapHash}`);

  // 6. Wait for resolutionTime
  while (true) {
    const blk = await publicClient.getBlock();
    const rem = Number(deadline - blk.timestamp);
    if (rem <= 0) break;
    console.log(`Waiting ${rem}s for resolutionTime...`);
    await sleep(Math.min(rem + 2, 15) * 1000);
  }

  // 7. Resolve Manual (winner = 0) & finalize settlement
  const resHash = await deployerWallet.writeContract({
    address: VEIL_ADDR,
    abi: VEIL_ABI,
    functionName: "resolveManual",
    args: [marketId, 0],
  });
  await publicClient.waitForTransactionReceipt({ hash: resHash });
  txs.resolveManual = resHash;
  console.log(`\nresolveManual(0) CONFIRMED | tx: ${resHash}`);

  const pendingSet = await publicClient.readContract({
    address: VEIL_ADDR,
    abi: VEIL_ABI,
    functionName: "getPendingHandles",
    args: [marketId],
  });
  const setHandles = pendingSet[3];
  const setDec = await retryAsync(
    "decryptPublicValues(settlement)",
    () => sdk.decryption.decryptPublicValues(setHandles),
    8,
    5000,
    90_000
  );
  const setClear = setHandles.map((h) => BigInt(setDec.clearValues[h] ?? 0));
  console.log("Settlement clearPools:", setClear.map((v) => v.toString()));

  const finSetHash = await deployerWallet.writeContract({
    address: VEIL_ADDR,
    abi: VEIL_ABI,
    functionName: "finalizeSettlement",
    args: [marketId, setClear, setDec.decryptionProof],
  });
  await publicClient.waitForTransactionReceipt({ hash: finSetHash });
  txs.finalizeSettlement = finSetHash;
  console.log(`finalizeSettlement CONFIRMED ON CHAIN 97! | tx: ${finSetHash}`);

  // 8. Claim & verify decrypted payout (expected: 30 cUSDC total pool!)
  const claimHash = await deployerWallet.writeContract({
    address: VEIL_ADDR,
    abi: VEIL_ABI,
    functionName: "claim",
    args: [marketId],
  });
  const claimRec = await publicClient.waitForTransactionReceipt({ hash: claimHash });
  txs.claim = claimHash;
  console.log(`claim CONFIRMED | gas=${claimRec.gasUsed} | tx: ${claimHash}`);

  const pos = await publicClient.readContract({
    address: VEIL_ADDR,
    abi: VEIL_ABI,
    functionName: "getPositionHandles",
    args: [marketId, deployerAccount.address],
  });
  const payoutHandle = pos[3];
  let payoutVal = 0n;
  if (!isEncryptedValueZero(payoutHandle)) {
    const dec = await retryAsync(
      "userDecrypt(payout)",
      () => sdk.decryption.decryptValues([{ encryptedValue: payoutHandle, contractAddress: VEIL_ADDR }]),
      5,
      3000,
      90_000
    );
    payoutVal = BigInt(dec[payoutHandle] ?? 0);
  }
  console.log(`Decrypted payout: ${formatUnits(payoutVal, 6)} cUSDC (expected 30.00 cUSDC)`);
  if (payoutVal !== 30_000000n) {
    throw new Error(`Expected payout 30_000000, got ${payoutVal}`);
  }

  console.log("\n=== LIVE CHAIN 97 KMS E2E PASSED 100% ===");
  console.log(JSON.stringify({ marketId: marketId.toString(), exactEncodingMatch: exactMatch, txs }, null, 2));
  process.exit(0);
}

main().catch((err) => {
  console.error("\nLIVE E2E FAILED:", err?.shortMessage || err?.message || err);
  process.exit(1);
});
