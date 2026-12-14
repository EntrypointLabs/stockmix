import type { Address, Hex } from "viem";
import { z } from "zod";
import { readBalances, readReceipt } from "./base-reader";
import { canRead, DeskError, linkedWallets, readDesk, storedIndex, type UserRow, walletAddress } from "./desk-db";
import { syncedRead, syncedWrite } from "./desk-sync";
import { valueOf } from "./engine";
import { usd } from "./format";
import { pricesFrom, type Desk } from "./index-model";
import { buildSwap, findRoute } from "./kyber";
import { ROUTER, USDC } from "./network";
import { fitsLeg, MIN_LEG_CENTS, readFill, splitBuy, splitSell, toCents, tokenUsd, type Fill, type Leg, type SwapReview } from "./swaps";
import {
  clampLots, committedCents, dropLeg, feeTerms, fillState, holdLeg, lotsOf, readSwap, reconcileLots, recordSent, requireOpenLeg, SEND_WINDOW_MS, settleFill,
  startSwap, swapOrder, unsettled, withWalletHoldings, type Lot, type Swap,
} from "./swaps-db";
import { isTradable, maxGap, pooled } from "./tradable";
import type { Stock } from "./universe";

/* Buying and selling real stocks on Base, from and into the person's own wallet. */

const SLIPPAGE_BPS = 100;
/** How much worse than the review a leg's fresh quote may be before the person has to look again. */
const MAX_DRIFT = 0.02;
const ZERO = BigInt(0);

/** The most one person may have in indexes at once, in dollars. */
const LIMIT_USD = Number(process.env.STOCKMIX_MAX_INVESTED_USD ?? 1_000);
const buyingPaused = () => process.env.STOCKMIX_BUYING_PAUSED === "1";

const base = { indexId: z.string().min(1).max(120), wallet: walletAddress };
export const tradeAction = z.discriminatedUnion("action", [
  z.discriminatedUnion("side", [
    z.object({ action: z.literal("review"), side: z.literal("buy"), ...base, cents: z.number().int().positive().max(100_000_000), copyOf: z.string().min(1).max(160).optional() }),
    z.object({ action: z.literal("review"), side: z.literal("sell"), ...base, fraction: z.number().positive().max(1) }),
  ]),
  z.object({ action: z.literal("leg"), id: z.uuid(), leg: z.number().int().min(0).max(100) }),
  z.object({ action: z.literal("drop"), id: z.uuid(), leg: z.number().int().min(0).max(100) }),
  z.object({ action: z.literal("sent"), id: z.uuid(), leg: z.number().int().min(0).max(100), hash: z.string().regex(/^0x[0-9a-fA-F]{64}$/).transform((value) => value as Hex) }),
]);
type Action = z.infer<typeof tradeAction>;

const unreachable = () => { throw new DeskError("Couldn’t reach Base. Try again in a moment.", 503); };
const unquoted = () => { throw new DeskError("Couldn’t get live prices. Try again in a moment.", 503); };

function requireBuying() {
  if (buyingPaused()) throw new DeskError("Buying is paused right now. You can still sell.", 503);
}

function requireRoom(user: UserRow, cents: number) {
  const left = LIMIT_USD * 100 - committedCents(user);
  if (cents > left) {
    throw new DeskError(left >= LIMIT_USD * 100 ? `The most you can put into indexes for now is ${usd(LIMIT_USD, 0)}, fees included.`
      : left > 0 ? `You can put ${usd(left / 100)} more into indexes for now. The limit is ${usd(LIMIT_USD, 0)}.`
      : `You’ve reached the ${usd(LIMIT_USD, 0)} limit for now. Sell something to buy more.`);
  }
}

/** The account's lots, cut down to what its wallets hold, with any shortfall saved first. */
async function realLots(user: UserRow, stocks: Stock[]) {
  const lots = await syncedRead(() => lotsOf(user.id));
  const held = await onlyHeld(lots).catch(unreachable);
  const prices = pricesFrom(stocks, {});
  if (held.some((lot, i) => lot.amount < lots[i].amount)) await syncedWrite(() => reconcileLots(user, lots, held, (symbol) => prices[symbol] ?? 0));
  return held;
}

async function reviewBuy(user: UserRow, input: Extract<Action, { side: "buy" }>, stocks: Stock[]): Promise<SwapReview> {
  requireBuying();
  const { index, visible, terms, linked } = await syncedRead(() => (
    { index: storedIndex(input.indexId), visible: canRead(user, input.indexId), terms: feeTerms(user, input.indexId), linked: linkedWallets(user) }));
  if (!linked.includes(input.wallet)) throw new DeskError("Link this wallet to your account first.", 409);
  const bySymbol = new Map(stocks.map((stock) => [stock.symbol, stock]));
  const { nav, weights, cashWeight } = valueOf(index.positions, index.cash, pricesFrom(stocks, {}));
  if (!(nav > 0) || index.positions.some(({ symbol }) => !(Number(bySymbol.get(symbol)?.price) > 0))) unquoted();
  const smallest = Math.ceil(MIN_LEG_CENTS / Math.min(...weights) / 100) * 100;
  if (input.cents < smallest) throw new DeskError(`The smallest buy for this index is ${usd(smallest / 100, 0)}, so every stock gets a share.`);

  const parts = splitBuy(input.cents, weights, terms.bps);
  const spend = parts.reduce((sum, part) => sum + part.amountIn + part.fee, ZERO);
  await realLots(user, stocks);
  await syncedRead(() => requireRoom(user, toCents(spend)));
  const [balance] = await readBalances([{ token: USDC, wallet: input.wallet }]).catch(unreachable);
  if (balance < spend) throw new DeskError(`This needs ${usd(Math.ceil(Number(spend) / 1e4) / 100)} in USDC. Your wallet has ${usd(Math.floor(Number(balance) / 1e4) / 100)}.`);

  const legs = await pooled(index.positions, async ({ symbol }): Promise<Leg> => {
    const stock = bySymbol.get(symbol)!;
    const { amountIn, fee } = parts[index.positions.findIndex((position) => position.symbol === symbol)];
    const route = await findRoute(USDC, stock.address as Address, amountIn + fee, terms.receiver ? { receiver: terms.receiver, amount: fee } : undefined).catch(unquoted);
    if (!route || tokenUsd(route.amountOut, stock.price!) < Number(amountIn) / 1e6 * (1 - maxGap(stock))) {
      throw new DeskError(`${visible ? symbol : "One of this index’s stocks"} can’t be bought at a fair price right now. Try a smaller amount, or try later.`, 409);
    }
    return { symbol, token: stock.address as Address, amountIn: String(amountIn), fee: String(fee), price: stock.price!, quoted: String(route.amountOut) };
  });

  const id = crypto.randomUUID();
  await syncedWrite(() => startSwap(user, {
    id, indexId: index.id, side: "buy", wallet: input.wallet, feeReceiver: terms.receiver, copyOf: input.copyOf, price: nav, legs,
  }));
  const total = (pick: (leg: Leg) => bigint) => toCents(legs.reduce((sum, leg) => sum + pick(leg), ZERO));
  return {
    id, side: "buy", cents: total((leg) => BigInt(leg.amountIn)), feeCents: total((leg) => BigInt(leg.fee)),
    cashCents: Math.round(input.cents * cashWeight),
    valueCents: Math.round(legs.reduce((sum, leg) => sum + tokenUsd(BigInt(leg.quoted), leg.price), 0) * 100),
    legs: legs.map((leg) => ({
      ...(visible && { symbol: leg.symbol }), cents: toCents(BigInt(leg.amountIn)),
      spend: { token: USDC, amount: String(BigInt(leg.amountIn) + BigInt(leg.fee)) },
    })),
    skipped: [],
  };
}

async function reviewSell(user: UserRow, input: Extract<Action, { side: "sell" }>, stocks: Stock[]): Promise<SwapReview> {
  const index = await syncedRead(() => storedIndex(input.indexId));
  const real = (await realLots(user, stocks)).filter((lot) => lot.indexId === index.id && lot.amount > ZERO);
  const own = real.filter((lot) => lot.wallet === input.wallet);
  if (!own.length) throw new DeskError(real.length ? "These stocks are in another of your wallets. Connect that one to sell them." : "You have none of this index to sell.", 409);
  const bySymbol = new Map(stocks.map((stock) => [stock.symbol, stock]));
  const priceOf = (lot: Lot) => bySymbol.get(lot.symbol)?.price ?? 0;
  const whole = real.reduce((sum, lot) => sum + tokenUsd(lot.amount, priceOf(lot)), 0);
  const amounts = splitSell(own.map((lot) => lot.amount), input.fraction);

  const quotes = await pooled(own, async (lot): Promise<Leg | string> => {
    const amountIn = amounts[own.indexOf(lot)];
    const price = priceOf(lot), worth = tokenUsd(amountIn, price);
    if (amountIn <= ZERO) return lot.symbol;
    const route = await findRoute(lot.token, USDC, amountIn).catch(unquoted);
    const stock = bySymbol.get(lot.symbol);
    if (!route || !stock || Number(route.amountOut) / 1e6 < worth * (1 - maxGap(stock)) - 0.02) return lot.symbol;
    return {
      symbol: lot.symbol, token: lot.token, amountIn: String(amountIn), fee: "0", price, quoted: String(route.amountOut),
      share: whole ? worth / whole : 0,
    };
  });
  const legs = quotes.filter((quote) => typeof quote !== "string");
  if (!legs.length) throw new DeskError("Nobody is buying these stocks at a fair price right now. Try again later.", 409);

  const id = crypto.randomUUID();
  const price = valueOf(index.positions, index.cash, pricesFrom(stocks, {})).nav;
  await syncedWrite(() => startSwap(user, { id, indexId: index.id, side: "sell", wallet: input.wallet, feeReceiver: null, price, legs }));
  return {
    id, side: "sell", cents: toCents(legs.reduce((sum, leg) => sum + BigInt(leg.quoted), ZERO)), feeCents: 0, cashCents: 0,
    valueCents: Math.round(legs.reduce((sum, leg) => sum + tokenUsd(BigInt(leg.amountIn), leg.price), 0) * 100),
    legs: legs.map((leg) => ({ symbol: leg.symbol, cents: toCents(BigInt(leg.quoted)), spend: { token: leg.token, amount: leg.amountIn } })),
    skipped: quotes.filter((quote) => typeof quote === "string"),
  };
}

/** A fresh transaction for one leg. The quote only lives for seconds, so it is built right before it's sent. */
async function prepareLeg(user: UserRow, id: string, at: number) {
  const swap = await syncedRead(() => {
    const found = readSwap(user, id);
    requireOpenLeg(found, at);
    if (found.side === "buy") requireBuying();
    if (!linkedWallets(user).includes(found.wallet)) throw new DeskError("Link this wallet to your account first.", 409);
    return found;
  });
  if (Date.now() - swap.createdAt > REVIEW_MS) throw new DeskError("This review is too old. Review the order again.", 409);
  const leg = swap.legs[at];
  const fee = BigInt(leg.fee), amountIn = BigInt(leg.amountIn) + fee;
  const [tokenIn, tokenOut] = swap.side === "buy" ? [USDC, leg.token] : [leg.token, USDC];
  // Checked here too: what's returned names the stock, and a hidden basket is only for people who can pay for it.
  const [balance] = await readBalances([{ token: tokenIn, wallet: swap.wallet }]).catch(unreachable);
  if (balance < amountIn) throw new DeskError(swap.side === "buy" ? "Your wallet doesn’t have enough USDC left." : `Your wallet no longer holds that much ${leg.symbol}.`, 409);
  const route = await findRoute(tokenIn, tokenOut, amountIn, swap.feeReceiver && fee > ZERO ? { receiver: swap.feeReceiver, amount: fee } : undefined).catch(unquoted);
  if (!route || Number(route.amountOut) < Number(leg.quoted) * (1 - MAX_DRIFT)) throw new DeskError("The price moved. Review the order again.", 409);
  const tx = await buildSwap(route, swap.wallet, SLIPPAGE_BPS, Math.floor((Date.now() + SEND_WINDOW_MS) / 1000)).catch(unquoted);
  await syncedWrite(() => holdLeg(user, swap, at, LIMIT_USD * 100));
  return tx;
}

const REVIEW_MS = 30 * 60_000;
/** A trade can only be mined for a few minutes, so one with no receipt after this never will be. */
const LOST_MS = 60 * 60_000;

/** Records a trade from its receipt. False when it isn't mined yet. */
async function settle(user: UserRow, swap: Swap, leg: number, hash: Hex, wait: number) {
  const receipt = await readReceipt(hash, wait);
  if (!receipt) return false;
  const plan = swap.legs[leg];
  const read = receipt.success && receipt.minedAt >= swap.createdAt - 60_000 ? readFill({
    side: swap.side, wallet: swap.wallet, token: plan.token, router: ROUTER, feeReceiver: swap.feeReceiver, logs: receipt.logs,
  }) : null;
  const fill: Fill | null = read && fitsLeg(swap.side, plan, read) ? read : null;
  await syncedWrite(() => settleFill(user, swap, leg, hash, fill));
  return true;
}

async function confirmSent(user: UserRow, input: Extract<Action, { action: "sent" }>, stocks: Stock[]) {
  // Saved before waiting, so the trade is found again even if this request or the tab is cut off.
  const swap = await syncedWrite(() => {
    const found = readSwap(user, input.id);
    recordSent(found, input.leg, input.hash);
    return found;
  });
  if (await syncedRead(() => fillState(input.hash)) === "sent") await settle(user, swap, input.leg, input.hash, 20_000).catch(unreachable);
  const { state, order, desk } = await syncedRead(() => ({ state: fillState(input.hash), order: swapOrder(user, swap.id), desk: readDesk(user, stocks) }));
  return { state, order, symbol: swap.legs[input.leg].symbol, ...(state !== "sent" && { desk: await withBalances(user, desk, stocks) }) };
}

export async function trade(user: UserRow, command: Action, stocks: Stock[]) {
  if (command.action === "review") {
    return { review: command.side === "buy" ? await reviewBuy(user, command, stocks) : await reviewSell(user, command, stocks) };
  }
  if (command.action === "drop") {
    await syncedWrite(() => dropLeg(readSwap(user, command.id), command.leg));
    return {};
  }
  return command.action === "leg" ? { tx: await prepareLeg(user, command.id, command.leg) } : confirmSent(user, command, stocks);
}

async function onlyHeld(lots: Lot[]) {
  const key = (wallet: Address, token: Address) => `${wallet}/${token}`.toLowerCase();
  const wanted = [...new Map(lots.map(({ wallet, token }) => [key(wallet, token), { wallet, token }])).values()];
  const balances = await readBalances(wanted);
  const found = new Map(wanted.map(({ wallet, token }, i) => [key(wallet, token), balances[i]]));
  return clampLots(lots, (wallet, token) => found.get(key(wallet, token)) ?? ZERO);
}

/** Catches up on trades whose confirmation was cut off, then shows what the person's wallets really hold. */
export async function liveDesk(user: UserRow, stocks: Stock[]): Promise<Desk> {
  const pending = await syncedRead(() => unsettled(user));
  for (const { swap, leg, hash, sentAt } of pending) {
    const settled = await settle(user, swap, leg, hash, 0).catch(() => null);
    if (settled === false && Date.now() - sentAt > LOST_MS) await syncedWrite(() => settleFill(user, swap, leg, hash, null));
  }
  return withBalances(user, await syncedRead(() => readDesk(user, stocks)), stocks);
}

export async function withBalances(user: UserRow, desk: Desk, stocks: Stock[]): Promise<Desk> {
  const { lots, wallets } = await syncedRead(() => ({ lots: lotsOf(user.id), wallets: linkedWallets(user) }));
  try {
    const [held, balances] = await Promise.all([onlyHeld(lots), readBalances(wallets.map((wallet) => ({ token: USDC, wallet })))]);
    const richest = balances.reduce((best, balance, i) => balance > balances[best] ? i : best, 0);
    const dollars = (amount: bigint) => Math.floor(Number(amount) / 1e4) / 100;
    return {
      ...withWalletHoldings(desk, held, dollars(balances[richest] ?? ZERO), stocks),
      payFrom: wallets[richest], cash: dollars(balances.reduce((sum, balance) => sum + balance, ZERO)),
    };
  } catch {
    return { ...withWalletHoldings(desk, lots, 0, stocks), balancesUnknown: true };
  }
}

/** Refuses to publish an index with a stock nobody will sell, since nobody could buy it. */
export async function requireTradable(symbols: string[], stocks: Stock[]) {
  const sold = await tradability(symbols, stocks).catch(unquoted);
  const missing = symbols.filter((symbol) => !sold[symbol]);
  if (missing.length) throw new DeskError(`${new Intl.ListFormat("en").format(missing)} can’t be bought on Base right now. Choose ${missing.length === 1 ? "another stock" : "other stocks"}.`, 409);
}

export async function tradability(symbols: string[], stocks: Stock[]): Promise<Record<string, boolean>> {
  const wanted = stocks.filter((stock) => symbols.includes(stock.symbol));
  return Object.fromEntries(await pooled(wanted, async (stock) =>
    [stock.symbol, stock.price ? await isTradable(stock.address as Address, stock.price, maxGap(stock)) : false] as const));
}
