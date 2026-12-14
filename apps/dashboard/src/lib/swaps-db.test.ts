import { randomUUID } from "node:crypto";
import { beforeEach, expect, it, vi } from "vitest";

vi.hoisted(() => { process.env.MANDATE_DEMO_DB = ":memory:"; });

import type { Address, Hex } from "viem";
import { db, getAccount, publication, publishIndex, readDesk, readPublicIndex, signIn } from "./desk-db";
import snapshot from "./stocks.snapshot.json";
import type { Leg } from "./swaps";
import {
  clampLots, committedCents, dropLeg, feeTerms, holdLeg, investedCents, lotsOf, readSwap, reconcileLots, recordSent, requireOpenLeg, settleFill, startSwap, swapOrder, unsettled, withWalletHoldings,
} from "./swaps-db";
import type { Stock } from "./universe";

const stocks = snapshot as Stock[];
const big = BigInt;
type User = NonNullable<ReturnType<typeof getAccount>>;
let count = 0;
const address = () => `0x${String(++count).padStart(40, "0")}` as Address;
const hash = () => `0x${String(++count).padStart(64, "0")}` as Hex;

function account() {
  const handle = `user_${++count}`;
  return getAccount(signIn({ email: `${handle}@example.com`, password: "password123", handle }))!;
}
function link(user: User) {
  const wallet = address();
  db().prepare("INSERT INTO wallets VALUES (?, ?, ?)").run(wallet, user.id, ++count);
  return wallet;
}
const priceOf = (symbol: string) => stocks.find((stock) => stock.symbol === symbol)!.price!;
const token = (symbol: string) => stocks.find((stock) => stock.symbol === symbol)!.address as Address;
const worth = (symbol: string, dollars: number) => big(Math.round(dollars / priceOf(symbol) * 1e8));
const leg = (symbol: string, dollars: number): Leg =>
  ({ symbol, token: token(symbol), amountIn: String(dollars * 1e6), fee: String(dollars * 5e3), price: priceOf(symbol), quoted: "1" });

let creator: User, buyer: User, wallet: Address, indexId: string;
beforeEach(() => {
  creator = account(); buyer = account(); wallet = link(buyer);
  indexId = publishIndex(creator, publication.parse({
    name: `Basket ${randomUUID().slice(0, 8)}`, prompt: "x", themes: [],
    basket: { cash: 0, flags: [], holdings: ["NVDA", "TSLA"].map((symbol) => ({ symbol, weight: 0.5, why: "x", shapedBy: "x" })) },
    mandate: { maxWeight: 0.5, cashFloor: 0, autoTrim: false, maxAutoTrade: 0, feeBps: 50 },
  }), stocks).id;
});

function start(side: "buy" | "sell", legs: Leg[]) {
  const id = randomUUID();
  startSwap(buyer, { id, indexId, side, wallet, feeReceiver: null, price: 100, legs });
  return readSwap(buyer, id);
}
function fill(swap: ReturnType<typeof start>, at: number, values: { usdc: number; fee?: number; stock: bigint } | null) {
  const tx = hash();
  recordSent(swap, at, tx);
  settleFill(buyer, swap, at, tx, values && { usdc: big(values.usdc), fee: big(values.fee ?? 0), stock: values.stock });
  return tx;
}
const buyBoth = () => {
  const swap = start("buy", [leg("NVDA", 50), leg("TSLA", 50)]);
  fill(swap, 0, { usdc: 50e6, fee: 250_000, stock: worth("NVDA", 50) });
  fill(swap, 1, { usdc: 50e6, fee: 250_000, stock: worth("TSLA", 50) });
  return swap;
};
const desk = (balances = lotsOf(buyer.id)) => withWalletHoldings(readDesk(buyer, stocks), balances, 12.34, stocks);

it("builds one order and position out of each stock as it fills", () => {
  const swap = start("buy", [leg("NVDA", 50), leg("TSLA", 50)]);
  fill(swap, 0, { usdc: 50e6, fee: 250_000, stock: worth("NVDA", 50) });
  expect(swapOrder(buyer, swap.id)).toMatchObject({ amount: 50, fee: 0.25 });
  fill(swap, 1, { usdc: 50e6, fee: 250_000, stock: worth("TSLA", 50) });
  expect(swapOrder(buyer, swap.id)).toMatchObject({ amount: 100, fee: 0.5 });
  expect(investedCents(buyer)).toBe(10_050);
  expect(desk().usdc).toBe(12.34);
  expect(desk().held[indexId].cost).toBe(100.5);
  expect(desk().held[indexId].wallets).toEqual([{ address: wallet, share: 1 }]);
  expect(desk().orders).toHaveLength(1);
  expect(readDesk(creator, stocks).creator[0]).toMatchObject({ earnings: 0.5, buyVolume: 100, purchases: 1 });
});

it("counts a transaction once, however often it's reported", () => {
  const swap = start("buy", [leg("NVDA", 50), leg("TSLA", 50)]);
  const tx = fill(swap, 0, { usdc: 50e6, stock: worth("NVDA", 50) });
  recordSent(swap, 0, tx);
  settleFill(buyer, swap, 0, tx, { usdc: big(50e6), fee: big(0), stock: worth("NVDA", 50) });
  expect(investedCents(buyer)).toBe(5_000);
  expect(() => recordSent(swap, 1, tx)).toThrow(/another trade/);
  expect(() => requireOpenLeg(swap, 0)).toThrow(/already went through/);
  expect(() => requireOpenLeg(swap, 1)).not.toThrow();
});

it("leaves a failed trade open to try again and records nothing for it", () => {
  const swap = start("buy", [leg("NVDA", 50)]);
  fill(swap, 0, null);
  expect(swapOrder(buyer, swap.id)).toBeNull();
  expect(lotsOf(buyer.id)).toEqual([]);
  expect(() => requireOpenLeg(swap, 0)).not.toThrow();
});

it("finds trades whose confirmation was cut off", () => {
  const swap = start("buy", [leg("NVDA", 50), leg("TSLA", 50)]);
  recordSent(swap, 1, hash());
  expect(unsettled(buyer)).toMatchObject([{ leg: 1, swap: { id: swap.id } }]);
  expect(() => requireOpenLeg(swap, 1)).toThrow(/still being confirmed/);
});

it("sells part of a position, then all of it", () => {
  buyBoth();
  const half = start("sell", ["NVDA", "TSLA"].map((symbol) => ({ ...leg(symbol, 25), share: 0.25 })));
  fill(half, 0, { usdc: 24e6, stock: worth("NVDA", 25) });
  fill(half, 1, { usdc: 24e6, stock: worth("TSLA", 25) });
  expect(Math.abs(investedCents(buyer) - 5_025)).toBeLessThanOrEqual(1);
  const rest = start("sell", ["NVDA", "TSLA"].map((symbol) => ({ ...leg(symbol, 25), share: 0.5 })));
  fill(rest, 0, { usdc: 24e6, stock: worth("NVDA", 25) });
  fill(rest, 1, { usdc: 24e6, stock: worth("TSLA", 25) });
  expect(lotsOf(buyer.id)).toEqual([]);
  expect(investedCents(buyer)).toBe(0);
  expect(desk().held).toEqual({});
});

it("values a position at what the wallet still holds", () => {
  buyBoth();
  const value = (held: ReturnType<typeof desk>) => {
    const index = held.indexes.find((item) => item.id === indexId)!;
    return held.held[indexId].tokens * index.positions.reduce((sum, { symbol, units }) => sum + units * priceOf(symbol), 0);
  };
  expect(value(desk())).toBeCloseTo(100, 1);
  const nvda = token("NVDA");
  const clamped = clampLots(lotsOf(buyer.id), (_, held) => held === nvda ? big(0) : big(10) ** big(18));
  expect(value(desk(clamped))).toBeCloseTo(50, 1);
});

it("charges a creator fee only when there is a wallet to pay it to", () => {
  expect(feeTerms(buyer, indexId)).toEqual({ bps: 0, receiver: null });
  const payee = link(creator);
  expect(feeTerms(buyer, indexId)).toEqual({ bps: 50, receiver: payee });
  expect(feeTerms(creator, indexId)).toEqual({ bps: 0, receiver: null });
});

it("keeps someone else's order and wallet out of reach", () => {
  const swap = buyBoth();
  expect(() => readSwap(creator, swap.id)).toThrow(/isn’t on your account/);
  expect(() => startSwap(creator, { id: randomUUID(), indexId, side: "buy", wallet, feeReceiver: null, price: 100, legs: [] })).toThrow(/Link this wallet/);
});

it("counts buys that haven't settled against the limit, across orders", () => {
  const limit = 10_000;
  const first = start("buy", [leg("NVDA", 50), leg("TSLA", 49)]), second = start("buy", [leg("NVDA", 99)]);
  holdLeg(buyer, first, 0, limit); holdLeg(buyer, first, 1, limit);
  expect(committedCents(buyer)).toBe(9_949);
  expect(() => holdLeg(buyer, second, 0, limit)).toThrow(/over the limit/);
  fill(first, 0, { usdc: 50e6, fee: 250_000, stock: worth("NVDA", 50) });
  fill(first, 1, { usdc: 49e6, fee: 245_000, stock: worth("TSLA", 49) });
  expect(Math.abs(committedCents(buyer) - 9_950)).toBeLessThanOrEqual(1);
  expect(() => holdLeg(buyer, second, 0, limit)).toThrow(/over the limit/);
});

it("frees a held amount once the trade fails or can no longer be sent", () => {
  const swap = start("buy", [leg("NVDA", 50)]);
  holdLeg(buyer, swap, 0, 10_000);
  fill(swap, 0, null);
  expect(committedCents(buyer)).toBe(0);
  holdLeg(buyer, swap, 0, 10_000);
  const later = Date.now() + 3_600_000;
  expect(committedCents(buyer, later)).toBe(0);
  recordSent(swap, 0, hash());
  expect(committedCents(buyer, later)).toBe(5_025);
});

it("keeps another index's share of a stock when some of it was sent away before a sale", () => {
  const other = publishIndex(creator, publication.parse({
    name: `Other ${randomUUID().slice(0, 8)}`, prompt: "x", themes: [],
    basket: { cash: 0.5, flags: [], holdings: [{ symbol: "NVDA", weight: 0.5, why: "x", shapedBy: "x" }] },
    mandate: { maxWeight: 0.5, cashFloor: 0, autoTrim: false, maxAutoTrade: 0, feeBps: 50 },
  }), stocks).id;
  const add = db().prepare("INSERT INTO lots VALUES (?, ?, ?, 'NVDA', ?, '100')");
  for (const id of [indexId, other]) add.run(buyer.id, wallet, id, token("NVDA"));
  const wallets = (balance: number) => clampLots(lotsOf(buyer.id), () => big(balance));
  const amounts = (lots: ReturnType<typeof lotsOf>) => lots.map((lot) => Number(lot.amount));

  reconcileLots(buyer, lotsOf(buyer.id), wallets(100), priceOf);
  expect(amounts(lotsOf(buyer.id))).toEqual([50, 50]);
  fill(start("sell", [leg("NVDA", 25)]), 0, { usdc: 1e6, stock: big(25) });
  expect(amounts(wallets(75))).toEqual([25, 50]);
  // The trade has only just landed, so a balance read that lags behind it changes nothing.
  reconcileLots(buyer, lotsOf(buyer.id), wallets(10), priceOf);
  expect(amounts(lotsOf(buyer.id))).toEqual([25, 50]);
});

it("keeps what was bought after a sale of everything was reviewed", () => {
  buyBoth();
  const everything = start("sell", ["NVDA", "TSLA"].map((symbol) => ({ ...leg(symbol, 50), share: 0.5 })));
  buyBoth();
  fill(everything, 0, { usdc: 49e6, stock: worth("NVDA", 50) });
  fill(everything, 1, { usdc: 49e6, stock: worth("TSLA", 50) });
  expect(lotsOf(buyer.id).map((lot) => lot.amount)).toEqual([worth("NVDA", 50), worth("TSLA", 50)]);
  expect(Math.abs(investedCents(buyer) - 10_050)).toBeLessThanOrEqual(1);
  expect(desk().held[indexId].tokens).toBeGreaterThan(0);
});

it("sells only what the index has left, not another index's share of the same stock", () => {
  buyBoth();
  const all = () => start("sell", [{ ...leg("NVDA", 50), amountIn: String(worth("NVDA", 50)), share: 0.5 }]);
  const first = all(), second = all();
  holdLeg(buyer, first, 0, 0);
  expect(() => holdLeg(buyer, second, 0, 0)).toThrow(/already selling/);
  dropLeg(first, 0);
  holdLeg(buyer, second, 0, 0);
  fill(second, 0, { usdc: 49e6, stock: worth("NVDA", 50) });
  expect(() => holdLeg(buyer, first, 0, 0)).toThrow(/Review the order again/);
});

it("hands a trade out once at a time, and counts each buy that could still be sent", () => {
  const swap = start("buy", [leg("NVDA", 50)]);
  holdLeg(buyer, swap, 0, 10_000);
  expect(() => holdLeg(buyer, swap, 0, 10_000)).toThrow(/already started/);
  dropLeg(swap, 0);
  expect(committedCents(buyer)).toBe(5_025);
  expect(() => holdLeg(buyer, swap, 0, 10_000)).toThrow(/over the limit/);
  holdLeg(buyer, swap, 0, 20_000);
  expect(committedCents(buyer)).toBe(10_050);
  expect(() => holdLeg(buyer, swap, 0, 20_000)).toThrow(/already started/);

  const later = Date.now() + 3_600_000;
  expect(committedCents(buyer, later)).toBe(0);
  holdLeg(buyer, swap, 0, 10_000, later);
  expect(committedCents(buyer, later)).toBe(5_025);
});

it("frees the limit when stocks leave the wallet outside Stockmix", () => {
  buyBoth();
  const later = Date.now() + 3_600_000, nvda = token("NVDA");
  const sync = (balanceOf: (held: string) => bigint) => {
    const lots = lotsOf(buyer.id);
    reconcileLots(buyer, lots, clampLots(lots, (_, held) => balanceOf(held)), priceOf, later);
  };
  sync((held) => held === nvda ? big(0) : big(10) ** big(18));
  expect(Math.abs(investedCents(buyer) - 5_025)).toBeLessThanOrEqual(1);
  expect(Object.keys(desk().held)).toEqual([indexId]);
  sync(() => big(0));
  expect(investedCents(buyer)).toBe(0);
  expect(lotsOf(buyer.id)).toEqual([]);
  expect(readDesk(buyer, stocks).held).toEqual({});
});

it("values what everyone holds by the stocks they really bought", () => {
  fill(start("buy", [leg("NVDA", 50), leg("TSLA", 50)]), 0, { usdc: 50e6, stock: worth("NVDA", 50) });
  const doubled = stocks.map((stock) => stock.symbol === "NVDA" ? { ...stock, price: stock.price! * 2 } : stock);
  const nav = 150;
  const index = readDesk(null, doubled).indexes.find((item) => item.id === indexId)!;
  expect(index.holders).toBe(1);
  expect(index.supply * nav).toBeCloseTo(100, 1);
  expect(readPublicIndex(indexId, doubled)!.supply).toBeCloseTo(index.supply, 9);
  expect(readDesk(creator, doubled).creator[0].holders[0].units * nav).toBeCloseTo(100, 1);
});

it("says how much of a position is in each wallet", () => {
  buyBoth();
  const second = link(buyer), [lot] = lotsOf(buyer.id);
  db().prepare("INSERT INTO lots VALUES (?, ?, ?, ?, ?, ?)").run(buyer.id, second, indexId, lot.symbol, lot.token, String(lot.amount * big(6)));
  const { wallets } = desk().held[indexId];
  expect(wallets!.map(({ address }) => address)).toEqual([second, wallet]);
  expect(wallets![0].share).toBeCloseTo(0.75, 3);
  expect(wallets![1].share).toBeCloseTo(0.25, 3);
});
