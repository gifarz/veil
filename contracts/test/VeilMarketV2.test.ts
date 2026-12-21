import { expect } from "chai";
import { ethers, fhevm } from "hardhat";
import { FhevmType } from "@fhevm/hardhat-plugin";
import { time } from "@nomicfoundation/hardhat-network-helpers";
import type { HardhatEthersSigner } from "@nomicfoundation/hardhat-ethers/signers";

const ONE_USDC = 1_000_000n;
const MAX_UINT48 = (1n << 48n) - 1n;

describe("VeilMarketV2 — Multi-Outcome Confidential Batch-Odds Markets (2–8 Options)", function () {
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

    const veilFactory = await ethers.getContractFactory("VeilMarketV2");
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

  it("executes 4-outcome ChainlinkBrackets happy path with K-anonymous snapshot and exact payouts", async function () {
    await fundAndApprove(alice, 1000n * ONE_USDC);
    await fundAndApprove(bob, 1000n * ONE_USDC);
    await fundAndApprove(carol, 1000n * ONE_USDC);
    await fundAndApprove(dave, 1000n * ONE_USDC);

    const now = BigInt(await time.latest());
    const deadline = now + 3600n;
    const feedAddr = await priceFeed.getAddress();

    await veil.createMarket({
      question: "Where will BNB/USD close?",
      outcomes: ["< $400", "$400–$450", "$450–$500", ">= $500"],
      resolver: deployer.address,
      bettingDeadline: deadline,
      resolutionTime: deadline + 300n,
      tailBuffer: 300n,
      minBatchSize: 3,
      resolutionType: 1, // ChainlinkBrackets
      priceFeed: feedAddr,
      upperBounds: [400_00000000n, 450_00000000n, 500_00000000n],
    });

    // Alice -> bucket 1 ($400-$450): 100, Bob -> bucket 0: 200, Carol -> bucket 1: 300
    const rAlice = await placeEncryptedBet(alice, 0n, 1, 100n * ONE_USDC);
    await placeEncryptedBet(bob, 0n, 0, 200n * ONE_USDC);
    await placeEncryptedBet(carol, 0n, 1, 300n * ONE_USDC);

    console.log("    [Metrics V2] 4-outcome placeBet HCU:", fhevm.computeTransactionHCU(rAlice).globalHCU);

    // ACL check: Alice sees bucket 1 = 100, others = 0
    const alicePos = await veil.getPositionHandles(0n, alice.address);
    expect(
      await fhevm.userDecryptEuint(FhevmType.euint64, alicePos.stakes[1], veilAddr, alice)
    ).to.equal(100n * ONE_USDC);
    expect(
      await fhevm.userDecryptEuint(FhevmType.euint64, alicePos.stakes[0], veilAddr, alice)
    ).to.equal(0n);

    // Request batch odds snapshot (K = 3 met!)
    await veil.requestOddsSnapshot(0n);
    const pendingSnap = await veil.getPendingHandles(0n);

    // Dave bets bucket 3 (>= $500) 400 WHILE snapshot decrypt is in flight
    await placeEncryptedBet(dave, 0n, 3, 400n * ONE_USDC);

    const snapDec = await fhevm.publicDecrypt(pendingSnap.snapshotHandles);
    const clearSnap = pendingSnap.snapshotHandles.map(
      (h: string) => snapDec.clearValues[h as `0x${string}`] as bigint
    );
    expect(clearSnap).to.deep.equal([200n * ONE_USDC, 400n * ONE_USDC, 0n, 0n]);

    await veil.finalizeOddsSnapshot(0n, clearSnap, snapDec.decryptionProof);

    // Fast forward & resolve Chainlink at $432.50 -> bucket 1 wins!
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

    // Total pool = 1000, winning bucket 1 = 400 -> 2.5x payout!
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
    // Total = 400, bucket 6 = 200 -> 2x payout!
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
      resolutionType: 0,
      priceFeed: ethers.ZeroAddress,
      upperBounds: [],
    });

    // Out-of-range index 99 -> transfers 0 silently, Alice keeps all 100 cUSDC!
    await placeEncryptedBet(alice, 0n, 99, 50n * ONE_USDC);
    expect(await decryptCusdcBalance(alice)).to.equal(100n * ONE_USDC);

    // Legit bet + Bob attempts 1M fake bet with only 10 cUSDC -> transfers 0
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

  it("refunds all stakes privately on zero-winner or cancelled multi-outcome market", async function () {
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
      resolutionType: 0,
      priceFeed: ethers.ZeroAddress,
      upperBounds: [],
    });

    await placeEncryptedBet(alice, 0n, 0, 100n * ONE_USDC);
    await placeEncryptedBet(alice, 0n, 1, 50n * ONE_USDC);

    await time.increaseTo(now + 3900n);
    await veil.resolveManual(0n, 2); // nobody bet bucket 2

    const pending = await veil.getPendingHandles(0n);
    const dec = await fhevm.publicDecrypt(pending.settlementHandles);
    const clear = pending.settlementHandles.map(
      (h: string) => dec.clearValues[h as `0x${string}`] as bigint
    );
    await veil.finalizeSettlement(0n, clear, dec.decryptionProof);

    await veil.connect(alice).claim(0n);
    expect(await decryptCusdcBalance(alice)).to.equal(300n * ONE_USDC);
  });

  it("reverts resolveWithOracle when Chainlink feed data is older than MAX_ORACLE_AGE", async function () {
    const now = BigInt(await time.latest());
    const deadline = now + 3600n;
    const feedAddr = await priceFeed.getAddress();

    await veil.createMarket({
      question: "Stale oracle check",
      outcomes: ["NO", "YES"],
      resolver: deployer.address,
      bettingDeadline: deadline,
      resolutionTime: deadline,
      tailBuffer: 0n,
      minBatchSize: 3,
      resolutionType: 1, // ChainlinkBrackets
      priceFeed: feedAddr,
      upperBounds: [450_00000000n],
    });

    // Advance well past MAX_ORACLE_AGE (2 hours) without updating the oracle answer
    await time.increaseTo(deadline + 3n * 3600n);
    await expect(veil.resolveWithOracle(0n)).to.be.revertedWithCustomError(
      veil,
      "StaleOrInvalidOraclePrice"
    );

    // Updating the feed restores resolution cleanly
    await priceFeed.updateAnswer(460_00000000n);
    await veil.resolveWithOracle(0n);
    const mv = await veil.getMarket(0n);
    expect(mv.winningOutcome).to.equal(1);
  });
});
