// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IERC20Metadata} from "@openzeppelin/contracts/token/ERC20/extensions/IERC20Metadata.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {SafeCast} from "@openzeppelin/contracts/utils/math/SafeCast.sol";
import {IHooks} from "@uniswap/v4-core/src/interfaces/IHooks.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {Hooks} from "@uniswap/v4-core/src/libraries/Hooks.sol";
import {BeforeSwapDelta, toBeforeSwapDelta} from "@uniswap/v4-core/src/types/BeforeSwapDelta.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {PoolId} from "@uniswap/v4-core/src/types/PoolId.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {ModifyLiquidityParams, SwapParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";
import {IPriceOracle, ISwapVenue} from "./Interfaces.sol";
import {MandateFactory} from "./MandateFactory.sol";
import {MandateVault} from "./MandateVault.sol";

/**
 * @title MandatePools
 * @notice A Uniswap v4 hook that lets index shares trade against USDC with nobody's liquidity in the pool. The
 *         index's own vault fills every swap: a buy deposits the USDC and hands over the new shares, a sell redeems
 *         the shares and sells the stocks inside for USDC. One contract serves every vault its factory published.
 *
 *   1. It keeps nothing. Each swap turns all it takes into what it pays, and there is no owner or setter.
 *   2. It adds no trust to a vault. It uses the same `deposit` and `redeem` as anyone, so the creator's fee on
 *      buys still applies, and holders can always redeem in kind without it.
 *   3. Only real indexes get a pool. `open` is the only way to create one, and looks the vault up in the factory.
 *
 * @dev The hook takes the trader's tokens from the PoolManager during the swap, so a router must settle the input
 *      before swapping (Universal Router: SETTLE, SWAP_EXACT_IN_SINGLE, TAKE_ALL). Uniswap's own wrapper hooks have
 *      the same requirement. Swaps are exact-input only: what a basket trade returns is known only once it's done.
 */
contract MandatePools {
    using SafeERC20 for IERC20;

    uint256 private constant BPS = 10_000;
    /// @notice Worst price a sale accepts for each stock relative to the oracle, the limit vaults use for trades.
    uint256 public constant MAX_SLIPPAGE_BPS = 100;
    uint160 public constant FLAGS = Hooks.BEFORE_INITIALIZE_FLAG | Hooks.BEFORE_ADD_LIQUIDITY_FLAG
        | Hooks.BEFORE_SWAP_FLAG | Hooks.BEFORE_SWAP_RETURNS_DELTA_FLAG;

    IPoolManager public immutable poolManager;
    MandateFactory public immutable factory;
    IERC20 public immutable usdc;
    uint256 private immutable usdcScale;

    mapping(address vault => bool) public isOpen;

    event PoolOpened(string indexId, address indexed vault, PoolId indexed id);
    /// @notice The amounts of a swap from the trader's side. The PoolManager's own event shows zeros for these pools.
    event HookSwap(
        PoolId indexed id, address indexed sender, int128 amount0, int128 amount1, uint128 hookLPfeeAmount0, uint128 hookLPfeeAmount1
    );

    error WrongHookAddress();
    error UnknownIndex(string indexId);
    error AlreadyOpen(string indexId);
    error UnknownPool();
    error NotPoolManager();
    error UseOpen();
    error LiquidityNotAllowed();
    error ExactOutputNotSupported();
    error MissingPrice(address token);

    constructor(IPoolManager poolManager_, MandateFactory factory_) {
        if (uint160(address(this)) & Hooks.ALL_HOOK_MASK != FLAGS) revert WrongHookAddress();
        poolManager = poolManager_;
        factory = factory_;
        usdc = factory_.usdc();
        usdcScale = 10 ** (18 - IERC20Metadata(address(factory_.usdc())).decimals());
    }

    // ---------------------------------------------------------------- pools

    /// @notice Opens the Uniswap pool for a published index. Anyone may; it costs only gas.
    function open(string calldata indexId) external returns (PoolKey memory key) {
        address vault = factory.vaultOf(keccak256(bytes(indexId)));
        if (vault == address(0)) revert UnknownIndex(indexId);
        if (isOpen[vault]) revert AlreadyOpen(indexId);
        key = keyOf(vault);
        isOpen[vault] = true;
        poolManager.initialize(key, _startPrice(MandateVault(vault)));
        emit PoolOpened(indexId, vault, key.toId());
    }

    function keyOf(address vault) public view returns (PoolKey memory) {
        bool usdcFirst = address(usdc) < vault;
        return PoolKey({
            currency0: Currency.wrap(usdcFirst ? address(usdc) : vault),
            currency1: Currency.wrap(usdcFirst ? vault : address(usdc)),
            fee: 0,
            tickSpacing: 60,
            hooks: IHooks(address(this))
        });
    }

    /// @dev The share price when the pool opens. It only labels the pool: swaps are filled by the vault, so the
    ///      PoolManager never moves it.
    function _startPrice(MandateVault vault) private view returns (uint160) {
        uint256 usdPerShare = vault.sharePrice();
        uint256 one = 1e18 * usdcScale;
        uint256 ratio = address(usdc) < address(vault)
            ? Math.mulDiv(one, 1 << 192, usdPerShare)
            : Math.mulDiv(usdPerShare, 1 << 192, one);
        return SafeCast.toUint160(Math.sqrt(ratio));
    }

    // ---------------------------------------------------------------- quotes

    /**
     * @notice What a swap would return at current oracle prices, before the venue's own costs.
     * @dev Uniswap's URC-4 signature. `V4Quoter` can't price these pools, because it swaps without settling first.
     */
    function getIndicativeQuote(PoolKey calldata key, bool zeroForOne, int256 amountSpecified, bytes calldata)
        external
        view
        returns (uint256)
    {
        if (amountSpecified > 0) revert ExactOutputNotSupported();
        (MandateVault vault, bool buying) = _side(key, zeroForOne);
        if (address(key.hooks) != address(this) || !isOpen[address(vault)]) revert UnknownPool();
        uint256 amountIn = uint256(-amountSpecified);
        uint256 supply = vault.totalSupply();
        (uint256 nav,) = vault.nav();
        if (!buying) return supply == 0 ? 0 : amountIn * nav / supply / usdcScale;

        uint256 value = amountIn * usdcScale;
        uint256 shares = supply == 0 ? value * 1e18 / vault.LAUNCH_PRICE() : value * supply / nav;
        return shares - shares * vault.feeBps() / BPS;
    }

    // ---------------------------------------------------------------- hook callbacks

    /// @dev The PoolManager skips this when the hook itself opens a pool, so it only ever sees strangers.
    function beforeInitialize(address, PoolKey calldata, uint160) external pure returns (bytes4) {
        revert UseOpen();
    }

    function beforeAddLiquidity(address, PoolKey calldata, ModifyLiquidityParams calldata, bytes calldata)
        external
        pure
        returns (bytes4)
    {
        revert LiquidityNotAllowed();
    }

    function beforeSwap(address sender, PoolKey calldata key, SwapParams calldata params, bytes calldata)
        external
        returns (bytes4, BeforeSwapDelta, uint24)
    {
        if (msg.sender != address(poolManager)) revert NotPoolManager();
        if (params.amountSpecified >= 0) revert ExactOutputNotSupported();
        uint256 amountIn = uint256(-params.amountSpecified);
        uint256 amountOut = _fill(key, params.zeroForOne, amountIn);
        int128 paid = SafeCast.toInt128(SafeCast.toInt256(amountIn));
        int128 received = SafeCast.toInt128(SafeCast.toInt256(amountOut));
        _report(key.toId(), sender, params.zeroForOne, paid, received);
        return (IHooks.beforeSwap.selector, toBeforeSwapDelta(paid, -received), 0);
    }

    /// @dev Takes the input from the PoolManager, trades it with the vault and settles the output.
    function _fill(PoolKey calldata key, bool zeroForOne, uint256 amountIn) private returns (uint256 amountOut) {
        (Currency input, Currency output) = zeroForOne ? (key.currency0, key.currency1) : (key.currency1, key.currency0);
        (MandateVault vault, bool buying) = _side(key, zeroForOne);
        poolManager.take(input, address(this), amountIn);
        amountOut = buying ? _buy(vault, amountIn) : _sell(vault, amountIn);
        poolManager.sync(output);
        IERC20(Currency.unwrap(output)).safeTransfer(address(poolManager), amountOut);
        poolManager.settle();
    }

    function _report(PoolId id, address sender, bool zeroForOne, int128 paid, int128 received) private {
        (int128 amount0, int128 amount1) = zeroForOne ? (-paid, received) : (received, -paid);
        emit HookSwap(id, sender, amount0, amount1, 0, 0);
    }

    function _side(PoolKey calldata key, bool zeroForOne) private view returns (MandateVault vault, bool buying) {
        bool usdcFirst = Currency.unwrap(key.currency0) == address(usdc);
        return (MandateVault(Currency.unwrap(usdcFirst ? key.currency1 : key.currency0)), usdcFirst == zeroForOne);
    }

    function _buy(MandateVault vault, uint256 usdcIn) private returns (uint256 shares) {
        usdc.forceApprove(address(vault), usdcIn);
        return vault.deposit(usdcIn, 0);
    }

    function _sell(MandateVault vault, uint256 shares) private returns (uint256) {
        uint256 before = usdc.balanceOf(address(this));
        (uint256[] memory amounts,) = vault.redeem(shares);
        address[] memory tokens = vault.tokens();
        IPriceOracle oracle = vault.oracle();
        ISwapVenue venue = vault.venue();
        for (uint256 i; i < tokens.length; ++i) {
            if (amounts[i] == 0) continue;
            uint256 price = oracle.priceOf(tokens[i]);
            if (price == 0) revert MissingPrice(tokens[i]);
            uint256 expected = amounts[i] * price / 1e18 / usdcScale;
            IERC20(tokens[i]).forceApprove(address(venue), amounts[i]);
            venue.swap(tokens[i], address(usdc), amounts[i], expected * (BPS - MAX_SLIPPAGE_BPS) / BPS);
        }
        return usdc.balanceOf(address(this)) - before;
    }
}
