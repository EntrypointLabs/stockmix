// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IERC20Metadata} from "@openzeppelin/contracts/token/ERC20/extensions/IERC20Metadata.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IPriceOracle, ISwapVenue} from "./Interfaces.sol";

/**
 * @title MandateVault
 * @notice One published Mandate index. Holders deposit USDC and receive index shares; the vault buys the
 *         basket at its locked target weights. Its rules are fixed at deployment and make three promises true:
 *
 *   1. The creator never has custody. No function sends assets to the creator; the creator is paid only in
 *      index shares taken from each deposit (the entry fee), which they redeem like anyone else.
 *   2. Any holder can redeem at any time. `redeem` pays out a pro-rata slice of every holding plus USDC
 *      ("in kind"). It needs no oracle or swap, so neither can block it, and nobody can pause it.
 *   3. The basket can never change. The token list and target weights have no setter. The only trade the
 *      vault can make on its own is `rebalance`, which sells the part of a holding above the weight cap
 *      for USDC through the swap venue fixed at deployment. Proceeds stay in the vault as cash.
 *
 * The rules mirror `checkMandate` in src/lib/engine.ts: a holding breaches when its weight exceeds
 * `maxWeight + tolerance`; the trim sells it back to exactly `maxWeight`; if `autoTrim` is off, or the trim
 * would trade more than `maxAutoTrade` of the index, only the creator may approve it.
 */
contract MandateVault is ERC20, ReentrancyGuard {
    using SafeERC20 for IERC20;

    uint256 public constant BPS = 10_000;
    uint256 public constant MAX_HOLDINGS = 20;
    uint256 public constant MAX_FEE_BPS = 500;
    /// @notice Worst price a trim accepts relative to the oracle, so a bad venue quote can't drain value.
    uint256 public constant MAX_SLIPPAGE_BPS = 100;
    /// @notice NAV per share at launch, in 18-decimal USD (matches LAUNCH_PRICE = 100 in index-model.ts).
    uint256 public constant LAUNCH_PRICE = 100e18;

    struct Rules {
        uint16 maxWeightBps;
        uint16 toleranceBps;
        uint16 cashFloorBps;
        uint16 maxAutoTradeBps;
        uint16 feeBps;
        bool autoTrim;
    }

    struct Params {
        string name;
        string symbol;
        address creator;
        IERC20 usdc;
        IPriceOracle oracle;
        ISwapVenue venue;
        address[] tokens;
        uint16[] targetBps;
        Rules rules;
    }

    IERC20 public immutable usdc;
    IPriceOracle public immutable oracle;
    ISwapVenue public immutable venue;
    address public immutable creator;
    uint256 public immutable maxWeightBps;
    uint256 public immutable toleranceBps;
    uint256 public immutable cashFloorBps;
    uint256 public immutable maxAutoTradeBps;
    uint256 public immutable feeBps;
    bool public immutable autoTrim;
    uint256 private immutable usdcScale;

    // Written once in the constructor. There is deliberately no function that changes them.
    address[] private _tokens;
    uint16[] private _targetBps;

    event Deposited(address indexed account, uint256 usdcIn, uint256 shares, uint256 navBefore);
    event Redeemed(address indexed account, uint256 shares, uint256 usdcOut);
    event Trimmed(address indexed token, uint256 amountSold, uint256 usdcReceived, uint256 weightBefore);
    event Rebalanced(address indexed caller, uint256 turnoverBps, bool approvedByCreator);
    event FeePaid(address indexed account, uint256 shares);

    error InvalidRules();
    error ZeroAmount();
    error TooFewShares(uint256 shares, uint256 minShares);
    error NothingToTrim();
    error NeedsCreatorApproval();
    error MissingPrice(address token);

    constructor(Params memory p) ERC20(p.name, p.symbol) {
        Rules memory r = p.rules;
        uint256 n = p.tokens.length;
        if (
            n == 0 || n > MAX_HOLDINGS || n != p.targetBps.length || p.creator == address(0) ||
            address(p.usdc) == address(0) || address(p.oracle) == address(0) || address(p.venue) == address(0) ||
            r.maxWeightBps == 0 || r.maxWeightBps > BPS || r.feeBps > MAX_FEE_BPS || r.maxAutoTradeBps > BPS ||
            (r.autoTrim && r.maxAutoTradeBps == 0)
        ) revert InvalidRules();

        uint256 invested;
        for (uint256 i; i < n; ++i) {
            address token = p.tokens[i];
            if (token == address(0) || token == address(p.usdc) || p.targetBps[i] == 0 || p.targetBps[i] > r.maxWeightBps) {
                revert InvalidRules();
            }
            for (uint256 j; j < i; ++j) if (p.tokens[j] == token) revert InvalidRules();
            invested += p.targetBps[i];
        }
        // Whatever is not invested is the cash target, which must cover the cash floor.
        if (invested > BPS || BPS - invested < r.cashFloorBps) revert InvalidRules();

        usdc = p.usdc;
        oracle = p.oracle;
        venue = p.venue;
        creator = p.creator;
        maxWeightBps = r.maxWeightBps;
        toleranceBps = r.toleranceBps;
        cashFloorBps = r.cashFloorBps;
        maxAutoTradeBps = r.maxAutoTradeBps;
        feeBps = r.feeBps;
        autoTrim = r.autoTrim;
        usdcScale = 10 ** (18 - IERC20Metadata(address(p.usdc)).decimals());
        _tokens = p.tokens;
        _targetBps = p.targetBps;
    }

    // ---------------------------------------------------------------- views

    function tokens() external view returns (address[] memory) {
        return _tokens;
    }

    function targetBps() external view returns (uint16[] memory) {
        return _targetBps;
    }

    /// @notice USD value of one holding, 18 decimals.
    function valueOf(uint256 i) public view returns (uint256) {
        address token = _tokens[i];
        uint256 price = oracle.priceOf(token);
        if (price == 0) revert MissingPrice(token);
        return IERC20(token).balanceOf(address(this)) * price / 1e18;
    }

    function cashValue() public view returns (uint256) {
        return usdc.balanceOf(address(this)) * usdcScale;
    }

    /// @notice Net asset value of the whole vault in 18-decimal USD, and each holding's value.
    function nav() public view returns (uint256 total, uint256[] memory values) {
        values = new uint256[](_tokens.length);
        total = cashValue();
        for (uint256 i; i < _tokens.length; ++i) {
            values[i] = valueOf(i);
            total += values[i];
        }
    }

    /// @notice NAV per share in 18-decimal USD.
    function sharePrice() external view returns (uint256) {
        (uint256 total,) = nav();
        uint256 supply = totalSupply();
        return supply == 0 ? LAUNCH_PRICE : total * 1e18 / supply;
    }

    /// @notice Each holding's weight in basis points of NAV.
    function weightsBps() external view returns (uint256[] memory weights, uint256 cashBps) {
        (uint256 total, uint256[] memory values) = nav();
        weights = new uint256[](values.length);
        if (total == 0) return (weights, 0);
        for (uint256 i; i < values.length; ++i) weights[i] = values[i] * BPS / total;
        cashBps = cashValue() * BPS / total;
    }

    // ---------------------------------------------------------------- deposit and redeem

    /**
     * @notice Buys the basket at its target weights with `usdcIn` and mints shares for the value added.
     *         Shares are priced on value actually added, so swap costs fall on the depositor, not on holders.
     *         The creator's fee is `feeBps` of the shares minted, sent to the creator; the creator's own deposits
     *         pay none. It is fixed at deployment, so a buyer never pays more than the vault shows.
     * @param minShares Reverts if the depositor would receive fewer shares, after the fee (protects against
     *        price moves and donations).
     */
    function deposit(uint256 usdcIn, uint256 minShares) external nonReentrant returns (uint256 shares) {
        if (usdcIn == 0) revert ZeroAmount();
        (uint256 before,) = nav();
        uint256 supply = totalSupply();

        usdc.safeTransferFrom(msg.sender, address(this), usdcIn);
        for (uint256 i; i < _tokens.length; ++i) {
            uint256 spend = usdcIn * _targetBps[i] / BPS;
            if (spend == 0) continue;
            usdc.forceApprove(address(venue), spend);
            uint256 expected = spend * usdcScale * 1e18 / oracle.priceOf(_tokens[i]);
            venue.swap(address(usdc), _tokens[i], spend, expected * (BPS - MAX_SLIPPAGE_BPS) / BPS);
        }

        (uint256 afterNav,) = nav();
        uint256 added = afterNav - before;
        shares = supply == 0 ? added * 1e18 / LAUNCH_PRICE : added * supply / before;
        uint256 feeShares = msg.sender == creator ? 0 : shares * feeBps / BPS;
        shares -= feeShares;
        if (shares == 0 || shares < minShares) revert TooFewShares(shares, minShares);
        _mint(msg.sender, shares);
        if (feeShares > 0) {
            _mint(creator, feeShares);
            emit FeePaid(msg.sender, feeShares);
        }
        emit Deposited(msg.sender, usdcIn, shares, before);
    }

    /**
     * @notice Burns `shares` and sends the caller the same fraction of every holding and of the cash.
     *         Works at any time, for any holder, with no oracle or swap involved.
     */
    function redeem(uint256 shares) external nonReentrant returns (uint256[] memory amounts, uint256 usdcOut) {
        if (shares == 0) revert ZeroAmount();
        uint256 supply = totalSupply();
        _burn(msg.sender, shares);

        amounts = new uint256[](_tokens.length);
        for (uint256 i; i < _tokens.length; ++i) {
            IERC20 token = IERC20(_tokens[i]);
            amounts[i] = token.balanceOf(address(this)) * shares / supply;
            if (amounts[i] > 0) token.safeTransfer(msg.sender, amounts[i]);
        }
        usdcOut = usdc.balanceOf(address(this)) * shares / supply;
        if (usdcOut > 0) usdc.safeTransfer(msg.sender, usdcOut);
        emit Redeemed(msg.sender, shares, usdcOut);
    }

    // ---------------------------------------------------------------- rebalance

    /// @notice What `rebalance` would do now: which holdings breach, how much of each to sell, and the
    ///         turnover in basis points of NAV. `allowed` says whether anyone may run it without the creator.
    function proposal()
        public
        view
        returns (uint256[] memory sell, uint256 turnoverBps, bool anyBreach, bool allowed)
    {
        (uint256 total, uint256[] memory values) = nav();
        sell = new uint256[](_tokens.length);
        if (total == 0) return (sell, 0, false, false);
        uint256 cap = total * maxWeightBps / BPS;
        uint256 breachLine = total * (maxWeightBps + toleranceBps) / BPS;
        uint256 excessUsd;
        for (uint256 i; i < values.length; ++i) {
            if (values[i] <= breachLine) continue;
            anyBreach = true;
            uint256 excess = values[i] - cap;
            excessUsd += excess;
            // Round the sale down so a holding is never taken below the cap.
            sell[i] = excess * 1e18 / oracle.priceOf(_tokens[i]);
        }
        turnoverBps = excessUsd * BPS / total;
        allowed = anyBreach && autoTrim && turnoverBps <= maxAutoTradeBps;
    }

    /**
     * @notice Trims every holding above `maxWeight + tolerance` back to `maxWeight`, selling the excess for
     *         USDC. Anyone may call it when the published rules allow an automatic trim; otherwise only the
     *         creator may, which is the creator's approval. Reverts if nothing breaches.
     */
    function rebalance() external nonReentrant {
        (uint256[] memory sell, uint256 turnoverBps, bool anyBreach, bool allowed) = proposal();
        if (!anyBreach) revert NothingToTrim();
        bool byCreator = msg.sender == creator;
        if (!allowed && !byCreator) revert NeedsCreatorApproval();

        for (uint256 i; i < sell.length; ++i) {
            if (sell[i] == 0) continue;
            address token = _tokens[i];
            uint256 weightBefore = valueOf(i) * BPS / _navOnly();
            uint256 expected = sell[i] * oracle.priceOf(token) / 1e18 / usdcScale;
            IERC20(token).forceApprove(address(venue), sell[i]);
            uint256 received = venue.swap(token, address(usdc), sell[i], expected * (BPS - MAX_SLIPPAGE_BPS) / BPS);
            emit Trimmed(token, sell[i], received, weightBefore);
        }
        emit Rebalanced(msg.sender, turnoverBps, byCreator && !allowed);
    }

    function _navOnly() private view returns (uint256 total) {
        (total,) = nav();
    }
}
