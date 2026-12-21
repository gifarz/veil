// SPDX-License-Identifier: BSD-3-Clause-Clear
pragma solidity ^0.8.24;

import {FHE} from "@fhevm/solidity/lib/FHE.sol";
import {CoprocessorConfig} from "@fhevm/solidity/lib/Impl.sol";
import {ZamaConfig} from "@fhevm/solidity/config/ZamaConfig.sol";

/// @title VeilZamaConfig
/// @notice Extends ZamaConfig with the live BNB Smart Chain Testnet (chain ID 97) FHEVM host stack.
/// @dev Host contract addresses verified live on BSC Testnet (chain 97) per Zama Protocol docs:
///      https://docs.zama.org/protocol/solidity-guides/foundry/reference/chains-and-rpc
library VeilZamaConfigLib {
    uint256 internal constant BSC_TESTNET_CHAIN_ID = 97;

    /// @dev Zama FHEVM host contracts deployed on BNB Smart Chain Testnet (chainId 97).
    function _getBscTestnetConfig() private pure returns (CoprocessorConfig memory) {
        return
            CoprocessorConfig({
                ACLAddress: 0x9Adac873Ae2f737AF011f0778305Cff0B220ac36,
                CoprocessorAddress: 0x24f6bBCd97E2FE90E43cb9C32B89A9828d8Ece08,
                KMSVerifierAddress: 0x1F7CAD0c05fDED5F988683AdfDB4F242b310cdcB
            });
    }

    function getCoprocessorConfig() internal view returns (CoprocessorConfig memory) {
        if (block.chainid == BSC_TESTNET_CHAIN_ID) {
            return _getBscTestnetConfig();
        }
        return ZamaConfig.getEthereumCoprocessorConfig();
    }

    function getConfidentialProtocolId() internal view returns (uint256) {
        if (block.chainid == BSC_TESTNET_CHAIN_ID) {
            // BSC Testnet protocol ID per Zama multi-chain registry
            return 10097;
        }
        return ZamaConfig.getConfidentialProtocolId();
    }
}

/// @title VeilZamaConfig
/// @notice Abstract base contract configuring FHEVM coprocessor for Ethereum, Sepolia, Local (31337), and BSC Testnet (97).
abstract contract VeilZamaConfig {
    constructor() {
        FHE.setCoprocessor(VeilZamaConfigLib.getCoprocessorConfig());
    }

    function confidentialProtocolId() public view returns (uint256) {
        return VeilZamaConfigLib.getConfidentialProtocolId();
    }
}
