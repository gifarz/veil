import { expect } from "chai";
import { ethers, fhevm } from "hardhat";
import { FhevmType } from "@fhevm/hardhat-plugin";
import { time } from "@nomicfoundation/hardhat-network-helpers";
import type { HardhatEthersSigner } from "@nomicfoundation/hardhat-ethers/signers";

const ONE_USDC = 1_000_000n; // 6 decimals
const MAX_UINT48 = (1n << 48n) - 1n;

describe("VeilMarket — Confidential K-Anonymous Batch-Odds Prediction Market", function () {
  let deployer: HardhatEthersSigner;
  let alice: HardhatEthersSigner;
  let bob: HardhatEthersSigner;
  let carol: HardhatEthersSigner;
  let dave: HardhatEthersSigner;
  let attacker: HardhatEthersSigner;

  let usdc: any;
  let cusdc: any;
  let veil: any;
  let priceFeed: any;

  let cusdcAddr: string;
  let veilAddr: string;

  async function deployFixture() {
    [deployer, alice, bob, carol, dave, attacker] = await ethers.getSigners();

    const usdcFactory = await ethers.getContractFactory("USDCMock");
    usdc = await usdcFactory.deploy();
    await usdc.waitForDeployment();
    const usdcAddr = await usdc.getAddress();

    const cusdcFactory = await ethers.getContractFactory("ConfidentialUSDCMock");
    cusdc = await cusdcFactory.deploy(usdcAddr);
    await cusdc.waitForDeployment();
    cusdcAddr = await cusdc.getAddress();

    const feedFactory = await ethers.getContractFactory("MockV3Aggregator");
    priceFeed = await feedFactory.deploy(8, "BNB / USD", 440_00000000n);
    await priceFeed.waitForDeployment();

    const veilFactory = await ethers.getContractFactory("VeilMarket");
    veil = await veilFactory.deploy(cusdcAddr);
    await veil.waitForDeployment();
    veilAddr = await veil.getAddress();
  }

  async function fundAndApprove(user: HardhatEthersSigner, amount: bigint) {
    await usdc.mint(user.address, amount);
    await usdc.connect(user).approve(cusdcAddr, amount);
    await cusdc.connect(user).wrap(user.address, amount);
    await cusdc.connect(user).setOperator(veilAddr, MAX_UINT48);
  }

  async function placeEncryptedBet(
    user: HardhatEthersSigner,
    marketId: bigint,
    isYes: boolean,
    amount: bigint
  ) {
    const enc = await fhevm
      .createEncryptedInput(veilAddr, user.address)
      .addBool(isYes)
      .add64(amount)
      .encrypt();

    const tx = await veil
      .connect(user)
      .placeBet(marketId, enc.handles[0], enc.handles[1], enc.inputProof);
    return tx.wait();
  }

  async function decryptCusdcBalance(user: HardhatEthersSigner): Promise<bigint> {
    const handle = await cusdc.confidentialBalanceOf(user.address);
    if (handle === ethers.ZeroHash) return 0n;
    return fhevm.userDecryptEuint(FhevmType.euint64, handle, cusdcAddr, user);
  }

  beforeEach(async function () {
    await deployFixture();
  });

  it("executes full happy path with K-anonymous batch odds snapshot, ACL isolation, and confidential claims", async function () {
    // Fund users: Alice 1000, Bob 1000, Carol 1000, Dave 1000 USDC
    await fundAndApprove(alice, 1000n * ONE_USDC);
    await fundAndApprove(bob, 1000n * ONE_USDC);
    await fundAndApprove(carol, 1000n * ONE_USDC);
    await fundAndApprove(dave, 1000n * ONE_USDC);

    const now = BigInt(await time.latest());
    const deadline = now + 3600n;
    const resolutionTime = deadline + 600n;

    await veil.createMarket({
      question: "Will Zama FHE launch on BSC Mainnet in Q1?",
      resolver: deployer.address,
      bettingDeadline: deadline,
      resolutionTime,
      tailBuffer: 300n,
      minBatchSize: 3,
      resolutionType: 0, // ManualArbiter
      priceFeed: ethers.ZeroAddress,
      targetPrice: 0n,
    });

    // Place 3 encrypted bets (minBatchSize = 3):
    // Alice: YES 100, Bob: NO 200, Carol: YES 300 -> pool at snapshot: YES 400, NO 200
    const receiptAlice = await placeEncryptedBet(alice, 0n, true, 100n * ONE_USDC);
    await placeEncryptedBet(bob, 0n, false, 200n * ONE_USDC);
    await placeEncryptedBet(carol, 0n, true, 300n * ONE_USDC);

    // Log HCU cost for office-hours / README engineering metrics
    const hcu = fhevm.computeTransactionHCU(receiptAlice);
    console.log("    [Metrics] placeBet HCU:", hcu.globalHCU, "| depth:", hcu.maxDepthHCU);

    // Verify ACL isolation: Alice decrypts her own stake; Bob cannot decrypt Alice's handle
    const alicePos = await veil.getPositionHandles(0n, alice.address);
    expect(alicePos.hasPosition).to.equal(true);
    expect(
      await fhevm.userDecryptEuint(FhevmType.euint64, alicePos.yesStake, veilAddr, alice)
    ).to.equal(100n * ONE_USDC);
    expect(
      await fhevm.userDecryptEuint(FhevmType.euint64, alicePos.noStake, veilAddr, alice)
    ).to.equal(0n);

    let snoopFailed = false;
    try {
      await fhevm.userDecryptEuint(FhevmType.euint64, alicePos.yesStake, veilAddr, bob);
    } catch {
      snoopFailed = true;
    }
    expect(snoopFailed, "Bob must NOT be able to decrypt Alice's encrypted stake").to.equal(true);

    // Trigger K-anonymous batch odds snapshot (batch of 3 met!)
    await veil.requestOddsSnapshot(0n);
    const pendingSnap = await veil.getPendingHandles(0n);
    expect(pendingSnap.snapshotPending).to.equal(true);

    // Place Dave's bet WHILE snapshot decryption is in flight (NO 400)!
    // Live pools become YES 400, NO 600 — frozen snapshot MUST stay YES 400, NO 200!
    await placeEncryptedBet(dave, 0n, false, 400n * ONE_USDC);

    const snapDec = await fhevm.publicDecrypt([
      pendingSnap.snapshotYes,
      pendingSnap.snapshotNo,
    ]);
    const clearSnapYes = snapDec.clearValues[pendingSnap.snapshotYes as `0x${string}`] as bigint;
    const clearSnapNo = snapDec.clearValues[pendingSnap.snapshotNo as `0x${string}`] as bigint;
    expect(clearSnapYes).to.equal(400n * ONE_USDC);
    expect(clearSnapNo).to.equal(200n * ONE_USDC);

    await veil.finalizeOddsSnapshot(0n, clearSnapYes, clearSnapNo, snapDec.decryptionProof);
    const mvAfterSnap = await veil.getMarket(0n);
    expect(mvAfterSnap.snapshotPending).to.equal(false);
    expect(mvAfterSnap.publicSnapshotYes).to.equal(400n * ONE_USDC);
    expect(mvAfterSnap.publicSnapshotNo).to.equal(200n * ONE_USDC);
    expect(mvAfterSnap.totalBetCount).to.equal(4);
    expect(mvAfterSnap.betsSinceSnapshot).to.equal(1);

    // Fast-forward past resolutionTime and resolve YES
    await time.increaseTo(resolutionTime);
    await veil.resolveManual(0n, true);

    const pendingSettle = await veil.getPendingHandles(0n);
    expect(pendingSettle.settlementPending).to.equal(true);

    const settleDec = await fhevm.publicDecrypt([
      pendingSettle.settlementYes,
      pendingSettle.settlementNo,
    ]);
    const settledYes = settleDec.clearValues[pendingSettle.settlementYes as `0x${string}`] as bigint;
    const settledNo = settleDec.clearValues[pendingSettle.settlementNo as `0x${string}`] as bigint;
    expect(settledYes).to.equal(400n * ONE_USDC);
    expect(settledNo).to.equal(600n * ONE_USDC);

    await veil.finalizeSettlement(0n, settledYes, settledNo, settleDec.decryptionProof);

    // All 4 participants claim privately (Total pool = 1000, Winning YES pool = 400 -> 2.5x payout!)
    // Alice staked 100 YES -> payout 250 -> final balance 900 + 250 = 1150
    // Carol staked 300 YES -> payout 750 -> final balance 700 + 750 = 1450
    // Bob staked 200 NO -> payout 0 -> final balance 800
    // Dave staked 400 NO -> payout 0 -> final balance 600
    const receiptClaim = await (await veil.connect(alice).claim(0n)).wait();
    const claimHcu = fhevm.computeTransactionHCU(receiptClaim);
    console.log("    [Metrics] claim HCU:", claimHcu.globalHCU, "| depth:", claimHcu.maxDepthHCU);

    await veil.connect(bob).claim(0n);
    await veil.connect(carol).claim(0n);
    await veil.connect(dave).claim(0n);

    expect(await decryptCusdcBalance(alice)).to.equal(1150n * ONE_USDC);
    expect(await decryptCusdcBalance(carol)).to.equal(1450n * ONE_USDC);
    expect(await decryptCusdcBalance(bob)).to.equal(800n * ONE_USDC);
    expect(await decryptCusdcBalance(dave)).to.equal(600n * ONE_USDC);

    // Double claim rejected
    await expect(veil.connect(alice).claim(0n)).to.be.revertedWithCustomError(
      veil,
      "AlreadyClaimed"
    );
  });

  it("blocks the ERC-7984 silent zero-transfer exploit (0 cUSDC & underfunded attacker)", async function () {
    await fundAndApprove(alice, 100n * ONE_USDC);
    await fundAndApprove(bob, 100n * ONE_USDC);
    // Attacker holds ONLY 10 cUSDC, approves operator, tries to bet 1,000,000 cUSDC!
    await fundAndApprove(attacker, 10n * ONE_USDC);

    const now = BigInt(await time.latest());
    await veil.createMarket({
      question: "Exploit resistance check",
      resolver: deployer.address,
      bettingDeadline: now + 3600n,
      resolutionTime: now + 4200n,
      tailBuffer: 300n,
      minBatchSize: 3,
      resolutionType: 0,
      priceFeed: ethers.ZeroAddress,
      targetPrice: 0n,
    });

    await placeEncryptedBet(alice, 0n, true, 100n * ONE_USDC);
    await placeEncryptedBet(bob, 0n, false, 100n * ONE_USDC);
    // Attacker attempts fake 1M YES bet with only 10 cUSDC balance -> ERC-7984 transfers 0!
    await placeEncryptedBet(attacker, 0n, true, 1_000_000n * ONE_USDC);

    await time.increaseTo(now + 4200n);
    await veil.resolveManual(0n, true);

    const pending = await veil.getPendingHandles(0n);
    const dec = await fhevm.publicDecrypt([pending.settlementYes, pending.settlementNo]);
    const settledYes = dec.clearValues[pending.settlementYes as `0x${string}`] as bigint;
    const settledNo = dec.clearValues[pending.settlementNo as `0x${string}`] as bigint;

    // Pool totals MUST reflect actual transferred amounts (100 YES, 100 NO), NOT 1,000,100!
    expect(settledYes).to.equal(100n * ONE_USDC);
    expect(settledNo).to.equal(100n * ONE_USDC);

    await veil.finalizeSettlement(0n, settledYes, settledNo, dec.decryptionProof);

    await veil.connect(alice).claim(0n);
    await veil.connect(attacker).claim(0n);

    // Honest winner Alice gets ALL 200 cUSDC; attacker keeps only untouched 10 cUSDC!
    expect(await decryptCusdcBalance(alice)).to.equal(200n * ONE_USDC);
    expect(await decryptCusdcBalance(attacker)).to.equal(10n * ONE_USDC);
  });

  it("enforces K-anonymity batch threshold, tail buffer, and rejects tampered snapshot proofs", async function () {
    await fundAndApprove(alice, 500n * ONE_USDC);
    await fundAndApprove(bob, 500n * ONE_USDC);
    await fundAndApprove(carol, 500n * ONE_USDC);

    const now = BigInt(await time.latest());
    const deadline = now + 1000n;
    await veil.createMarket({
      question: "Batch guard test",
      resolver: deployer.address,
      bettingDeadline: deadline,
      resolutionTime: deadline + 600n,
      tailBuffer: 300n,
      minBatchSize: 3,
      resolutionType: 0,
      priceFeed: ethers.ZeroAddress,
      targetPrice: 0n,
    });

    // minBatchSize < 3 rejected on creation
    await expect(
      veil.createMarket({
        question: "Too small batch",
        resolver: deployer.address,
        bettingDeadline: deadline,
        resolutionTime: deadline + 600n,
        tailBuffer: 60n,
        minBatchSize: 2,
        resolutionType: 0,
        priceFeed: ethers.ZeroAddress,
        targetPrice: 0n,
      })
    ).to.be.revertedWithCustomError(veil, "InvalidBatchSize");

    await placeEncryptedBet(alice, 0n, true, 100n * ONE_USDC);
    await placeEncryptedBet(bob, 0n, false, 100n * ONE_USDC);

    // Only 2 bets -> must revert
    await expect(veil.requestOddsSnapshot(0n)).to.be.revertedWithCustomError(
      veil,
      "InsufficientBatchSize"
    );

    // 3rd bet meets K=3 threshold
    await placeEncryptedBet(carol, 0n, true, 100n * ONE_USDC);
    await veil.requestOddsSnapshot(0n);

    // Tampered cleartext rejected by KMS signature verification
    const pending = await veil.getPendingHandles(0n);
    const dec = await fhevm.publicDecrypt([pending.snapshotYes, pending.snapshotNo]);
    await expect(
      veil.finalizeOddsSnapshot(0n, 999n * ONE_USDC, 100n * ONE_USDC, dec.decryptionProof)
    ).to.be.reverted;

    // Valid proof succeeds
    await veil.finalizeOddsSnapshot(
      0n,
      dec.clearValues[pending.snapshotYes as `0x${string}`] as bigint,
      dec.clearValues[pending.snapshotNo as `0x${string}`] as bigint,
      dec.decryptionProof
    );

    // Tail buffer blocks late snapshot even if 3 more bets arrive
    await time.increaseTo(deadline - 100n);
    await placeEncryptedBet(alice, 0n, true, 50n * ONE_USDC);
    await placeEncryptedBet(bob, 0n, false, 50n * ONE_USDC);
    await placeEncryptedBet(carol, 0n, true, 50n * ONE_USDC);
    await expect(veil.requestOddsSnapshot(0n)).to.be.revertedWithCustomError(
      veil,
      "TailBufferActive"
    );
  });

  it("resolves Chainlink price-feed markets with large stakes (zero euint64 overflow via euint128)", async function () {
    // 50,000,000 USDC = 5e13 raw units. (5e13 * 1e14 = 5e27 >> uint64.max ~ 1.84e19!)
    const FIFTY_M = 50_000_000n * ONE_USDC;
    const TWENTY_M = 20_000_000n * ONE_USDC;
    const THIRTY_M = 30_000_000n * ONE_USDC;

    await fundAndApprove(alice, TWENTY_M);
    await fundAndApprove(carol, THIRTY_M);
    await fundAndApprove(bob, FIFTY_M);

    const now = BigInt(await time.latest());
    const deadline = now + 3600n;
    const resolutionTime = deadline + 300n;
    const feedAddr = await priceFeed.getAddress();

    await veil.createMarket({
      question: "BNB/USD >= $500.00?",
      resolver: deployer.address,
      bettingDeadline: deadline,
      resolutionTime,
      tailBuffer: 300n,
      minBatchSize: 3,
      resolutionType: 1, // ChainlinkAboveOrEqual
      priceFeed: feedAddr,
      targetPrice: 500_00000000n,
    });

    await placeEncryptedBet(alice, 0n, true, TWENTY_M); // 20M YES
    await placeEncryptedBet(carol, 0n, true, THIRTY_M); // 30M YES
    await placeEncryptedBet(bob, 0n, false, FIFTY_M); // 50M NO

    await time.increaseTo(resolutionTime);
    await priceFeed.updateAnswer(512_50000000n); // $512.50 >= $500.00 -> YES wins!
    await veil.resolveWithOracle(0n);

    const mv = await veil.getMarket(0n);
    expect(mv.outcome).to.equal(2); // Outcome.Yes
    expect(mv.resolvedPrice).to.equal(512_50000000n);

    const pending = await veil.getPendingHandles(0n);
    const dec = await fhevm.publicDecrypt([pending.settlementYes, pending.settlementNo]);
    await veil.finalizeSettlement(
      0n,
      dec.clearValues[pending.settlementYes as `0x${string}`] as bigint,
      dec.clearValues[pending.settlementNo as `0x${string}`] as bigint,
      dec.decryptionProof
    );

    await veil.connect(alice).claim(0n);
    await veil.connect(carol).claim(0n);
    await veil.connect(bob).claim(0n);

    // Total pool = 100M, YES pool = 50M -> 2x payout!
    expect(await decryptCusdcBalance(alice)).to.equal(40_000_000n * ONE_USDC);
    expect(await decryptCusdcBalance(carol)).to.equal(60_000_000n * ONE_USDC);
    expect(await decryptCusdcBalance(bob)).to.equal(0n);
  });

  it("privately refunds everyone when winningPool == 0 or market is cancelled", async function () {
    await fundAndApprove(alice, 500n * ONE_USDC);
    await fundAndApprove(bob, 500n * ONE_USDC);

    const now = BigInt(await time.latest());
    // Market 0: zero-winner refund (everyone bets NO, outcome resolves YES)
    await veil.createMarket({
      question: "Zero winner market",
      resolver: deployer.address,
      bettingDeadline: now + 3600n,
      resolutionTime: now + 4200n,
      tailBuffer: 300n,
      minBatchSize: 3,
      resolutionType: 0,
      priceFeed: ethers.ZeroAddress,
      targetPrice: 0n,
    });

    await placeEncryptedBet(alice, 0n, false, 120n * ONE_USDC);
    await placeEncryptedBet(bob, 0n, false, 80n * ONE_USDC);

    // Market 1: cancelled after emergency grace timeout by non-resolver
    await veil.createMarket({
      question: "Cancelled market",
      resolver: deployer.address,
      bettingDeadline: now + 3600n,
      resolutionTime: now + 4200n,
      tailBuffer: 300n,
      minBatchSize: 3,
      resolutionType: 0,
      priceFeed: ethers.ZeroAddress,
      targetPrice: 0n,
    });
    await placeEncryptedBet(alice, 1n, true, 150n * ONE_USDC);

    await time.increaseTo(now + 4200n);
    await veil.resolveManual(0n, true); // YES wins, but YES pool == 0!

    const pending = await veil.getPendingHandles(0n);
    const dec = await fhevm.publicDecrypt([pending.settlementYes, pending.settlementNo]);
    await veil.finalizeSettlement(
      0n,
      dec.clearValues[pending.settlementYes as `0x${string}`] as bigint,
      dec.clearValues[pending.settlementNo as `0x${string}`] as bigint,
      dec.decryptionProof
    );

    // Alice & Bob recover 100% of Market 0 stakes without division by zero
    await veil.connect(alice).claim(0n);
    await veil.connect(bob).claim(0n);
    expect(await decryptCusdcBalance(bob)).to.equal(500n * ONE_USDC);

    // Non-resolver cannot cancel before emergency timeout
    await expect(veil.connect(alice).cancelMarket(1n)).to.be.revertedWithCustomError(
      veil,
      "Unauthorized"
    );

    // Advance past EMERGENCY_CANCEL_GRACE (7 days) -> permissionless cancel
    await time.increase(7 * 24 * 3600 + 10);
    await veil.connect(alice).cancelMarket(1n);
    await veil.connect(alice).claim(1n);

    // Alice recovers 100% across both markets!
    expect(await decryptCusdcBalance(alice)).to.equal(500n * ONE_USDC);
  });
});
