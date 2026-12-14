// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC721} from "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Base64} from "@openzeppelin/contracts/utils/Base64.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {Strings} from "@openzeppelin/contracts/utils/Strings.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {MandateFactory} from "./MandateFactory.sol";
import {MandateVault} from "./MandateVault.sol";

/**
 * @title MandateCards
 * @notice Gift cards that hold index shares. `create` buys shares of a published index and keeps them for one
 *         card; whoever holds the card's link claims them, and receives an ERC-721 keepsake carrying the details
 *         the sender printed on it.
 *
 *   The link carries a private key made for this card alone; the contract knows only its address, `link`. A claim
 *   is that key's signature over the recipient, so a claim seen in the mempool can't be redirected, and Stockmix,
 *   which never sees the key, can't claim a card either.
 *
 *   A sender can also say who the card is for, so a link that leaks is useless to whoever finds it:
 *     - `onlyFor`, a wallet: the shares can go to that address and nowhere else, whoever submits the claim.
 *     - `guard`, a second key that must sign the same claim. Stockmix's key is the guard of a card sent to an email
 *       address, and signs only for the account that has verified it. The guard can't claim without the link.
 *
 *   Until a card is claimed its shares can go to two places only: the recipient, or back to the sender through
 *   `takeBack`, which needs nobody's help. There is no owner, fee, pause or expiry.
 *
 * @dev Everything here is public. The app keeps names and messages off-chain.
 */
contract MandateCards is ERC721, EIP712, ReentrancyGuard {
    using SafeERC20 for IERC20;

    bytes32 public constant CLAIM_TYPEHASH = keccak256("Claim(address link,address recipient)");
    uint256 public constant MAX_DETAILS = 4;
    uint256 public constant DESIGNS = 6;
    /// @dev Bytes, not characters: enough for the app's 20 and 30 character limits in any script.
    uint256 public constant MAX_NAME_BYTES = 80;
    uint256 public constant MAX_VALUE_BYTES = 120;

    enum Status { None, Ready, Claimed, TakenBack }

    struct Detail {
        string name;
        string value;
    }

    struct NewCard {
        string indexId;
        uint256 usdcIn;
        /// Reverts if fewer shares would go into the card.
        uint256 minShares;
        /// Address of a key made for this card. Each can be used once, ever.
        address link;
        /// The only wallet that may receive the card, or zero for whoever holds the link.
        address onlyFor;
        /// A second signer every claim needs, or zero for none.
        address guard;
        uint8 design;
        Detail[] details;
    }

    struct Card {
        address sender;
        uint8 design;
        Status status;
        address onlyFor;
        address guard;
        address recipient;
        MandateVault vault;
        uint256 shares;
        /// What the sender paid, in USDC units. The shares' value moves with the index.
        uint256 paid;
    }

    MandateFactory public immutable factory;
    IERC20 public immutable usdc;

    mapping(address link => Card) private _cards;
    mapping(address link => Detail[]) private _details;

    /// @dev For each design: the background, then five shades from dark to light, as RGB.
    bytes private constant PALETTE =
        hex"b5262d5f0c128d1a21e5484dff8d80ffcabd"
        hex"1c39c90c1a6b2346e85c84ff9dbbffdbe6ff"
        hex"ffbe2e9c3d00e06a00ff9a24ffd566fff1c4"
        hex"0c5c40052f21168a5b54c488a6e6b1e6fad3"
        hex"5227b5270d667140e8a07bffcbb3fff0e8ff"
        hex"15171c2c313b545c6d8892a6bfc7d5eef1f6";

    event CardCreated(address indexed link, address indexed sender, address indexed vault, uint256 shares, uint256 paid);
    event CardClaimed(address indexed link, address indexed recipient);
    event CardTakenBack(address indexed link);

    error UnknownIndex(string indexId);
    error LinkUsed();
    error InvalidCard();
    error NotReady();
    error NotSender();
    error NotForYou();
    error InvalidClaim();

    constructor(MandateFactory factory_) ERC721("Stockmix Cards", "CARD") EIP712("MandateCards", "1") {
        factory = factory_;
        usdc = factory_.usdc();
    }

    // ---------------------------------------------------------------- views

    function cardOf(address link) external view returns (Card memory card, Detail[] memory details) {
        return (_cards[link], _details[link]);
    }

    /// @notice The EIP-712 digest the link's key signs to send the card to `recipient`.
    function claimDigest(address link, address recipient) public view returns (bytes32) {
        return _hashTypedDataV4(keccak256(abi.encode(CLAIM_TYPEHASH, link, recipient)));
    }

    function tokenIdOf(address link) public pure returns (uint256) {
        return uint160(link);
    }

    // ---------------------------------------------------------------- create, claim, take back

    /**
     * @notice Buys `usdcIn` of the index and puts the shares in a card. Only vaults the factory created are
     *         accepted, so a card can't hold a made-up token. The vault's creator fee applies as for any purchase.
     */
    function create(NewCard calldata input) external nonReentrant returns (uint256 shares) {
        address vault = factory.vaultOf(keccak256(bytes(input.indexId)));
        if (vault == address(0)) revert UnknownIndex(input.indexId);
        if (_cards[input.link].status != Status.None) revert LinkUsed();
        if (
            input.link == address(0) || input.guard == input.link || input.design >= DESIGNS ||
            input.details.length > MAX_DETAILS
        ) revert InvalidCard();
        for (uint256 i; i < input.details.length; ++i) {
            uint256 name = bytes(input.details[i].name).length;
            uint256 value = bytes(input.details[i].value).length;
            if (name == 0 || name > MAX_NAME_BYTES || value == 0 || value > MAX_VALUE_BYTES) revert InvalidCard();
            _details[input.link].push(input.details[i]);
        }

        usdc.safeTransferFrom(msg.sender, address(this), input.usdcIn);
        usdc.forceApprove(vault, input.usdcIn);
        shares = MandateVault(vault).deposit(input.usdcIn, input.minShares);
        _cards[input.link] = Card({
            sender: msg.sender, design: input.design, status: Status.Ready, onlyFor: input.onlyFor, guard: input.guard,
            recipient: address(0), vault: MandateVault(vault), shares: shares, paid: input.usdcIn
        });
        emit CardCreated(input.link, msg.sender, vault, shares, input.usdcIn);
    }

    /**
     * @notice Sends the card's shares and its keepsake to `recipient`. Anyone may submit it and pay the gas.
     * @param signature The link key's signature over `claimDigest(link, recipient)`. The wallet a card is for may
     *        leave it empty when it submits the claim itself, so it can claim even if the link is lost.
     * @param guardSignature The guard's signature over the same digest, empty when the card has no guard.
     */
    function claim(address link, address recipient, bytes calldata signature, bytes calldata guardSignature)
        external nonReentrant
    {
        Card storage card = _cards[link];
        if (card.status != Status.Ready) revert NotReady();
        if (card.onlyFor != address(0) && recipient != card.onlyFor) revert NotForYou();
        bytes32 digest = claimDigest(link, recipient);
        if (msg.sender != card.onlyFor && !_signed(link, digest, signature)) revert InvalidClaim();
        if (card.guard != address(0) && !_signed(card.guard, digest, guardSignature)) revert InvalidClaim();

        card.status = Status.Claimed;
        card.recipient = recipient;
        _mint(recipient, tokenIdOf(link));
        IERC20(address(card.vault)).safeTransfer(recipient, card.shares);
        emit CardClaimed(link, recipient);
    }

    function _signed(address by, bytes32 digest, bytes calldata signature) private pure returns (bool) {
        (address signer, ECDSA.RecoverError failure,) = ECDSA.tryRecover(digest, signature);
        return failure == ECDSA.RecoverError.NoError && signer == by;
    }

    /// @notice Returns an unclaimed card's shares to its sender. The link stops working for good.
    function takeBack(address link) external nonReentrant {
        Card storage card = _cards[link];
        if (card.status != Status.Ready) revert NotReady();
        if (msg.sender != card.sender) revert NotSender();

        card.status = Status.TakenBack;
        IERC20(address(card.vault)).safeTransfer(card.sender, card.shares);
        emit CardTakenBack(link);
    }

    // ---------------------------------------------------------------- keepsake

    /// @notice Metadata and artwork, built entirely on-chain. The details and the index name are written by users,
    ///         so they are escaped here and kept out of the image.
    function tokenURI(uint256 tokenId) public view override returns (string memory) {
        _requireOwned(tokenId);
        address link = address(uint160(tokenId));
        Card storage card = _cards[link];
        string memory index = Strings.escapeJSON(card.vault.name());

        string memory traits = string.concat('{"trait_type":"Index","value":"', index, '"}');
        Detail[] storage details = _details[link];
        for (uint256 i; i < details.length; ++i) {
            traits = string.concat(
                traits, ',{"trait_type":"', Strings.escapeJSON(details[i].name), '","value":"', Strings.escapeJSON(details[i].value), '"}'
            );
        }
        return string.concat("data:application/json;base64,", Base64.encode(bytes(string.concat(
            '{"name":"Stockmix card","description":"A gift card that held shares of ', index,
            '. The shares went to the person who claimed it.","image":"data:image/svg+xml;base64,',
            Base64.encode(bytes(_art(card))), '","attributes":[', traits, "]}"
        ))));
    }

    /// @dev One band per holding, as tall as its target weight, so every index draws its own card.
    function _art(Card storage card) private view returns (string memory svg) {
        uint16[] memory weights = card.vault.targetBps();
        svg = string.concat(
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 500 700"><rect width="500" height="700" fill="',
            _color(card.design, 0), '"/><rect width="500" height="450" fill="', _color(card.design, 5), '"/>'
        );
        uint256 y;
        for (uint256 i; i < weights.length; ++i) {
            uint256 end = y + uint256(weights[i]) * 450 / 10_000;
            svg = string.concat(
                svg, '<rect y="', Strings.toString(y), '" width="500" height="', Strings.toString(end - y),
                '" fill="', _color(card.design, 1 + i % 4), '"/>'
            );
            y = end;
        }
        return string.concat(svg, "</svg>");
    }

    function _color(uint256 design, uint256 shade) private pure returns (string memory) {
        bytes memory palette = PALETTE;
        bytes16 digits = "0123456789abcdef";
        bytes memory out = new bytes(7);
        out[0] = "#";
        for (uint256 i; i < 3; ++i) {
            uint8 channel = uint8(palette[(design * 6 + shade) * 3 + i]);
            out[1 + i * 2] = digits[channel >> 4];
            out[2 + i * 2] = digits[channel & 15];
        }
        return string(out);
    }
}
