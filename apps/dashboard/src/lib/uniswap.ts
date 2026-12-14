import { encodeAbiParameters, encodePacked, parseAbi, parseAbiParameters, type Address, type Hex } from "viem";

/* Uniswap v4 on Base Sepolia, from https://docs.uniswap.org/contracts/v4/deployments */
export const UNIVERSAL_ROUTER: Address = "0x492E6456D9528771018DeB9E87ef7750EF184104";
export const PERMIT2: Address = "0x000000000022D473030F116dDEE9F6B43aC78BA3";

export const permit2Abi = parseAbi([
  "function allowance(address owner, address token, address spender) view returns (uint160 amount, uint48 expiration, uint48 nonce)",
]);
const routerAbi = parseAbi(["function execute(bytes commands, bytes[] inputs, uint256 deadline) payable"]);

const COMMAND = { permit2Permit: 0x0a, v4Swap: 0x10 };
const ACTION = { swapExactInSingle: 0x06, settle: 0x0b, takeAll: 0x0f };

export type PoolKey = { currency0: Address; currency1: Address; fee: number; tickSpacing: number; hooks: Address };
/** Lets the router take `amount` of `token` once, until `expiration` (seconds). */
export type RouterPermit = { token: Address; amount: bigint; expiration: number; nonce: number };

const permitMessage = (permit: RouterPermit) => ({ details: permit, spender: UNIVERSAL_ROUTER, sigDeadline: BigInt(permit.expiration) });

export function permitTypedData(chainId: number, permit: RouterPermit) {
  return {
    domain: { name: "Permit2", chainId, verifyingContract: PERMIT2 },
    types: {
      PermitSingle: [{ name: "details", type: "PermitDetails" }, { name: "spender", type: "address" }, { name: "sigDeadline", type: "uint256" }],
      PermitDetails: [
        { name: "token", type: "address" }, { name: "amount", type: "uint160" },
        { name: "expiration", type: "uint48" }, { name: "nonce", type: "uint48" },
      ],
    },
    primaryType: "PermitSingle",
    message: permitMessage(permit),
  } as const;
}

/**
 * The router call that sells index shares for USDC. It pays the shares in before swapping, because the pool holds
 * none of its own and the index's vault needs them to fill the sale.
 */
export function sellCall({ key, zeroForOne, amount, minOut, usdc, permit, signature }: {
  key: PoolKey; zeroForOne: boolean; amount: bigint; minOut: bigint; usdc: Address; permit: RouterPermit; signature: Hex;
}) {
  const swap = encodeAbiParameters(parseAbiParameters("bytes, bytes[]"), [
    encodePacked(["uint8", "uint8", "uint8"], [ACTION.settle, ACTION.swapExactInSingle, ACTION.takeAll]),
    [
      encodeAbiParameters(parseAbiParameters("address, uint256, bool"), [permit.token, amount, true]),
      encodeAbiParameters(parseAbiParameters([
        "Swap swap",
        "struct Swap { PoolKey poolKey; bool zeroForOne; uint128 amountIn; uint128 amountOutMinimum; bytes hookData; }",
        "struct PoolKey { address currency0; address currency1; uint24 fee; int24 tickSpacing; address hooks; }",
      ]), [{ poolKey: key, zeroForOne, amountIn: amount, amountOutMinimum: minOut, hookData: "0x" }]),
      encodeAbiParameters(parseAbiParameters("address, uint256"), [usdc, minOut]),
    ],
  ]);
  const allow = encodeAbiParameters(parseAbiParameters([
    "PermitSingle permit, bytes signature",
    "struct PermitSingle { PermitDetails details; address spender; uint256 sigDeadline; }",
    "struct PermitDetails { address token; uint160 amount; uint48 expiration; uint48 nonce; }",
  ]), [permitMessage(permit), signature]);
  return {
    address: UNIVERSAL_ROUTER, abi: routerAbi, functionName: "execute",
    args: [encodePacked(["uint8", "uint8"], [COMMAND.permit2Permit, COMMAND.v4Swap]), [allow, swap], BigInt(permit.expiration)],
  } as const;
}
