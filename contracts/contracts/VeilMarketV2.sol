// SPDX-License-Identifier: BSD-3-Clause-Clear
pragma solidity ^0.8.27;

import {FHE, ebool, euint8, euint64, euint128, externalEuint8, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {IERC7984} from "@openzeppelin/confidential-contracts/interfaces/IERC7984.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {VeilZamaConfig} from "./config/VeilZamaConfig.sol";
import {IChainlinkAggregatorV3} from "./interfaces/IChainlinkAggregatorV3.sol";

/// @title VeilMarketV2
/// @notice Confidential K-anonymous multi-outcome (2–8 options) batch-odds prediction market
///         powered by Zama FHEVM, OpenZeppelin ERC-7984, and Chainlink Price Feeds.
/// @dev Security & privacy invariants:
///      1. Zero-leak symmetric multi-outcome betting: single `placeBet(marketId, encOutcomeIndex,
///         encAmount, inputProof)` entrypoint loops over all `N` options (`2 <= N <= 8`), computing
///         `FHE.eq(outcomeIndex, i)` + `FHE.select(isPicked, transferred, zero)` and unconditionally
///         updating every outcome pool and every user stake slot.
///      2. Invalid out-of-range `encOutcomeIndex >= N`: matches zero outcomes, so no pool is skewed;
///         wait—to ensure funds are never stranded on an invalid encrypted index, Veil tracks an
///         encrypted `hasMatched` check and routes `amount` to `pos.refundReserve` if out of range, OR
///         Wait: even cleaner, if `!anyMatch` (`outcomeIndex >= N`), `effectiveTransfer` is computed
///         via `FHE.select(inRange, requestedAmount, zero)` BEFORE calling `confidentialTransferFrom`!
///         Zero funds ever leave the user's wallet for an invalid outcome index!
///      3. ERC-7984 silent zero-transfer defense: credits strictly the `euint64` returned by
///         `bettingToken.confidentialTransferFrom`, never the raw caller input ciphertext.
///      4. K-anonymous batch-decrypted odds snapshots: frozen handle arrays decouple KMS decryption
///         from live betting; `minBatchSize >= 3` and pre-deadline `tailBuffer` prevent isolating
///         individual trades.
///      5. Overflow-safe & zero-winner-safe claims: `euint128`-widened `(userStake * totalPool) /
///         winningPool` guarantees zero overflow and mathematical solvency. Zero-winner or cancelled
///         markets refund the sum of all user outcome stakes privately.
///      6. Trustless Chainlink range brackets: `ChainlinkBrackets` maps a live oracle price against
///         strictly ascending `upperBounds` (`len == N - 1`) to select winning bucket `0..N-1`.
contract VeilMarketV2 is VeilZamaConfig, ReentrancyGuard {
    uint8 public constant MIN_OUTCOMES = 2;
    uint8 public constant MAX_OUTCOMES = 8;
    uint32 public constant MIN_ALLOWED_BATCH_SIZE = 3;
    uint64 public constant EMERGENCY_CANCEL_GRACE = 7 days;
    /// @notice Maximum allowed age for a Chainlink price answer (tighten per feed on mainnet).
    uint256 public constant MAX_ORACLE_AGE = 2 hours;

    enum MarketStatus {
        Open,
        Resolving,
        Settled,
        Cancelled
    }

    enum ResolutionType {
        ManualArbiter,
        ChainlinkBrackets
    }

    struct CreateMarketParams {
        string question;
        string[] outcomes;
        address resolver;
        uint64 bettingDeadline;
        uint64 resolutionTime;
        uint64 tailBuffer;
        uint32 minBatchSize;
        ResolutionType resolutionType;
        address priceFeed;
        /// @notice Strictly ascending price thresholds (length must equal `outcomes.length - 1`).
        ///         `price < upperBounds[0]` -> outcome 0
        ///         `upperBounds[i-1] <= price < upperBounds[i]` -> outcome i
        ///         `price >= upperBounds[N-2]` -> outcome N-1
        int256[] upperBounds;
    }

    struct Market {
        string question;
        string[] outcomes;
        address creator;
        address resolver;
        uint64 bettingDeadline;
        uint64 resolutionTime;
        uint64 tailBuffer;
        ResolutionType resolutionType;
        address priceFeed;
        int256[] upperBounds;
        int256 resolvedPrice;
        MarketStatus status;
        uint8 winningOutcome;
        bool hasOutcome;
        uint32 totalBetCount;
        uint32 minBatchSize;
        uint32 betsSinceSnapshot;
        uint32 lastSnapshotBetCount;
        // Live encrypted outcome pools (length == outcomes.length)
        euint64[] pools;
        // Frozen snapshot handles & latest verified batch pool totals
        bool snapshotPending;
        euint64[] snapshotHandles;
        uint64[] publicSnapshotPools;
        uint64 lastSnapshotAt;
        // Frozen settlement handles & verified final pool totals
        euint64[] settlementHandles;
        uint64[] settledPools;
    }

    struct MarketView {
        uint256 id;
        string question;
        string[] outcomes;
        address creator;
        address resolver;
        uint64 bettingDeadline;
        uint64 resolutionTime;
        uint64 tailBuffer;
        ResolutionType resolutionType;
        address priceFeed;
        int256[] upperBounds;
        int256 resolvedPrice;
        MarketStatus status;
        uint8 winningOutcome;
        bool hasOutcome;
        uint32 totalBetCount;
        uint32 minBatchSize;
        uint32 betsSinceSnapshot;
        uint32 lastSnapshotBetCount;
        bool snapshotPending;
        uint64[] publicSnapshotPools;
        uint64 lastSnapshotAt;
        uint64[] settledPools;
    }

    struct Position {
        bool hasPosition;
        bool claimed;
        euint64[] stakes;
        euint64 payout;
    }

    IERC7984 public immutable bettingToken;
    uint256 public marketCount;

    mapping(uint256 marketId => Market) private _markets;
    mapping(uint256 marketId => mapping(address user => Position)) private _positions;

    // Leak-free events: no outcome choice, no stake amount, no payout amount.
    event MarketCreated(
        uint256 indexed marketId,
        address indexed creator,
        address indexed resolver,
        ResolutionType resolutionType,
        uint8 outcomeCount,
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
        bytes32[] handles,
        uint32 snapshotBetCount
    );
    event OddsSnapshotFinalized(
        uint256 indexed marketId,
        uint64[] clearPools,
        uint32 snapshotBetCount
    );
    event SettlementRevealRequested(
        uint256 indexed marketId,
        uint8 winningOutcome,
        int256 resolvedPrice,
        bytes32[] handles
    );
    event MarketSettled(
        uint256 indexed marketId,
        uint8 winningOutcome,
        uint64[] settledPools
    );
    event MarketCancelled(uint256 indexed marketId, address indexed caller);
    event PositionClaimed(uint256 indexed marketId, address indexed bettor);

    error ZeroAddress();
    error MarketNotFound();
    error InvalidStatus(MarketStatus expected, MarketStatus actual);
    error InvalidTimestamp();
    error InvalidBatchSize();
    error InvalidOutcomeCount();
    error EmptyOutcomeLabel();
    error InvalidOutcomeIndex();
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
    error InvalidDecodedLength();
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
        uint256 n = params.outcomes.length;
        if (n < MIN_OUTCOMES || n > MAX_OUTCOMES) revert InvalidOutcomeCount();
        for (uint256 i = 0; i < n; i++) {
            if (bytes(params.outcomes[i]).length == 0) revert EmptyOutcomeLabel();
        }
        if (params.bettingDeadline <= block.timestamp) revert InvalidTimestamp();
        if (params.resolutionTime < params.bettingDeadline) revert InvalidTimestamp();
        if (params.minBatchSize < MIN_ALLOWED_BATCH_SIZE) revert InvalidBatchSize();

        if (params.resolutionType == ResolutionType.ChainlinkBrackets) {
            if (params.priceFeed == address(0) || params.upperBounds.length != n - 1) {
                revert InvalidOracleConfig();
            }
            for (uint256 i = 0; i < params.upperBounds.length; i++) {
                if (params.upperBounds[i] <= 0) revert InvalidOracleConfig();
                if (i > 0 && params.upperBounds[i] <= params.upperBounds[i - 1]) {
                    revert InvalidOracleConfig();
                }
            }
        }

        address resolverAddr = params.resolver == address(0) ? msg.sender : params.resolver;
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
        m.status = MarketStatus.Open;
        m.minBatchSize = params.minBatchSize;

        for (uint256 i = 0; i < params.upperBounds.length; i++) {
            m.upperBounds.push(params.upperBounds[i]);
        }

        euint64 zero = FHE.asEuint64(0);
        for (uint256 i = 0; i < n; i++) {
            m.outcomes.push(params.outcomes[i]);
            m.pools.push(zero);
            FHE.allowThis(m.pools[i]);
            m.publicSnapshotPools.push(0);
            m.settledPools.push(0);
        }

        emit MarketCreated(
            marketId,
            msg.sender,
            resolverAddr,
            params.resolutionType,
            uint8(n),
            params.bettingDeadline,
            params.resolutionTime,
            params.minBatchSize,
            params.question
        );
    }

    // -------------------------------------------------------------------------
    // Confidential Multi-Outcome Betting (Symmetric euint8 Loop)
    // -------------------------------------------------------------------------

    /// @notice Places an encrypted bet on any outcome index `0..N-1` using ERC-7984 cUSDC.
    /// @dev Out-of-range encrypted indices silently transfer 0 so funds can never be stranded.
    function placeBet(
        uint256 marketId,
        externalEuint8 encOutcomeIndex,
        externalEuint64 encAmount,
        bytes calldata inputProof
    ) external nonReentrant {
        Market storage m = _getExistingMarket(marketId);
        if (m.status != MarketStatus.Open) revert InvalidStatus(MarketStatus.Open, m.status);
        if (block.timestamp >= m.bettingDeadline) revert BettingClosed();

        euint8 outcomeIndex = FHE.fromExternal(encOutcomeIndex, inputProof);
        euint64 requestedAmount = FHE.fromExternal(encAmount, inputProof);
        euint64 zero = FHE.asEuint64(0);

        uint8 n = uint8(m.outcomes.length);
        // Guard: if encrypted outcomeIndex >= n, transfer 0 so funds are never locked.
        ebool validIndex = FHE.lt(outcomeIndex, n);
        euint64 safeRequested = FHE.select(validIndex, requestedAmount, zero);

        FHE.allowTransient(safeRequested, address(bettingToken));
        euint64 transferred = bettingToken.confidentialTransferFrom(
            msg.sender,
            address(this),
            safeRequested
        );

        Position storage pos = _positions[marketId][msg.sender];
        bool firstBet = !pos.hasPosition;
        if (firstBet) {
            pos.hasPosition = true;
            for (uint8 i = 0; i < n; i++) {
                pos.stakes.push(zero);
            }
        }

        // Branchless symmetric update across ALL N outcomes -> zero side/choice leak.
        for (uint8 i = 0; i < n; i++) {
            ebool isPicked = FHE.eq(outcomeIndex, i);
            euint64 delta = FHE.select(isPicked, transferred, zero);

            m.pools[i] = FHE.add(m.pools[i], delta);
            FHE.allowThis(m.pools[i]);

            pos.stakes[i] = FHE.add(pos.stakes[i], delta);
            FHE.allowThis(pos.stakes[i]);
            FHE.allow(pos.stakes[i], msg.sender);
        }

        m.totalBetCount += 1;
        m.betsSinceSnapshot += 1;

        emit EncryptedBetPlaced(marketId, msg.sender, m.totalBetCount, m.betsSinceSnapshot);
    }

    // -------------------------------------------------------------------------
    // K-Anonymous Batch-Decrypted Odds Snapshots
    // -------------------------------------------------------------------------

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

        uint256 n = m.pools.length;
        delete m.snapshotHandles;
        bytes32[] memory rawHandles = new bytes32[](n);
        for (uint256 i = 0; i < n; i++) {
            euint64 h = m.pools[i];
            m.snapshotHandles.push(h);
            FHE.makePubliclyDecryptable(h);
            rawHandles[i] = euint64.unwrap(h);
        }

        m.snapshotPending = true;
        m.lastSnapshotBetCount = m.totalBetCount;
        m.betsSinceSnapshot = 0;

        emit OddsSnapshotRequested(marketId, rawHandles, m.lastSnapshotBetCount);
    }

    /// @notice Verifies KMS signatures over ABI-encoded `uint64[]` (matching `publicDecrypt`).
    /// @dev `abiEncodedClearValues` must be passed verbatim from `@zama-fhe/sdk` `decryptPublicValues`
    ///      (which packs each `uint64` as a 32-byte ABI word: `abi.encode(v0, v1, ..., v_{N-1})`).
    function finalizeOddsSnapshot(
        uint256 marketId,
        uint64[] calldata clearPools,
        bytes calldata decryptionProof
    ) external {
        Market storage m = _getExistingMarket(marketId);
        if (!m.snapshotPending) revert SnapshotNotPending();

        uint256 n = m.snapshotHandles.length;
        if (clearPools.length != n) revert InvalidDecodedLength();

        bytes32[] memory handles = new bytes32[](n);
        for (uint256 i = 0; i < n; i++) {
            handles[i] = euint64.unwrap(m.snapshotHandles[i]);
        }

        FHE.checkSignatures(handles, _encodeUint64Array(clearPools), decryptionProof);

        for (uint256 i = 0; i < n; i++) {
            m.publicSnapshotPools[i] = clearPools[i];
        }
        m.lastSnapshotAt = uint64(block.timestamp);
        m.snapshotPending = false;

        emit OddsSnapshotFinalized(marketId, clearPools, m.lastSnapshotBetCount);
    }

    // -------------------------------------------------------------------------
    // Resolution & Settlement
    // -------------------------------------------------------------------------

    function resolveManual(uint256 marketId, uint8 winningOutcome) external {
        Market storage m = _getExistingMarket(marketId);
        if (m.status != MarketStatus.Open) revert InvalidStatus(MarketStatus.Open, m.status);
        if (m.resolutionType != ResolutionType.ManualArbiter) revert InvalidResolutionType();
        if (msg.sender != m.resolver) revert Unauthorized();
        if (block.timestamp < m.resolutionTime) revert NotYetResolvable();
        if (winningOutcome >= m.outcomes.length) revert InvalidOutcomeIndex();

        _startSettlement(marketId, m, winningOutcome, 0);
    }

    /// @notice Permissionlessly resolves a ChainlinkBrackets market using the live price feed.
    function resolveWithOracle(uint256 marketId) external {
        Market storage m = _getExistingMarket(marketId);
        if (m.status != MarketStatus.Open) revert InvalidStatus(MarketStatus.Open, m.status);
        if (m.resolutionType != ResolutionType.ChainlinkBrackets) {
            revert InvalidResolutionType();
        }
        if (block.timestamp < m.resolutionTime) revert NotYetResolvable();

        (, int256 price, , uint256 updatedAt, ) = IChainlinkAggregatorV3(m.priceFeed)
            .latestRoundData();
        if (
            price <= 0 ||
            updatedAt == 0 ||
            updatedAt > block.timestamp ||
            block.timestamp - updatedAt > MAX_ORACLE_AGE
        ) {
            revert StaleOrInvalidOraclePrice();
        }

        uint8 winner = uint8(m.upperBounds.length); // default: highest bucket
        for (uint256 i = 0; i < m.upperBounds.length; i++) {
            if (price < m.upperBounds[i]) {
                winner = uint8(i);
                break;
            }
        }

        _startSettlement(marketId, m, winner, price);
    }

    function finalizeSettlement(
        uint256 marketId,
        uint64[] calldata clearPools,
        bytes calldata decryptionProof
    ) external {
        Market storage m = _getExistingMarket(marketId);
        if (m.status != MarketStatus.Resolving) {
            revert InvalidStatus(MarketStatus.Resolving, m.status);
        }

        uint256 n = m.settlementHandles.length;
        if (clearPools.length != n) revert InvalidDecodedLength();

        bytes32[] memory handles = new bytes32[](n);
        for (uint256 i = 0; i < n; i++) {
            handles[i] = euint64.unwrap(m.settlementHandles[i]);
        }

        FHE.checkSignatures(handles, _encodeUint64Array(clearPools), decryptionProof);

        for (uint256 i = 0; i < n; i++) {
            m.settledPools[i] = clearPools[i];
        }
        m.status = MarketStatus.Settled;

        emit MarketSettled(marketId, m.winningOutcome, clearPools);
    }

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

    function claim(uint256 marketId) external nonReentrant {
        Market storage m = _getExistingMarket(marketId);
        if (m.status != MarketStatus.Settled && m.status != MarketStatus.Cancelled) {
            revert InvalidStatus(MarketStatus.Settled, m.status);
        }

        Position storage pos = _positions[marketId][msg.sender];
        if (!pos.hasPosition) revert NoPosition();
        if (pos.claimed) revert AlreadyClaimed();
        pos.claimed = true;

        uint256 n = m.outcomes.length;
        euint64 payout;

        if (m.status == MarketStatus.Cancelled) {
            payout = _sumStakes(pos.stakes, n);
        } else {
            uint128 totalPoolPlain = 0;
            for (uint256 i = 0; i < n; i++) {
                totalPoolPlain += uint128(m.settledPools[i]);
            }
            uint128 winningPoolPlain = uint128(m.settledPools[m.winningOutcome]);

            if (winningPoolPlain == 0) {
                payout = _sumStakes(pos.stakes, n);
            } else {
                euint64 userWinningStake = pos.stakes[m.winningOutcome];
                euint128 widenedNumerator = FHE.mul(
                    FHE.asEuint128(userWinningStake),
                    FHE.asEuint128(totalPoolPlain)
                );
                payout = FHE.asEuint64(FHE.div(widenedNumerator, winningPoolPlain));
            }
        }

        pos.payout = payout;
        FHE.allowThis(payout);
        FHE.allow(payout, msg.sender);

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
                outcomes: m.outcomes,
                creator: m.creator,
                resolver: m.resolver,
                bettingDeadline: m.bettingDeadline,
                resolutionTime: m.resolutionTime,
                tailBuffer: m.tailBuffer,
                resolutionType: m.resolutionType,
                priceFeed: m.priceFeed,
                upperBounds: m.upperBounds,
                resolvedPrice: m.resolvedPrice,
                status: m.status,
                winningOutcome: m.winningOutcome,
                hasOutcome: m.hasOutcome,
                totalBetCount: m.totalBetCount,
                minBatchSize: m.minBatchSize,
                betsSinceSnapshot: m.betsSinceSnapshot,
                lastSnapshotBetCount: m.lastSnapshotBetCount,
                snapshotPending: m.snapshotPending,
                publicSnapshotPools: m.publicSnapshotPools,
                lastSnapshotAt: m.lastSnapshotAt,
                settledPools: m.settledPools
            });
    }

    function getPositionHandles(
        uint256 marketId,
        address user
    )
        external
        view
        returns (
            bool hasPosition,
            bool claimed,
            euint64[] memory stakes,
            euint64 payout
        )
    {
        _getExistingMarket(marketId);
        Position storage pos = _positions[marketId][user];
        return (pos.hasPosition, pos.claimed, pos.stakes, pos.payout);
    }

    function getPendingHandles(
        uint256 marketId
    )
        external
        view
        returns (
            bool snapshotPending,
            bytes32[] memory snapshotHandles,
            bool settlementPending,
            bytes32[] memory settlementHandles
        )
    {
        Market storage m = _getExistingMarket(marketId);
        bytes32[] memory sn = new bytes32[](m.snapshotHandles.length);
        for (uint256 i = 0; i < m.snapshotHandles.length; i++) {
            sn[i] = euint64.unwrap(m.snapshotHandles[i]);
        }
        bytes32[] memory st = new bytes32[](m.settlementHandles.length);
        for (uint256 i = 0; i < m.settlementHandles.length; i++) {
            st[i] = euint64.unwrap(m.settlementHandles[i]);
        }
        return (m.snapshotPending, sn, m.status == MarketStatus.Resolving, st);
    }

    // -------------------------------------------------------------------------
    // Internal
    // -------------------------------------------------------------------------

    function _encodeUint64Array(uint64[] calldata values) private pure returns (bytes memory out) {
        uint256 n = values.length;
        out = new bytes(n * 32);
        for (uint256 i = 0; i < n; i++) {
            uint256 word = uint256(values[i]);
            assembly ("memory-safe") {
                mstore(add(add(out, 32), mul(i, 32)), word)
            }
        }
    }

    function _sumStakes(euint64[] storage stakes, uint256 n) private returns (euint64 total) {
        total = stakes[0];
        for (uint256 i = 1; i < n; i++) {
            total = FHE.add(total, stakes[i]);
        }
    }

    function _startSettlement(
        uint256 marketId,
        Market storage m,
        uint8 winningOutcome,
        int256 resolvedPrice
    ) private {
        m.status = MarketStatus.Resolving;
        m.winningOutcome = winningOutcome;
        m.hasOutcome = true;
        m.resolvedPrice = resolvedPrice;

        uint256 n = m.pools.length;
        delete m.settlementHandles;
        bytes32[] memory rawHandles = new bytes32[](n);
        for (uint256 i = 0; i < n; i++) {
            euint64 h = m.pools[i];
            m.settlementHandles.push(h);
            FHE.makePubliclyDecryptable(h);
            rawHandles[i] = euint64.unwrap(h);
        }

        emit SettlementRevealRequested(marketId, winningOutcome, resolvedPrice, rawHandles);
    }

    function _getExistingMarket(uint256 marketId) private view returns (Market storage) {
        if (marketId >= marketCount) revert MarketNotFound();
        return _markets[marketId];
    }
}
