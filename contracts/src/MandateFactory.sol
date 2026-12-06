// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {IPriceOracle, ISwapVenue} from "./Interfaces.sol";
import {MandateVault} from "./MandateVault.sol";

/// @notice Deploys one vault per published index. USDC, the oracle and the swap venue are fixed per factory,
///         so a creator can only choose the basket and its rules, never where the assets can go.
/// @dev    Index IDs belong to Mandate accounts, so publishing one needs a permit signed by `publisher` (Mandate's
///         server) for that ID, the calling wallet and a deadline. Without it anyone could claim a gated index's
///         ID first: that would block the real creator, and buying the squatter's shares would look like holding
///         the index. The permit names `msg.sender`, so one seen in the mempool can't be used by another wallet.
contract MandateFactory is EIP712 {
    bytes32 public constant PUBLISH_TYPEHASH = keccak256("Publish(string indexId,address creator,uint256 deadline)");

    IERC20 public immutable usdc;
    IPriceOracle public immutable oracle;
    ISwapVenue public immutable venue;
    /// @notice The key that signs publish permits. Fixed per factory.
    address public immutable publisher;

    /// @notice keccak256(indexId) => vault. An index id can be published once.
    mapping(bytes32 => address) public vaultOf;
    address[] public allVaults;

    event VaultCreated(string indexId, address indexed vault, address indexed creator);

    /// @notice `publisher`'s signature over `publishDigest(indexId, msg.sender, deadline)`.
    struct Permit {
        uint256 deadline;
        bytes signature;
    }

    error AlreadyPublished(string indexId);
    error PermitExpired();
    error InvalidPermit();
    error ZeroPublisher();

    constructor(IERC20 usdc_, IPriceOracle oracle_, ISwapVenue venue_, address publisher_) EIP712("MandateFactory", "1") {
        if (publisher_ == address(0)) revert ZeroPublisher();
        usdc = usdc_;
        oracle = oracle_;
        venue = venue_;
        publisher = publisher_;
    }

    /// @notice The EIP-712 digest `publisher` signs to let `creator` publish `indexId` until `deadline`.
    function publishDigest(string calldata indexId, address creator, uint256 deadline) public view returns (bytes32) {
        return _hashTypedDataV4(keccak256(abi.encode(PUBLISH_TYPEHASH, keccak256(bytes(indexId)), creator, deadline)));
    }

    function create(
        string calldata indexId,
        string calldata name,
        string calldata symbol,
        address[] calldata tokens,
        uint16[] calldata targetBps,
        MandateVault.Rules calldata rules,
        Permit calldata permit
    ) external returns (MandateVault vault) {
        _checkPermit(indexId, permit);
        if (vaultOf[keccak256(bytes(indexId))] != address(0)) revert AlreadyPublished(indexId);
        vault = new MandateVault(MandateVault.Params({
            name: name, symbol: symbol, creator: msg.sender, usdc: usdc, oracle: oracle, venue: venue,
            tokens: tokens, targetBps: targetBps, rules: rules
        }));
        _register(indexId, address(vault));
    }

    function _register(string calldata indexId, address vault) private {
        vaultOf[keccak256(bytes(indexId))] = vault;
        allVaults.push(vault);
        emit VaultCreated(indexId, vault, msg.sender);
    }

    function _checkPermit(string calldata indexId, Permit calldata permit) private view {
        if (block.timestamp > permit.deadline) revert PermitExpired();
        (address signer, ECDSA.RecoverError failure,) =
            ECDSA.tryRecover(publishDigest(indexId, msg.sender, permit.deadline), permit.signature);
        if (failure != ECDSA.RecoverError.NoError || signer != publisher) revert InvalidPermit();
    }

    function vaultCount() external view returns (uint256) {
        return allVaults.length;
    }
}
