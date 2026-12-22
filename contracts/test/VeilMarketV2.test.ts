import { expect } from "chai";
import { ethers, fhevm } from "hardhat";
import { FhevmType } from "@fhevm/hardhat-plugin";
import { time } from "@nomicfoundation/hardhat-network-helpers";
import type { HardhatEthersSigner } from "@nomicfoundation/hardhat-ethers/signers";

const ONE_USDC = 1_000_000n;
const MAX_UINT48 = (1n << 48n) - 1n;

describe("VeilMarketV2 — Hardened Multi-Outcome Confidential Batch-Odds Markets", function () {
  let deployer: HardhatEthersSigner;
  let alice: HardhatEthersSigner;
  let bob: HardhatEthersSigner;
  let carol: HardhatEthersSigner;
  let dave: HardhatEthersSigner;

  let usdc: any;
  let cusdc: any;
  let veil: any;
  let priceFeed: any;

  let cusdcAddr: string;
  let veilAddr: string;
  let feedAddr: string;

  async function deployFixture() {
    [deployer, alice, bob, carol, dave] = await ethers.getSigners();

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
    feedAddr = await priceFeed.getAddress();

    const veilFactory = await ethers.getContractFactory("VeilMarketV2");
    veil = await veilFactory.deploy(cusdcAddr, [feedAddr]);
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
    outcomeIndex: number,
    amount: bigint
  ) {
    const enc = await fhevm
      .createEncryptedInput(veilAddr, user.address)
      .add8(outcomeIndex)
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

  it("executes 4-outcome ChainlinkBrackets happy path with time-gated K-anonymous snapshot and exact payouts", async function () {
    await fundAndApprove(alice, 1000n * ONE_USDC);
    await fundAndApprove(bob, 1000n * ONE_USDC);
    await fundAndApprove(carol, 1000n * ONE_USDC);
    await fundAndApprove(dave, 1000n * ONE_USDC);

    const now = BigInt(await time.latest());
    const deadline = now + 3600n;

    await veil.createMarket({
      question: "Where will BNB/USD close?",
      outcomes: ["< $400", "$400–$450", "$450–$500", ">= $500"],
      resolver: deployer.address,
      bettingDeadline: deadline,
      resolutionTime: deadline + 300n,
      tailBuffer: 300n,
      minBatchSize: 3,
      minBatchDuration: 600n,
      resolutionType: 1,
      priceFeed: feedAddr,
      upperBounds: [400_00000000n, 450_00000000n, 500_00000000n],
    });

    const rAlice = await placeEncryptedBet(alice, 0n, 1, 100n * ONE_USDC);
    await placeEncryptedBet(bob, 0n, 0, 200n * ONE_USDC);
    await placeEncryptedBet(carol, 0n, 1, 300n * ONE_USDC);

    console.log("    [Metrics V2] 4-outcome placeBet HCU:", fhevm.computeTransactionHCU(rAlice).globalHCU);

    // ACL isolation: Alice sees her own bucket 1 = 100, bucket 0 = 0
    const alicePos = await veil.getPositionHandles(0n, alice.address);
    expect(
      await fhevm.userDecryptEuint(FhevmType.euint64, alicePos.stakes[1], veilAddr, alice)
    ).to.equal(100n * ONE_USDC);
    expect(
      await fhevm.userDecryptEuint(FhevmType.euint64, alicePos.stakes[0], veilAddr, alice)
    ).to.equal(0n);

    // ACL isolation: Bob MUST NOT be able to decrypt Alice's stake handle
    let unauthorizedFailed = false;
    try {
      await fhevm.userDecryptEuint(FhevmType.euint64, alicePos.stakes[1], veilAddr, bob);
    } catch {
      unauthorizedFailed = true;
    }
    expect(unauthorizedFailed).to.equal(true);

    // Even with K=3 met, snapshot MUST revert until minBatchDuration (600s) elapses
    await expect(veil.requestOddsSnapshot(0n)).to.be.revertedWithCustomError(
      veil,
      "BatchDurationNotElapsed"
    );

    await time.increase(600);
    await veil.requestOddsSnapshot(0n);
    const pendingSnap = await veil.getPendingHandles(0n);

    // Dave bets bucket 3 while snapshot decryption is in flight
    await placeEncryptedBet(dave, 0n, 3, 400n * ONE_USDC);

    const snapDec = await fhevm.publicDecrypt(pendingSnap.snapshotHandles);
    const clearSnap = pendingSnap.snapshotHandles.map(
      (h: string) => snapDec.clearValues[h as `0x${string}`] as bigint
    );
    expect(clearSnap).to.deep.equal([200n * ONE_USDC, 400n * ONE_USDC, 0n, 0n]);

    await veil.finalizeOddsSnapshot(0n, clearSnap, snapDec.decryptionProof);

    // Replay of snapshot proof must revert
    await expect(
      veil.finalizeOddsSnapshot(0n, clearSnap, snapDec.decryptionProof)
    ).to.be.revertedWithCustomError(veil, "SnapshotNotPending");

    // Fast forward & resolve Chainlink at $432.50 -> bucket 1 wins
    await time.increaseTo(deadline + 300n);
    await priceFeed.updateAnswer(432_50000000n);
    await veil.resolveWithOracle(0n);

    const mv = await veil.getMarket(0n);
    expect(mv.winningOutcome).to.equal(1);

    const pendingSettle = await veil.getPendingHandles(0n);
    const settleDec = await fhevm.publicDecrypt(pendingSettle.settlementHandles);
    const clearSettle = pendingSettle.settlementHandles.map(
      (h: string) => settleDec.clearValues[h as `0x${string}`] as bigint
    );
    expect(clearSettle).to.deep.equal([200n * ONE_USDC, 400n * ONE_USDC, 0n, 400n * ONE_USDC]);

    await veil.finalizeSettlement(0n, clearSettle, settleDec.decryptionProof);

    // Replay of settlement proof must revert
    await expect(
      veil.finalizeSettlement(0n, clearSettle, settleDec.decryptionProof)
    ).to.be.revertedWithCustomError(veil, "InvalidStatus");

    const rClaim = await (await veil.connect(alice).claim(0n)).wait();
    console.log("    [Metrics V2] 4-outcome claim HCU:", fhevm.computeTransactionHCU(rClaim).globalHCU);

    await veil.connect(bob).claim(0n);
    await veil.connect(carol).claim(0n);
    await veil.connect(dave).claim(0n);

    expect(await decryptCusdcBalance(alice)).to.equal(1150n * ONE_USDC);
    expect(await decryptCusdcBalance(carol)).to.equal(1450n * ONE_USDC);
    expect(await decryptCusdcBalance(bob)).to.equal(800n * ONE_USDC);
    expect(await decryptCusdcBalance(dave)).to.equal(600n * ONE_USDC);
  });

  it("supports 8-outcome markets well within HCU limits", async function () {
    await fundAndApprove(alice, 500n * ONE_USDC);
    await fundAndApprove(bob, 500n * ONE_USDC);
    await fundAndApprove(carol, 500n * ONE_USDC);

    const now = BigInt(await time.latest());
    await veil.createMarket({
      question: "8-way championship bracket",
      outcomes: ["A", "B", "C", "D", "E", "F", "G", "H"],
      resolver: deployer.address,
      bettingDeadline: now + 3600n,
      resolutionTime: now + 3900n,
      tailBuffer: 0n,
      minBatchSize: 3,
      minBatchDuration: 0n,
      resolutionType: 0,
      priceFeed: ethers.ZeroAddress,
      upperBounds: [],
    });

    const r8 = await placeEncryptedBet(alice, 0n, 6, 100n * ONE_USDC);
    console.log("    [Metrics V2] 8-outcome placeBet HCU:", fhevm.computeTransactionHCU(r8).globalHCU);

    await placeEncryptedBet(bob, 0n, 2, 200n * ONE_USDC);
    await placeEncryptedBet(carol, 0n, 6, 100n * ONE_USDC);

    await time.increaseTo(now + 3900n);
    await veil.resolveManual(0n, 6);

    const pending = await veil.getPendingHandles(0n);
    const dec = await fhevm.publicDecrypt(pending.settlementHandles);
    const clear = pending.settlementHandles.map(
      (h: string) => dec.clearValues[h as `0x${string}`] as bigint
    );
    await veil.finalizeSettlement(0n, clear, dec.decryptionProof);

    await veil.connect(alice).claim(0n);
    await veil.connect(carol).claim(0n);
    expect(await decryptCusdcBalance(alice)).to.equal(600n * ONE_USDC);
    expect(await decryptCusdcBalance(carol)).to.equal(600n * ONE_USDC);
  });

  it("protects users from out-of-range encrypted outcomeIndex and silent zero transfers", async function () {
    await fundAndApprove(alice, 100n * ONE_USDC);
    await fundAndApprove(bob, 10n * ONE_USDC);

    const now = BigInt(await time.latest());
    await veil.createMarket({
      question: "Guard check",
      outcomes: ["Opt 0", "Opt 1", "Opt 2"],
      resolver: deployer.address,
      bettingDeadline: now + 3600n,
      resolutionTime: now + 3900n,
      tailBuffer: 0n,
      minBatchSize: 3,
      minBatchDuration: 0n,
      resolutionType: 0,
      priceFeed: ethers.ZeroAddress,
      upperBounds: [],
    });

    await placeEncryptedBet(alice, 0n, 99, 50n * ONE_USDC);
    expect(await decryptCusdcBalance(alice)).to.equal(100n * ONE_USDC);

    await placeEncryptedBet(alice, 0n, 0, 100n * ONE_USDC);
    await placeEncryptedBet(bob, 0n, 0, 1_000_000n * ONE_USDC);

    await time.increaseTo(now + 3900n);
    await veil.resolveManual(0n, 0);

    const pending = await veil.getPendingHandles(0n);
    const dec = await fhevm.publicDecrypt(pending.settlementHandles);
    const clear = pending.settlementHandles.map(
      (h: string) => dec.clearValues[h as `0x${string}`] as bigint
    );
    expect(clear).to.deep.equal([100n * ONE_USDC, 0n, 0n]);
  });

  it("refunds all stakes privately on zero-winner market", async function () {
    await fundAndApprove(alice, 300n * ONE_USDC);
    const now = BigInt(await time.latest());
    await veil.createMarket({
      question: "Zero winner multi",
      outcomes: ["Opt 0", "Opt 1", "Opt 2"],
      resolver: deployer.address,
      bettingDeadline: now + 3600n,
      resolutionTime: now + 3900n,
      tailBuffer: 0n,
      minBatchSize: 3,
      minBatchDuration: 0n,
      resolutionType: 0,
      priceFeed: ethers.ZeroAddress,
      upperBounds: [],
    });

    await placeEncryptedBet(alice, 0n, 0, 100n * ONE_USDC);
    await placeEncryptedBet(alice, 0n, 1, 50n * ONE_USDC);

    await time.increaseTo(now + 3900n);
    await veil.resolveManual(0n, 2);

    const pending = await veil.getPendingHandles(0n);
    const dec = await fhevm.publicDecrypt(pending.settlementHandles);
    const clear = pending.settlementHandles.map(
      (h: string) => dec.clearValues[h as `0x${string}`] as bigint
    );
    await veil.finalizeSettlement(0n, clear, dec.decryptionProof);

    await veil.connect(alice).claim(0n);
    expect(await decryptCusdcBalance(alice)).to.equal(300n * ONE_USDC);
  });

  it("allows permissionless emergency cancel from a stalled Resolving state and refunds stakes", async function () {
    await fundAndApprove(alice, 250n * ONE_USDC);
    const now = BigInt(await time.latest());
    const deadline = now + 1800n;
    const resolutionTime = now + 1800n;

    await veil.createMarket({
      question: "Stalled KMS escape hatch",
      outcomes: ["NO", "YES"],
      resolver: deployer.address,
      bettingDeadline: deadline,
      resolutionTime,
      tailBuffer: 0n,
      minBatchSize: 3,
      minBatchDuration: 0n,
      resolutionType: 0,
      priceFeed: ethers.ZeroAddress,
      upperBounds: [],
    });

    await placeEncryptedBet(alice, 0n, 1, 120n * ONE_USDC);
    await time.increaseTo(resolutionTime);
    await veil.resolveManual(0n, 1);

    // Before EMERGENCY_CANCEL_GRACE (7 days), neither bob nor resolver may cancel a Resolving market
    await expect(veil.connect(bob).cancelMarket(0n)).to.be.revertedWithCustomError(
      veil,
      "Unauthorized"
    );
    await expect(veil.connect(deployer).cancelMarket(0n)).to.be.revertedWithCustomError(
      veil,
      "Unauthorized"
    );

    // After 7 days, anyone can trigger emergency cancellation & Alice recovers 100% privately
    await time.increaseTo(resolutionTime + 7n * 24n * 3600n);
    await veil.connect(bob).cancelMarket(0n);
    await veil.connect(alice).claim(0n);

    expect(await decryptCusdcBalance(alice)).to.equal(250n * ONE_USDC);
  });

  it("clears pending snapshot cleanly when market resolves before snapshot finalization", async function () {
    await fundAndApprove(alice, 200n * ONE_USDC);
    await fundAndApprove(bob, 200n * ONE_USDC);
    await fundAndApprove(carol, 200n * ONE_USDC);
    const now = BigInt(await time.latest());
    const deadline = now + 1800n;

    await veil.createMarket({
      question: "Pending snapshot race",
      outcomes: ["A", "B"],
      resolver: deployer.address,
      bettingDeadline: deadline,
      resolutionTime: deadline,
      tailBuffer: 0n,
      minBatchSize: 3,
      minBatchDuration: 0n,
      resolutionType: 0,
      priceFeed: ethers.ZeroAddress,
      upperBounds: [],
    });

    await placeEncryptedBet(alice, 0n, 0, 50n * ONE_USDC);
    await placeEncryptedBet(bob, 0n, 1, 50n * ONE_USDC);
    await placeEncryptedBet(carol, 0n, 0, 50n * ONE_USDC);

    await veil.requestOddsSnapshot(0n);
    const pendingSnap = await veil.getPendingHandles(0n);
    expect(pendingSnap.snapshotPending).to.equal(true);
    const snapDec = await fhevm.publicDecrypt(pendingSnap.snapshotHandles);
    const clearSnap = pendingSnap.snapshotHandles.map(
      (h: string) => snapDec.clearValues[h as `0x${string}`] as bigint
    );

    // Market resolves before snapshot is finalized
    await time.increaseTo(deadline);
    await veil.resolveManual(0n, 0);

    const mv = await veil.getMarket(0n);
    expect(mv.snapshotPending).to.equal(false);

    // Stale snapshot finalization must revert cleanly
    await expect(
      veil.finalizeOddsSnapshot(0n, clearSnap, snapDec.decryptionProof)
    ).to.be.revertedWithCustomError(veil, "InvalidStatus");
  });

  it("reverts resolveWithOracle when Chainlink feed data is older than MAX_ORACLE_AGE", async function () {
    const now = BigInt(await time.latest());
    const deadline = now + 3600n;

    await veil.createMarket({
      question: "Stale oracle check",
      outcomes: ["NO", "YES"],
      resolver: deployer.address,
      bettingDeadline: deadline,
      resolutionTime: deadline,
      tailBuffer: 0n,
      minBatchSize: 3,
      minBatchDuration: 0n,
      resolutionType: 1,
      priceFeed: feedAddr,
      upperBounds: [450_00000000n],
    });

    await time.increaseTo(deadline + 3n * 3600n);
    await expect(veil.resolveWithOracle(0n)).to.be.revertedWithCustomError(
      veil,
      "StaleOrInvalidOraclePrice"
    );

    await priceFeed.updateAnswer(460_00000000n);
    await veil.resolveWithOracle(0n);
    const mv = await veil.getMarket(0n);
    expect(mv.winningOutcome).to.equal(1);
  });

  it("rejects unapproved Chainlink feeds and invalid market configurations", async function () {
    const fakeFeedFactory = await ethers.getContractFactory("MockV3Aggregator");
    const fakeFeed = await fakeFeedFactory.deploy(8, "FAKE / USD", 999_00000000n);
    await fakeFeed.waitForDeployment();
    const fakeFeedAddr = await fakeFeed.getAddress();

    const now = BigInt(await time.latest());
    const deadline = now + 3600n;

    // Non-admin cannot allowlist a feed
    await expect(
      veil.connect(alice).setPriceFeedAllowed(fakeFeedAddr, true)
    ).to.be.revertedWithCustomError(veil, "Unauthorized");

    // Spoofed oracle feed rejected
    await expect(
      veil.createMarket({
        question: "Spoofed oracle",
        outcomes: ["NO", "YES"],
        resolver: deployer.address,
        bettingDeadline: deadline,
        resolutionTime: deadline,
        tailBuffer: 0n,
        minBatchSize: 3,
        minBatchDuration: 0n,
        resolutionType: 1,
        priceFeed: fakeFeedAddr,
        upperBounds: [450_00000000n],
      })
    ).to.be.revertedWithCustomError(veil, "UnapprovedPriceFeed");

    // Non-ascending bounds rejected
    await expect(
      veil.createMarket({
        question: "Bad bounds",
        outcomes: ["A", "B", "C"],
        resolver: deployer.address,
        bettingDeadline: deadline,
        resolutionTime: deadline,
        tailBuffer: 0n,
        minBatchSize: 3,
        minBatchDuration: 0n,
        resolutionType: 1,
        priceFeed: feedAddr,
        upperBounds: [500_00000000n, 450_00000000n],
      })
    ).to.be.revertedWithCustomError(veil, "InvalidOracleConfig");

    // Batch size < 3 rejected
    await expect(
      veil.createMarket({
        question: "Too small batch",
        outcomes: ["A", "B"],
        resolver: deployer.address,
        bettingDeadline: deadline,
        resolutionTime: deadline,
        tailBuffer: 0n,
        minBatchSize: 2,
        minBatchDuration: 0n,
        resolutionType: 0,
        priceFeed: ethers.ZeroAddress,
        upperBounds: [],
      })
    ).to.be.revertedWithCustomError(veil, "InvalidBatchSize");

    // > 8 outcomes rejected
    await expect(
      veil.createMarket({
        question: "Too many options",
        outcomes: ["1", "2", "3", "4", "5", "6", "7", "8", "9"],
        resolver: deployer.address,
        bettingDeadline: deadline,
        resolutionTime: deadline,
        tailBuffer: 0n,
        minBatchSize: 3,
        minBatchDuration: 0n,
        resolutionType: 0,
        priceFeed: ethers.ZeroAddress,
        upperBounds: [],
      })
    ).to.be.revertedWithCustomError(veil, "InvalidOutcomeCount");
  });
});
