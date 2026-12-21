// SPDX-License-Identifier: BSD-3-Clause-Clear
pragma solidity ^0.8.27;

import {FHE, ebool, euint64, euint128, externalEbool, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {IERC7984} from "@openzeppelin/confidential-contracts/interfaces/IERC7984.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {VeilZamaConfig} from "./config/VeilZamaConfig.sol";
import {IChainlinkAggregatorV3} from "./interfaces/IChainlinkAggregatorV3.sol";

/// @title VeilMarket
/// @notice Confidential K-anonymous batch-odds prediction market powered by Zama FHEVM & ERC-7984.
/// @dev Key privacy & security invariants:
///      1. Zero-leak dual encryption: single `placeBet(marketId, encIsYes, encAmount, inputProof)` entrypoint
///         unconditionally updates all four ciphertexts (`yesPool`, `noPool`, `yesStake`, `noStake`) using
///         `FHE.select` so calldata, selectors, and SSTORE gas patterns never leak bet side.
///      2. Silent zero-transfer defense: credits strictly the actual `euint64` returned by
///         `IERC7984.confidentialTransferFrom`, never the caller's raw input ciphertext.
///      3. K-anonymous batch-decrypted odds snapshots: live pool handles remain encrypted; aggregate odds
///         can only be made publicly decryptable once `betsSinceSnapshot >= minBatchSize` (`>= 3`) and outside
///         the pre-deadline `tailBuffer`. Snapshot handles are frozen so betting continues uninterrupted.
///      4. Overflow-safe & zero-winner-safe claims: proportional payouts use `euint128`-widened arithmetic
///         (`(stake * totalPool) / winningPool`) verified against KMS-signed aggregate totals. When
///         `winningPool == 0` or the market is cancelled, bettors privately recover `yesStake + noStake`.
contract VeilMarket is VeilZamaConfig, ReentrancyGuard {
    uint32 public constant MIN_ALLOWED_BATCH_SIZE = 3;
    uint64 public constant EMERGENCY_CANCEL_GRACE = 7 days;

    enum MarketStatus {
        Open,
        Resolving,
        Settled,
        Cancelled
    }

    enum ResolutionType {
        ManualArbiter,
        ChainlinkAboveOrEqual
    }

    enum Outcome {
        Unresolved,
        No,
        Yes
    }

    struct CreateMarketParams {
        string question;
        address resolver;
        uint64 bettingDeadline;
        uint64 resolutionTime;
        uint64 tailBuffer;
        uint32 minBatchSize;
        ResolutionType resolutionType;
        address priceFeed;
        int256 targetPrice;
    }

    struct Market {
        string question;
        address creator;
        address resolver;
        uint64 bettingDeadline;
        uint64 resolutionTime;
        uint64 tailBuffer;
        ResolutionType resolutionType;
        address priceFeed;
        int256 targetPrice;
        int256 resolvedPrice;
        MarketStatus status;
        Outcome outcome;
        uint32 totalBetCount;
        uint32 minBatchSize;
        uint32 betsSinceSnapshot;
        uint32 lastSnapshotBetCount;
        // Live encrypted pools (never publicly decrypted while mutable)
        euint64 yesPool;
        euint64 noPool;
        // Frozen snapshot handles & latest verified batch odds
        bool snapshotPending;
        euint64 snapshotYesHandle;
        euint64 snapshotNoHandle;
        uint64 publicSnapshotYes;
        uint64 publicSnapshotNo;
        uint64 lastSnapshotAt;
        // Frozen settlement handles & verified final pool totals
        euint64 settlementYesHandle;
        euint64 settlementNoHandle;
        uint64 settledYesPool;
        uint64 settledNoPool;
    }

    struct MarketView {
        uint256 id;
        string question;
        address creator;
        address resolver;
        uint64 bettingDeadline;
        uint64 resolutionTime;
        uint64 tailBuffer;
        ResolutionType resolutionType;
        address priceFeed;
        int256 targetPrice;
        int256 resolvedPrice;
        MarketStatus status;
        Outcome outcome;
        uint32 totalBetCount;
        uint32 minBatchSize;
        uint32 betsSinceSnapshot;
        uint32 lastSnapshotBetCount;
        bool snapshotPending;
        uint64 publicSnapshotYes;
        uint64 publicSnapshotNo;
        uint64 lastSnapshotAt;
        uint64 settledYesPool;
        uint64 settledNoPool;
    }

    struct Position {
        bool hasPosition;
        bool claimed;
        euint64 yesStake;
        euint64 noStake;
        euint64 payout;
    }

    IERC7984 public immutable bettingToken;
    uint256 public marketCount;

    mapping(uint256 marketId => Market) private _markets;
    mapping(uint256 marketId => mapping(address user => Position)) private _positions;

    // Intentionally leak-free events: no side, no stake amount, no payout amount.
    event MarketCreated(
        uint256 indexed marketId,
        address indexed creator,
        address indexed resolver,
        ResolutionType resolutionType,
        uint64 bettingDeadline,
        uint64 resolutionTime,
        uint32 minBatchSize,
        string question
    );
    event EncryptedBetPlaced(
        uint256 indexed marketId,
        address indexed bettor,
        uint32 totalBetCount,
        uint32 betsSinceSnapshot
    );
    event OddsSnapshotRequested(
        uint256 indexed marketId,
        bytes32 yesHandle,
        bytes32 noHandle,
        uint32 snapshotBetCount
    );
    event OddsSnapshotFinalized(
        uint256 indexed marketId,
        uint64 clearYes,
        uint64 clearNo,
        uint32 snapshotBetCount
    );
    event SettlementRevealRequested(
        uint256 indexed marketId,
        Outcome outcome,
        int256 resolvedPrice,
        bytes32 yesHandle,
        bytes32 noHandle
    );
    event MarketSettled(
        uint256 indexed marketId,
        Outcome outcome,
        uint64 settledYesPool,
        uint64 settledNoPool
    );
    event MarketCancelled(uint256 indexed marketId, address indexed caller);
    event PositionClaimed(uint256 indexed marketId, address indexed bettor);

    error ZeroAddress();
    error MarketNotFound();
    error InvalidStatus(MarketStatus expected, MarketStatus actual);
    error InvalidTimestamp();
    error InvalidBatchSize();
    error InvalidOracleConfig();
    error InvalidResolutionType();
    error BettingClosed();
    error NotYetResolvable();
    error Unauthorized();
    error SnapshotAlreadyPending();
    error SnapshotNotPending();
    error InsufficientBatchSize(uint32 current, uint32 required);
    error TailBufferActive();
    error StaleOrInvalidOraclePrice();
    error NoPosition();
    error AlreadyClaimed();
    error EmptyQuestion();

    constructor(address bettingToken_) {
        if (bettingToken_ == address(0)) revert ZeroAddress();
        bettingToken = IERC7984(bettingToken_);
    }

    // -------------------------------------------------------------------------
    // Market Creation
    // -------------------------------------------------------------------------

    function createMarket(CreateMarketParams calldata params) external returns (uint256 marketId) {
        if (bytes(params.question).length == 0) revert EmptyQuestion();
        if (params.bettingDeadline <= block.timestamp) revert InvalidTimestamp();
        if (params.resolutionTime < params.bettingDeadline) revert InvalidTimestamp();
        if (params.minBatchSize < MIN_ALLOWED_BATCH_SIZE) revert InvalidBatchSize();

        address resolverAddr = params.resolver == address(0) ? msg.sender : params.resolver;
        if (params.resolutionType == ResolutionType.ChainlinkAboveOrEqual) {
            if (params.priceFeed == address(0) || params.targetPrice <= 0) {
                revert InvalidOracleConfig();
            }
        }

        marketId = marketCount++;
        Market storage m = _markets[marketId];
        m.question = params.question;
        m.creator = msg.sender;
        m.resolver = resolverAddr;
        m.bettingDeadline = params.bettingDeadline;
        m.resolutionTime = params.resolutionTime;
        m.tailBuffer = params.tailBuffer;
        m.resolutionType = params.resolutionType;
        m.priceFeed = params.priceFeed;
        m.targetPrice = params.targetPrice;
        m.status = MarketStatus.Open;
        m.outcome = Outcome.Unresolved;
        m.minBatchSize = params.minBatchSize;

        // Initialize encrypted pools to 0 so handles are always valid ciphertexts.
        euint64 zero = FHE.asEuint64(0);
        m.yesPool = zero;
        m.noPool = zero;
        FHE.allowThis(m.yesPool);
        FHE.allowThis(m.noPool);

        emit MarketCreated(
            marketId,
            msg.sender,
            resolverAddr,
            params.resolutionType,
            params.bettingDeadline,
            params.resolutionTime,
            params.minBatchSize,
            params.question
        );
    }

    // -------------------------------------------------------------------------
    // Confidential Betting (Zero-Leak Dual Encryption + Actual-Transferred Check)
    // -------------------------------------------------------------------------

    /// @notice Places an encrypted YES or NO bet using ERC-7984 confidential tokens.
    /// @dev Caller must first grant `setOperator(address(this), until)` on `bettingToken`.
    function placeBet(
        uint256 marketId,
        externalEbool encIsYes,
        externalEuint64 encAmount,
        bytes calldata inputProof
    ) external nonReentrant {
        Market storage m = _getExistingMarket(marketId);
        if (m.status != MarketStatus.Open) revert InvalidStatus(MarketStatus.Open, m.status);
        if (block.timestamp >= m.bettingDeadline) revert BettingClosed();

        ebool isYes = FHE.fromExternal(encIsYes, inputProof);
        euint64 requestedAmount = FHE.fromExternal(encAmount, inputProof);

        // Allow the ERC-7984 token contract to consume `requestedAmount` for this tx only.
        FHE.allowTransient(requestedAmount, address(bettingToken));

        // CRITICAL: ERC-7984 never reverts on insufficient balance (it transfers encrypted 0).
        // Always credit `transferred`, NEVER `requestedAmount`.
        euint64 transferred = bettingToken.confidentialTransferFrom(
            msg.sender,
            address(this),
            requestedAmount
        );

        euint64 zero = FHE.asEuint64(0);
        euint64 yesDelta = FHE.select(isYes, transferred, zero);
        euint64 noDelta = FHE.select(isYes, zero, transferred);

        // Unconditionally update BOTH pools (symmetric SSTORE & FHE ops -> zero side leak).
        m.yesPool = FHE.add(m.yesPool, yesDelta);
        m.noPool = FHE.add(m.noPool, noDelta);
        FHE.allowThis(m.yesPool);
        FHE.allowThis(m.noPool);

        // Unconditionally update BOTH user stake accumulators.
        Position storage pos = _positions[marketId][msg.sender];
        euint64 prevYes = pos.hasPosition ? pos.yesStake : zero;
        euint64 prevNo = pos.hasPosition ? pos.noStake : zero;
        pos.yesStake = FHE.add(prevYes, yesDelta);
        pos.noStake = FHE.add(prevNo, noDelta);
        pos.hasPosition = true;

        FHE.allowThis(pos.yesStake);
        FHE.allowThis(pos.noStake);
        FHE.allow(pos.yesStake, msg.sender);
        FHE.allow(pos.noStake, msg.sender);

        m.totalBetCount += 1;
        m.betsSinceSnapshot += 1;

        emit EncryptedBetPlaced(marketId, msg.sender, m.totalBetCount, m.betsSinceSnapshot);
    }

    // -------------------------------------------------------------------------
    // K-Anonymous Batch-Decrypted Odds Snapshots
    // -------------------------------------------------------------------------

    /// @notice Freezes current encrypted pool handles for public decryption once `minBatchSize`
    ///         new bets have arrived outside the pre-deadline tail buffer.
    /// @dev Live `m.yesPool` / `m.noPool` continue receiving bets while decryption is in flight.
    function requestOddsSnapshot(uint256 marketId) external {
        Market storage m = _getExistingMarket(marketId);
        if (m.status != MarketStatus.Open) revert InvalidStatus(MarketStatus.Open, m.status);
        if (m.snapshotPending) revert SnapshotAlreadyPending();
        if (m.betsSinceSnapshot < m.minBatchSize) {
            revert InsufficientBatchSize(m.betsSinceSnapshot, m.minBatchSize);
        }
        if (block.timestamp + m.tailBuffer > m.bettingDeadline) {
            revert TailBufferActive();
        }

        m.snapshotYesHandle = m.yesPool;
        m.snapshotNoHandle = m.noPool;
        m.snapshotPending = true;
        m.lastSnapshotBetCount = m.totalBetCount;
        m.betsSinceSnapshot = 0;

        FHE.makePubliclyDecryptable(m.snapshotYesHandle);
        FHE.makePubliclyDecryptable(m.snapshotNoHandle);

        emit OddsSnapshotRequested(
            marketId,
            euint64.unwrap(m.snapshotYesHandle),
            euint64.unwrap(m.snapshotNoHandle),
            m.lastSnapshotBetCount
        );
    }

    /// @notice Verifies KMS threshold signatures for a frozen batch odds snapshot.
    function finalizeOddsSnapshot(
        uint256 marketId,
        uint64 clearYes,
        uint64 clearNo,
        bytes calldata decryptionProof
    ) external {
        Market storage m = _getExistingMarket(marketId);
        if (!m.snapshotPending) revert SnapshotNotPending();

        bytes32[] memory handles = new bytes32[](2);
        handles[0] = euint64.unwrap(m.snapshotYesHandle);
        handles[1] = euint64.unwrap(m.snapshotNoHandle);

        FHE.checkSignatures(handles, abi.encode(clearYes, clearNo), decryptionProof);

        m.publicSnapshotYes = clearYes;
        m.publicSnapshotNo = clearNo;
        m.lastSnapshotAt = uint64(block.timestamp);
        m.snapshotPending = false;

        emit OddsSnapshotFinalized(marketId, clearYes, clearNo, m.lastSnapshotBetCount);
    }

    // -------------------------------------------------------------------------
    // Resolution & Settlement
    // -------------------------------------------------------------------------

    /// @notice Resolves a ManualArbiter market and freezes aggregate pool totals for decryption.
    function resolveManual(uint256 marketId, bool yesWon) external {
        Market storage m = _getExistingMarket(marketId);
        if (m.status != MarketStatus.Open) revert InvalidStatus(MarketStatus.Open, m.status);
        if (m.resolutionType != ResolutionType.ManualArbiter) revert InvalidResolutionType();
        if (msg.sender != m.resolver) revert Unauthorized();
        if (block.timestamp < m.resolutionTime) revert NotYetResolvable();

        _startSettlement(marketId, m, yesWon ? Outcome.Yes : Outcome.No, 0);
    }

    /// @notice Permissionlessly resolves a ChainlinkAboveOrEqual market using the live price feed.
    function resolveWithOracle(uint256 marketId) external {
        Market storage m = _getExistingMarket(marketId);
        if (m.status != MarketStatus.Open) revert InvalidStatus(MarketStatus.Open, m.status);
        if (m.resolutionType != ResolutionType.ChainlinkAboveOrEqual) {
            revert InvalidResolutionType();
        }
        if (block.timestamp < m.resolutionTime) revert NotYetResolvable();

        (, int256 price, , uint256 updatedAt, ) = IChainlinkAggregatorV3(m.priceFeed)
            .latestRoundData();
        if (price <= 0 || updatedAt == 0 || updatedAt > block.timestamp) {
            revert StaleOrInvalidOraclePrice();
        }

        Outcome outcome = price >= m.targetPrice ? Outcome.Yes : Outcome.No;
        _startSettlement(marketId, m, outcome, price);
    }

    /// @notice Verifies KMS signatures on final aggregate pools and opens confidential claims.
    function finalizeSettlement(
        uint256 marketId,
        uint64 clearYesPool,
        uint64 clearNoPool,
        bytes calldata decryptionProof
    ) external {
        Market storage m = _getExistingMarket(marketId);
        if (m.status != MarketStatus.Resolving) {
            revert InvalidStatus(MarketStatus.Resolving, m.status);
        }

        bytes32[] memory handles = new bytes32[](2);
        handles[0] = euint64.unwrap(m.settlementYesHandle);
        handles[1] = euint64.unwrap(m.settlementNoHandle);

        FHE.checkSignatures(handles, abi.encode(clearYesPool, clearNoPool), decryptionProof);

        m.settledYesPool = clearYesPool;
        m.settledNoPool = clearNoPool;
        m.status = MarketStatus.Settled;

        emit MarketSettled(marketId, m.outcome, clearYesPool, clearNoPool);
    }

    /// @notice Cancels an unresolved market so every participant can privately claim a full refund.
    /// @dev Resolver can cancel anytime while Open; anyone can cancel after EMERGENCY_CANCEL_GRACE
    ///      so user funds can never be permanently trapped by an unresponsive resolver.
    function cancelMarket(uint256 marketId) external {
        Market storage m = _getExistingMarket(marketId);
        if (m.status != MarketStatus.Open) revert InvalidStatus(MarketStatus.Open, m.status);

        bool isResolver = msg.sender == m.resolver;
        bool isEmergencyTimeout = block.timestamp >= m.resolutionTime + EMERGENCY_CANCEL_GRACE;
        if (!isResolver && !isEmergencyTimeout) revert Unauthorized();

        m.status = MarketStatus.Cancelled;
        emit MarketCancelled(marketId, msg.sender);
    }

    // -------------------------------------------------------------------------
    // Confidential Claims & Refunds
    // -------------------------------------------------------------------------

    /// @notice Computes and transfers the caller's confidential payout or refund in ERC-7984 cUSDC.
    /// @dev Losers receive an encrypted 0 transfer (preserving privacy about who won or lost).
    function claim(uint256 marketId) external nonReentrant {
        Market storage m = _getExistingMarket(marketId);
        if (m.status != MarketStatus.Settled && m.status != MarketStatus.Cancelled) {
            revert InvalidStatus(MarketStatus.Settled, m.status);
        }

        Position storage pos = _positions[marketId][msg.sender];
        if (!pos.hasPosition) revert NoPosition();
        if (pos.claimed) revert AlreadyClaimed();
        pos.claimed = true;

        euint64 payout;
        if (m.status == MarketStatus.Cancelled) {
            payout = FHE.add(pos.yesStake, pos.noStake);
        } else {
            uint128 totalPoolPlain = uint128(m.settledYesPool) + uint128(m.settledNoPool);
            uint128 winningPoolPlain = m.outcome == Outcome.Yes
                ? uint128(m.settledYesPool)
                : uint128(m.settledNoPool);

            if (winningPoolPlain == 0) {
                // Zero-winner safety guard: never divide by zero; refund everyone privately.
                payout = FHE.add(pos.yesStake, pos.noStake);
            } else {
                euint64 userWinningStake = m.outcome == Outcome.Yes ? pos.yesStake : pos.noStake;
                // Overflow-safe widening: max(uint64) * max(uint64) < 2^128.
                // Since userWinningStake <= winningPoolPlain, result <= totalPoolPlain <= uint64.max.
                euint128 widenedNumerator = FHE.mul(
                    FHE.asEuint128(userWinningStake),
                    FHE.asEuint128(totalPoolPlain)
                );
                euint128 widenedPayout = FHE.div(widenedNumerator, winningPoolPlain);
                payout = FHE.asEuint64(widenedPayout);
            }
        }

        pos.payout = payout;
        FHE.allowThis(payout);
        FHE.allow(payout, msg.sender);

        // Grant transient access so ERC-7984 can move `payout` inside this tx.
        FHE.allowTransient(payout, address(bettingToken));
        bettingToken.confidentialTransfer(msg.sender, payout);

        emit PositionClaimed(marketId, msg.sender);
    }

    // -------------------------------------------------------------------------
    // Views
    // -------------------------------------------------------------------------

    function getMarket(uint256 marketId) external view returns (MarketView memory) {
        Market storage m = _getExistingMarket(marketId);
        return
            MarketView({
                id: marketId,
                question: m.question,
                creator: m.creator,
                resolver: m.resolver,
                bettingDeadline: m.bettingDeadline,
                resolutionTime: m.resolutionTime,
                tailBuffer: m.tailBuffer,
                resolutionType: m.resolutionType,
                priceFeed: m.priceFeed,
                targetPrice: m.targetPrice,
                resolvedPrice: m.resolvedPrice,
                status: m.status,
                outcome: m.outcome,
                totalBetCount: m.totalBetCount,
                minBatchSize: m.minBatchSize,
                betsSinceSnapshot: m.betsSinceSnapshot,
                lastSnapshotBetCount: m.lastSnapshotBetCount,
                snapshotPending: m.snapshotPending,
                publicSnapshotYes: m.publicSnapshotYes,
                publicSnapshotNo: m.publicSnapshotNo,
                lastSnapshotAt: m.lastSnapshotAt,
                settledYesPool: m.settledYesPool,
                settledNoPool: m.settledNoPool
            });
    }

    /// @notice Returns ciphertext handles for `user`'s position. Only `user` has ACL decrypt rights.
    function getPositionHandles(
        uint256 marketId,
        address user
    )
        external
        view
        returns (
            bool hasPosition,
            bool claimed,
            euint64 yesStake,
            euint64 noStake,
            euint64 payout
        )
    {
        _getExistingMarket(marketId);
        Position storage pos = _positions[marketId][user];
        return (pos.hasPosition, pos.claimed, pos.yesStake, pos.noStake, pos.payout);
    }

    /// @notice Returns pending publicly-decryptable handle pairs for relayer `publicDecrypt`.
    function getPendingHandles(
        uint256 marketId
    )
        external
        view
        returns (
            bool snapshotPending,
            bytes32 snapshotYes,
            bytes32 snapshotNo,
            bool settlementPending,
            bytes32 settlementYes,
            bytes32 settlementNo
        )
    {
        Market storage m = _getExistingMarket(marketId);
        return (
            m.snapshotPending,
            euint64.unwrap(m.snapshotYesHandle),
            euint64.unwrap(m.snapshotNoHandle),
            m.status == MarketStatus.Resolving,
            euint64.unwrap(m.settlementYesHandle),
            euint64.unwrap(m.settlementNoHandle)
        );
    }

    /// @notice Returns whether a K-anonymous odds snapshot can currently be requested.
    function canRequestOddsSnapshot(uint256 marketId) external view returns (bool) {
        Market storage m = _getExistingMarket(marketId);
        return
            m.status == MarketStatus.Open &&
            !m.snapshotPending &&
            m.betsSinceSnapshot >= m.minBatchSize &&
            block.timestamp + m.tailBuffer <= m.bettingDeadline;
    }

    // -------------------------------------------------------------------------
    // Internal
    // -------------------------------------------------------------------------

    function _startSettlement(
        uint256 marketId,
        Market storage m,
        Outcome outcome,
        int256 resolvedPrice
    ) private {
        m.status = MarketStatus.Resolving;
        m.outcome = outcome;
        m.resolvedPrice = resolvedPrice;
        m.settlementYesHandle = m.yesPool;
        m.settlementNoHandle = m.noPool;

        FHE.makePubliclyDecryptable(m.settlementYesHandle);
        FHE.makePubliclyDecryptable(m.settlementNoHandle);

        emit SettlementRevealRequested(
            marketId,
            outcome,
            resolvedPrice,
            euint64.unwrap(m.settlementYesHandle),
            euint64.unwrap(m.settlementNoHandle)
        );
    }

    function _getExistingMarket(uint256 marketId) private view returns (Market storage) {
        if (marketId >= marketCount) revert MarketNotFound();
        return _markets[marketId];
    }
}
