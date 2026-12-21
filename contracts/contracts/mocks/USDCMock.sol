// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @title USDCMock
/// @notice Local test ERC-20 mirroring BSC Testnet USDCMock (6 decimals, open faucet mint).
contract USDCMock is ERC20 {
    uint8 private constant DECIMALS = 6;

    constructor() ERC20("USD Coin Mock", "USDC") {}

    function decimals() public pure override returns (uint8) {
        return DECIMALS;
    }

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }
}
