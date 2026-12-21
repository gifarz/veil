// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {IERC20} from "@openzeppelin/contracts/interfaces/IERC20.sol";
import {ERC7984} from "@openzeppelin/confidential-contracts/token/ERC7984/ERC7984.sol";
import {ERC7984ERC20Wrapper} from "@openzeppelin/confidential-contracts/token/ERC7984/extensions/ERC7984ERC20Wrapper.sol";
import {VeilZamaConfig} from "../config/VeilZamaConfig.sol";

/// @title ConfidentialUSDCMock
/// @notice Local ERC-7984 wrapper mirroring BSC Testnet cUSDCMock (0xbD875FBC6048461f703691793049Da082CeF9e78).
/// @dev Wraps USDCMock (6 decimals) 1:1 into encrypted euint64 balances.
contract ConfidentialUSDCMock is VeilZamaConfig, ERC7984ERC20Wrapper {
    constructor(IERC20 underlying_)
        ERC7984("Confidential USDC (Mock)", "cUSDCMock", "")
        ERC7984ERC20Wrapper(underlying_)
    {}
}
