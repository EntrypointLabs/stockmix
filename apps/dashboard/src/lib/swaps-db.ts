import type { Address, Hex } from "viem";
import { valueOf } from "./engine";
import { currentFee } from "./fees";
import { asOrder, atomic, db, DeskError, linkedWallets, storedIndex, type UserRow } from "./desk-db";
import { pricesFrom, type Desk } from "./index-model";
import { recordCopy } from "./social-db";
import { toCents, tokenUsd, type Fill, type Leg } from "./swaps";
import type { Stock } from "./universe";

/*
 * Orders that trade real stocks in a person's own wallet. A swap is one index order, made of one leg per stock; a
 * fill is one transaction for one leg. Lots record how much of each stock in a wallet was bought for which index, so
 * a position can be valued and sold on its own even when two indexes hold the same stock.
 */

export type Swap = {
  id: string; accountId: string; indexId: string; side: "buy" | "sell"; wallet: Address; feeReceiver: Address | null;
  copyOf: string | null; price: number; units: number; cost: number; legs: Leg[]; createdAt: number;
};
export type Lot = { wallet: Address; indexId: string; symbol: string; token: Address; amount: bigint };

const asSwap = (row: Record<string, unknown>): Swap => ({
  id: String(row.id), accountId: String(row.account_id), indexId: String(row.index_id), side: row.side === "sell" ? "sell" : "buy",
  wallet: String(row.wallet) as Address, feeReceiver: row.fee_receiver ? String(row.fee_receiver) as Address : null,
  copyOf: row.copy_of ? String(row.copy_of) : null, price: Number(row.price), units: Number(row.units), cost: Number(row.cost_cents),
  legs: JSON.parse(String(row.legs)) as Leg[], createdAt: Number(row.created_at),
});

const asLot = (row: Record<string, unknown>): Lot => ({
  wallet: String(row.wallet) as Address, indexId: String(row.index_id), symbol: String(row.symbol), token: String(row.token) as Address,
  amount: BigInt(String(row.amount)),
});

export const lotsOf = (accountId: string) =>
  db().prepare("SELECT * FROM lots WHERE account_id = ? ORDER BY rowid").all(accountId).map(asLot);

/** Where the creator's fee goes: the first wallet they linked. Without one no fee is charged, and none on their own buys. */
export function feeTerms(user: UserRow, indexId: string, now = Date.now()): { bps: number; receiver: Address | null } {
  const index = storedIndex(indexId);
  if (!index.ownerId || index.ownerId === user.id) return { bps: 0, receiver: null };
  const wallet = db().prepare("SELECT address FROM wallets WHERE account_id = ? ORDER BY linked_at LIMIT 1").get(index.ownerId);
  const bps = currentFee(index, now);
  return wallet && bps ? { bps, receiver: String(wallet.address) as Address } : { bps: 0, receiver: null };
}

/** What the account has put into indexes it still holds, in cents. */
export const investedCents = (user: UserRow) =>
  Number(db().prepare("SELECT COALESCE(SUM(cost_cents), 0) AS cents FROM positions WHERE account_id = ?").get(user.id)?.cents);

/** How long a prepared trade can still be mined, and how long its money counts as spent if it's never reported back. */
export const SEND_WINDOW_MS = 5 * 60_000;
const HOLD_MS = SEND_WINDOW_MS + 2 * 60_000;

/**
 * Whether a leg handed to the person's wallet may still go through. Takes the oldest hand-out time that still can.
 * A hold is `dropped` when the browser says its transaction was never sent.
 */
const IN_FLIGHT = `(h.at > ? OR (h.dropped = 0 AND EXISTS
  (SELECT 1 FROM fills f WHERE f.swap_id = h.swap_id AND f.symbol = h.symbol AND f.state = 'sent')))`;

/** USDC (6 decimals) in buys that were handed to the person's wallet but haven't settled, dropped ones included. */
const heldUsdc = (user: UserRow, now: number) => Number(db().prepare(`
  SELECT COALESCE(SUM(h.usdc), 0) AS usdc FROM leg_holds h JOIN swaps s ON s.id = h.swap_id WHERE s.account_id = ? AND ${IN_FLIGHT}
`).get(user.id, now - HOLD_MS)?.usdc);

/** What the account has in indexes or on its way there, in cents. */
export const committedCents = (user: UserRow, now = Date.now()) => investedCents(user) + Math.floor(heldUsdc(user, now) / 1e4);

/** What other sales in progress are about to take out of the lot this leg sells from. */
function sellingElsewhere(user: UserRow, swap: Swap, symbol: string, now: number) {
  return db().prepare(`
    SELECT s.* FROM leg_holds h JOIN swaps s ON s.id = h.swap_id
    WHERE s.account_id = ? AND s.side = 'sell' AND h.dropped = 0 AND s.index_id = ? AND s.wallet = ? AND h.symbol = ? AND s.id <> ? AND ${IN_FLIGHT}
  `).all(user.id, swap.indexId, swap.wallet, symbol, swap.id, now - HOLD_MS)
    .reduce((sum, row) => sum + BigInt(asSwap(row).legs.find((leg) => leg.symbol === symbol)!.amountIn), BigInt(0));
}

/**
 * Sets a leg aside before its transaction is handed out, so several reviewed orders can't spend the same thing: a buy
 * counts against the limit, and a sale against what this index, not the whole wallet, has left of the stock. A leg can
 * only be handed out again once the last one was dropped or is too old to be mined, since each one could go through.
 */
export function holdLeg(user: UserRow, swap: Swap, leg: number, limitCents: number, now = Date.now()) {
  atomic(() => {
    requireOpenLeg(swap, leg);
    const { symbol, amountIn, fee } = swap.legs[leg];
    const open = db().prepare(`SELECT 1 FROM leg_holds h WHERE h.swap_id = ? AND h.symbol = ? AND h.dropped = 0 AND ${IN_FLIGHT}`)
      .get(swap.id, symbol, now - HOLD_MS);
    if (open) throw new DeskError("This trade was already started. Check your wallet, or try again in a few minutes.", 409);
    const usdc = swap.side === "buy" ? Number(amountIn) + Number(fee) : 0;
    if (swap.side === "buy") {
      const total = investedCents(user) + Math.floor((heldUsdc(user, now) + usdc) / 1e4);
      // Settled orders are rounded to a cent, so the last stock of an order at the limit may land one over.
      if (total > limitCents + 1) throw new DeskError("This would take you over the limit for now. An order you just started counts for a few minutes.", 409);
    } else {
      const lot = db().prepare("SELECT amount FROM lots WHERE account_id = ? AND wallet = ? AND index_id = ? AND symbol = ?")
        .get(user.id, swap.wallet, swap.indexId, symbol);
      const left = BigInt(String(lot?.amount ?? 0)), selling = sellingElsewhere(user, swap, symbol, now);
      if (left < BigInt(amountIn)) throw new DeskError("You’ve sold some of this since you reviewed it. Review the order again.", 409);
      if (left - selling < BigInt(amountIn)) throw new DeskError("You’re already selling this in another order. Finish that one, or try again in a few minutes.", 409);
    }
    db().prepare("DELETE FROM leg_holds WHERE swap_id = ? AND symbol = ? AND at <= ?").run(swap.id, symbol, now - HOLD_MS);
    db().prepare("INSERT INTO leg_holds (swap_id, symbol, usdc, at) VALUES (?, ?, ?, ?)").run(swap.id, symbol, usdc, now);
  });
}

/**
 * Lets a leg be tried again after its transaction was never sent. Only the browser knows that, so a buy still counts
 * against the limit until it couldn't be mined any more.
 */
export function dropLeg(swap: Swap, leg: number) {
  if (swap.legs[leg]) db().prepare("UPDATE leg_holds SET dropped = 1 WHERE swap_id = ? AND symbol = ?").run(swap.id, swap.legs[leg].symbol);
}

export function startSwap(user: UserRow, input: {
  id: string; indexId: string; side: "buy" | "sell"; wallet: Address; feeReceiver: Address | null; copyOf?: string; price: number; legs: Leg[];
}, now = Date.now()) {
  atomic(() => {
    if (!linkedWallets(user).includes(input.wallet)) throw new DeskError("Link this wallet to your account first.", 409);
    storedIndex(input.indexId);
    const abandoned = "SELECT id FROM swaps WHERE account_id = ? AND created_at < ? AND id NOT IN (SELECT swap_id FROM fills)";
    for (const sql of [`DELETE FROM leg_holds WHERE swap_id IN (${abandoned})`, `DELETE FROM swaps WHERE id IN (${abandoned})`]) {
      db().prepare(sql).run(user.id, now - 30 * 86_400_000);
    }
    const position = db().prepare("SELECT units, cost_cents FROM positions WHERE account_id = ? AND index_id = ?").get(user.id, input.indexId);
    const added = db().prepare("INSERT OR IGNORE INTO swaps VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").run(
      input.id, user.id, input.indexId, input.side, input.wallet, input.feeReceiver, input.copyOf ?? null, input.price,
      Number(position?.units ?? 0), Number(position?.cost_cents ?? 0), JSON.stringify(input.legs), now);
    if (!added.changes) throw new DeskError("Review this order again.", 409);
  });
}

export function readSwap(user: UserRow, id: string): Swap {
  const row = db().prepare("SELECT * FROM swaps WHERE id = ? AND account_id = ?").get(id, user.id);
  if (!row) throw new DeskError("That order isn’t on your account.", 404);
  return asSwap(row);
}

/** Refuses to prepare a leg that is already bought or still being confirmed, so a retry can't trade it twice. */
export function requireOpenLeg(swap: Swap, leg: number) {
  const { symbol } = swap.legs[leg] ?? {};
  if (!symbol) throw new DeskError("That stock isn’t part of this order.", 404);
  const fill = db().prepare("SELECT state FROM fills WHERE swap_id = ? AND symbol = ? AND state <> 'failed'").get(swap.id, symbol);
  if (fill) throw new DeskError(fill.state === "filled" ? "That trade already went through." : "That trade is still being confirmed.", 409);
}

/** Keeps the hash from the moment it's broadcast, so a closed tab can't lose a trade. Repeating it changes nothing. */
export function recordSent(swap: Swap, leg: number, hash: Hex, now = Date.now()) {
  const { symbol } = swap.legs[leg] ?? {};
  if (!symbol) throw new DeskError("That stock isn’t part of this order.", 404);
  const tx = hash.toLowerCase();
  db().prepare("INSERT OR IGNORE INTO fills VALUES (?, ?, ?, 'sent', NULL, NULL, NULL, ?)").run(tx, swap.id, symbol, now);
  const row = db().prepare("SELECT swap_id, symbol FROM fills WHERE tx = ?").get(tx);
  if (row?.swap_id !== swap.id || row.symbol !== symbol) throw new DeskError("That transaction belongs to another trade.", 409);
}

export const fillState = (hash: Hex) =>
  db().prepare("SELECT state FROM fills WHERE tx = ?").get(hash.toLowerCase())?.state as "sent" | "filled" | "failed" | undefined;

/** Trades whose transaction hasn't been read back yet, oldest first. */
export const unsettled = (user: UserRow) => db().prepare(`
  SELECT f.tx, f.symbol, f.at AS sent_at, s.* FROM fills f JOIN swaps s ON s.id = f.swap_id WHERE s.account_id = ? AND f.state = 'sent' ORDER BY f.at LIMIT 10
`).all(user.id).map((row) => {
  const swap = asSwap(row);
  return { hash: String(row.tx) as Hex, sentAt: Number(row.sent_at), swap, leg: swap.legs.findIndex((leg) => leg.symbol === row.symbol) };
});

/** Records what a mined transaction really did. `fill` is null when it reverted or wasn't this trade. */
export function settleFill(user: UserRow, swap: Swap, legIndex: number, hash: Hex, fill: Fill | null, now = Date.now()) {
  atomic(() => {
    const connection = db();
    const leg = swap.legs[legIndex];
    const moved = connection.prepare("UPDATE fills SET state = ?, usdc = ?, fee = ?, stock = ? WHERE tx = ? AND swap_id = ? AND state = 'sent'")
      .run(fill ? "filled" : "failed", fill ? String(fill.usdc) : null, fill ? String(fill.fee) : null, fill ? String(fill.stock) : null,
        hash.toLowerCase(), swap.id);
    if (moved.changes) connection.prepare("DELETE FROM leg_holds WHERE swap_id = ? AND symbol = ? AND dropped = 0").run(swap.id, leg.symbol);
    if (!moved.changes || !fill) return;

    const before = connection.prepare("SELECT cents, fee FROM orders WHERE id = ?").get(swap.id);
    const totals = connection.prepare("SELECT usdc, fee FROM fills WHERE swap_id = ? AND state = 'filled'").all(swap.id)
      .reduce((sum: { usdc: bigint; fee: bigint }, row) => ({ usdc: sum.usdc + BigInt(String(row.usdc)), fee: sum.fee + BigInt(String(row.fee)) }),
        { usdc: BigInt(0), fee: BigInt(0) });
    const cents = toCents(totals.usdc), fee = toCents(totals.fee);
    const units = swap.side === "buy" ? tokenUsd(fill.stock, leg.price) / swap.price : swap.units * (leg.share ?? 0);
    connection.prepare(`
      INSERT INTO orders VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET cents = excluded.cents, fee = excluded.fee, units = units + excluded.units
    `).run(swap.id, user.id, swap.indexId, swap.side, cents, fee, units, swap.price, now);

    const key = [user.id, swap.wallet, swap.indexId, leg.symbol] as const;
    const lot = connection.prepare("SELECT amount FROM lots WHERE account_id = ? AND wallet = ? AND index_id = ? AND symbol = ?").get(...key);
    const amount = BigInt(String(lot?.amount ?? 0)) + (swap.side === "buy" ? fill.stock : -fill.stock);
    if (amount > BigInt(0)) {
      connection.prepare(`INSERT INTO lots VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(account_id, wallet, index_id, symbol) DO UPDATE SET amount = excluded.amount`)
        .run(...key, leg.token, String(amount));
    } else connection.prepare("DELETE FROM lots WHERE account_id = ? AND wallet = ? AND index_id = ? AND symbol = ?").run(...key);

    if (swap.side === "buy") {
      const cost = cents + fee - Number(before?.cents ?? 0) - Number(before?.fee ?? 0);
      connection.prepare(`
        INSERT INTO positions VALUES (?, ?, ?, ?) ON CONFLICT(account_id, index_id)
        DO UPDATE SET units = units + excluded.units, cost_cents = cost_cents + excluded.cost_cents
      `).run(user.id, swap.indexId, units, cost);
      if (swap.copyOf) recordCopy(user, swap.id, swap.copyOf);
      return;
    }
    const left = connection.prepare("SELECT 1 FROM lots WHERE account_id = ? AND index_id = ?").get(user.id, swap.indexId);
    const position = connection.prepare("SELECT units, cost_cents FROM positions WHERE account_id = ? AND index_id = ?").get(user.id, swap.indexId);
    const remaining = Number(position?.units ?? 0) - units;
    if (!left) connection.prepare("DELETE FROM positions WHERE account_id = ? AND index_id = ?").run(user.id, swap.indexId);
    else connection.prepare("UPDATE positions SET units = ?, cost_cents = ? WHERE account_id = ? AND index_id = ?")
      .run(Math.max(remaining, LEAST_UNITS), Math.max(0, Math.round(Number(position?.cost_cents) - swap.cost * (leg.share ?? 0))), user.id, swap.indexId);
  });
}

/** A position that still has stocks keeps a trace of units, so it can be shown and sold. */
const LEAST_UNITS = 1e-9;

export function swapOrder(user: UserRow, id: string) {
  const row = db().prepare(`SELECT o.*, json_extract(i.document, '$.name') AS index_name FROM orders o JOIN indexes i ON i.id = o.index_id
    WHERE o.id = ? AND o.account_id = ?`).get(id, user.id);
  return row ? asOrder(row) : null;
}

/**
 * Cuts lots down to what the wallet really holds, in case stocks were sent or sold elsewhere. A shortfall is shared
 * between the indexes that hold the stock.
 */
export function clampLots(lots: Lot[], balanceOf: (wallet: Address, token: Address) => bigint): Lot[] {
  return lots.map((lot) => {
    const total = lots.filter((other) => other.wallet === lot.wallet && other.token === lot.token).reduce((sum, other) => sum + other.amount, BigInt(0));
    const balance = balanceOf(lot.wallet, lot.token);
    return balance >= total ? lot : { ...lot, amount: lot.amount * balance / total };
  });
}

/**
 * Saves what `clampLots` found, so the next trade is added to or taken from the real amounts. A position's units and
 * cost shrink with the value it lost, so stocks that left the wallet stop counting against the limit. Skipped around a recent
 * trade, when the wallet's balance and the stored amounts can each be a step behind the other.
 */
export function reconcileLots(user: UserRow, read: Lot[], real: Lot[], priceOf: (symbol: string) => number, now = Date.now()) {
  atomic(() => {
    const recent = db().prepare("SELECT 1 FROM fills f JOIN swaps s ON s.id = f.swap_id WHERE s.account_id = ? AND (f.state = 'sent' OR f.at > ?)")
      .get(user.id, now - 2 * 60_000);
    if (recent) return;
    const worth = (indexId: string) => lotsOf(user.id).filter((lot) => lot.indexId === indexId)
      .reduce((sum, lot) => sum + tokenUsd(lot.amount, priceOf(lot.symbol)), 0);
    const short = [...new Set(read.filter((lot, i) => real[i].amount < lot.amount).map((lot) => lot.indexId))].map((id) => ({ id, before: worth(id) }));
    read.forEach((lot, i) => {
      const { amount } = real[i];
      if (amount >= lot.amount) return;
      const key = [user.id, lot.wallet, lot.indexId, lot.symbol, String(lot.amount)] as const;
      const where = "WHERE account_id = ? AND wallet = ? AND index_id = ? AND symbol = ? AND amount = ?";
      if (amount > BigInt(0)) db().prepare(`UPDATE lots SET amount = ? ${where}`).run(String(amount), ...key);
      else db().prepare(`DELETE FROM lots ${where}`).run(...key);
    });
    for (const { id, before } of short) {
      if (!lotsOf(user.id).some((lot) => lot.indexId === id)) db().prepare("DELETE FROM positions WHERE account_id = ? AND index_id = ?").run(user.id, id);
      else if (before > 0) db().prepare("UPDATE positions SET units = MAX(units * ?1, ?2), cost_cents = ROUND(cost_cents * ?1) WHERE account_id = ?3 AND index_id = ?4")
        .run(worth(id) / before, LEAST_UNITS, user.id, id);
    }
  });
}

/**
 * The desk with what the person's wallets hold on Base in place of the stored position sizes. A position's units are
 * its stocks' value at the index's price, so units times price is always what those stocks are worth.
 */
export function withWalletHoldings(desk: Desk, lots: Lot[], usdc: number, stocks: Stock[]): Desk {
  const prices = pricesFrom(stocks, {});
  const held = Object.fromEntries(Object.entries(desk.held).flatMap(([id, holding]) => {
    const index = desk.indexes.find((item) => item.id === id);
    const own = lots.filter((lot) => lot.indexId === id && lot.amount > BigInt(0));
    const worth = (some: Lot[]) => some.reduce((sum, lot) => sum + tokenUsd(lot.amount, prices[lot.symbol] ?? 0), 0);
    const value = worth(own);
    const nav = index ? index.locked?.nav ?? valueOf(index.positions, index.cash, prices).nav : 0;
    const wallets = [...new Set(own.map((lot) => lot.wallet))]
      .map((address) => ({ address, share: worth(own.filter((lot) => lot.wallet === address)) / value })).sort((a, b) => b.share - a.share);
    return value > 0 && nav > 0 ? [[id, { tokens: value / nav, cost: holding.cost, wallets }]] : [];
  }));
  return { ...desk, usdc, held };
}
