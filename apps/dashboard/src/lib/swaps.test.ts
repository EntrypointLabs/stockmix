import { encodeAbiParameters, encodeEventTopics, erc20Abi, type Address, type Log } from "viem";
import { expect, test } from "vitest";
import { ROUTER, USDC } from "./network";
import { fitsLeg, readFill, splitBuy, splitSell, type Leg } from "./swaps";

const wallet: Address = "0x1111111111111111111111111111111111111111";
const creator: Address = "0x2222222222222222222222222222222222222222";
const maker: Address = "0x3333333333333333333333333333333333333333";
const stock: Address = "0x4444444444444444444444444444444444444444";

const transfer = (token: Address, from: Address, to: Address, value: number) => ({
  address: token, topics: encodeEventTopics({ abi: erc20Abi, eventName: "Transfer", args: { from, to } }),
  data: encodeAbiParameters([{ type: "uint256" }], [BigInt(value)]),
}) as unknown as Log;
const routed = { address: ROUTER, topics: [], data: "0x" } as unknown as Log;
const buyLogs = [transfer(USDC, wallet, creator, 50_000), transfer(USDC, wallet, maker, 10_000_000), transfer(stock, maker, wallet, 4_000_000), routed];
const read = (side: "buy" | "sell", logs: Log[], feeReceiver: Address | null = creator) =>
  readFill({ side, wallet, token: stock, router: ROUTER, feeReceiver, logs });

test("a buy is split by weight, with the creator fee on top and the cash part left alone", () => {
  const parts = splitBuy(10_000, [0.5, 0.3], 50);
  expect(parts.map((part) => Number(part.amountIn))).toEqual([50_000_000, 30_000_000]);
  expect(parts.map((part) => Number(part.fee))).toEqual([250_000, 150_000]);
});

test("selling everything leaves no dust, and a part never sells more than is held", () => {
  expect(splitSell([BigInt(7), BigInt(123_456_789)], 1)).toEqual([BigInt(7), BigInt(123_456_789)]);
  expect(splitSell([BigInt(100_000_001)], 0.5)).toEqual([BigInt(50_000_000)]);
});

test("a fill is read from what left and entered the wallet", () => {
  expect(read("buy", buyLogs)).toEqual({ usdc: BigInt(10_000_000), fee: BigInt(50_000), stock: BigInt(4_000_000) });
  expect(read("sell", [transfer(stock, wallet, maker, 4_000_000), transfer(USDC, maker, wallet, 9_900_000), routed]))
    .toEqual({ usdc: BigInt(9_900_000), fee: BigInt(0), stock: BigInt(4_000_000) });
});

test("transactions that aren't the trade are refused", () => {
  expect(read("buy", buyLogs.slice(0, 3))).toBeNull();
  expect(read("sell", buyLogs)).toBeNull();
  expect(read("buy", [transfer(USDC, maker, creator, 10_000_000), transfer(stock, creator, maker, 5), routed])).toBeNull();
});

test("a swap made elsewhere can't stand in for the planned one", () => {
  const leg: Leg = { symbol: "A", token: stock, amountIn: "10000000", fee: "50000", price: 250, quoted: "4000000" };
  expect(fitsLeg("buy", leg, read("buy", buyLogs)!)).toBe(true);
  expect(fitsLeg("buy", leg, read("buy", buyLogs, null)!)).toBe(false);
  expect(fitsLeg("buy", leg, { usdc: BigInt(10_000), fee: BigInt(50_000), stock: BigInt(4_000) })).toBe(false);
});
