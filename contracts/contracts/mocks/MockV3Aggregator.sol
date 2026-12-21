// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IChainlinkAggregatorV3} from "../interfaces/IChainlinkAggregatorV3.sol";

/// @title MockV3Aggregator
/// @notice Deterministic Chainlink price feed mock for local FHE tests.
contract MockV3Aggregator is IChainlinkAggregatorV3 {
    uint8 public immutable override decimals;
    string public override description;
    uint256 public override version = 1;

    uint80 private _roundId;
    int256 private _answer;
    uint256 private _startedAt;
    uint256 private _updatedAt;

    constructor(uint8 decimals_, string memory description_, int256 initialAnswer_) {
        decimals = decimals_;
        description = description_;
        updateAnswer(initialAnswer_);
    }

    function updateAnswer(int256 newAnswer) public {
        _roundId += 1;
        _answer = newAnswer;
        _startedAt = block.timestamp;
        _updatedAt = block.timestamp;
    }

    function latestRoundData()
        external
        view
        override
        returns (
            uint80 roundId,
            int256 answer,
            uint256 startedAt,
            uint256 updatedAt,
            uint80 answeredInRound
        )
    {
        return (_roundId, _answer, _startedAt, _updatedAt, _roundId);
    }
}
