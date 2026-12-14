import { randomBytes, randomInt, randomUUID } from "node:crypto";
import type { SQLOutputValue } from "node:sqlite";
import { cardFace, parseRecipient, type CardDesign, type CardDetail, type GiftCardView, type NewCard } from "./cards";
import { atomic, db, DeskError, linkedWallets, readPublicIndex, storedIndex, type UserRow } from "./desk-db";
import { valueOf } from "./engine";
import { currentFee } from "./fees";
import { creatorFeeCents, pricesFrom, type Index } from "./index-model";
import type { Stock } from "./universe";

/*
 * Gift cards hold cash, not index units: the sender pays when making the card, and the index is bought at the
 * price when someone claims. A $25 card is therefore always worth $25 on the day it is opened, and whatever is
 * never claimed goes back to the sender to the cent.
 *
 * Cards with a `link` are the exception: the MandateCards contract holds their shares, no account is debited here,
 * and `chain_state` copies what card-chain.ts last read from the contract.
 */

type Row = Record<string, SQLOutputValue>;

/** The emails and wallets the reader has proved are theirs, in lower case. */
export type Identity = { emails: string[]; wallets: string[] };
const UNPROVEN: Identity = { emails: [], wallets: [] };

const short = (address: string) => `${address.slice(0, 6)}…${address.slice(-4)}`;
const masked = (email: string) => email.replace(/^(.)[^@]*/, "$1•••");

function isFor(row: Row, user: UserRow | null, identity: Identity) {
  if (row.only_email) return identity.emails.includes(String(row.only_email));
  if (row.only_wallet) return Boolean(user) && [...identity.wallets, ...linkedWallets(user!)].includes(String(row.only_wallet) as `0x${string}`);
  return true;
}

export function requireRecipient(row: Row, user: UserRow, identity: Identity) {
  if (isFor(row, user, identity)) return;
  throw new DeskError(row.only_email
    ? `This card is for ${masked(String(row.only_email))}. Sign in with that email to claim it.`
    : `This card is for the wallet ${short(String(row.only_wallet))}. Link it to your account to claim.`, 403);
}

const feeFor = (index: Index, cents: number, payerId: string, now: number) =>
  index.ownerId && index.ownerId !== payerId ? creatorFeeCents(cents, currentFee(index, now)) : 0;

function priceOf(index: Index, stocks: Stock[]) {
  const prices = pricesFrom(stocks, index.priceFactors ?? {});
  if (index.positions.some(({ symbol }) => !(prices[symbol] > 0))) return null;
  const { nav } = valueOf(index.positions, index.cash, prices);
  return nav > 0 && Number.isFinite(nav) ? nav : null;
}

const MISSING = "This card doesn’t exist. Check the link with whoever sent it.";

const credit = (accountId: SQLOutputValue, cents: number) =>
  db().prepare("UPDATE accounts SET cents = cents + ? WHERE id = ?").run(cents, accountId);

export function storedCard(code: string) {
  const row = db().prepare("SELECT c.*, a.handle FROM cards c JOIN accounts a ON a.id = c.sender_id WHERE c.code = ?").get(code);
  if (!row) throw new DeskError(MISSING, 404);
  return row;
}

function viewCard(row: Row, user: UserRow | null, stocks: Stock[], identity: Identity, now: number): GiftCardView {
  const mine = user?.id === row.sender_id;
  const yours = isFor(row, user, identity);
  const indexIds = JSON.parse(String(row.index_ids)) as string[];
  const claim = user && (row.claimer_id === user.id ? { index_id: indexIds[0], at: row.claimed_at }
    : db().prepare("SELECT index_id, at FROM card_claims WHERE code = ? AND account_id = ?").get(row.code, user.id));
  // What was written to one person is not for whoever else finds the link.
  const open = mine || yours || Boolean(claim);
  const only = String(row.only_email ?? row.only_wallet ?? "");
  const faces = indexIds.flatMap((id) => {
    const index = readPublicIndex(id, stocks, now);
    return index ? [cardFace(index, stocks, pricesFrom(stocks, index.priceFactors ?? {}))] : [];
  });
  return {
    code: String(row.code), cents: Number(row.cents), copies: Number(row.copies), remaining: Number(row.remaining),
    design: String(row.design) as CardDesign, to: String(row.recipient), from: String(row.sender_name), sender: String(row.handle),
    message: open ? String(row.message) : "", details: open ? JSON.parse(String(row.details)) as CardDetail[] : [], faces,
    createdAt: Number(row.created_at), closed: row.closed_at !== null, mine, link: row.link as GiftCardView["link"],
    only: only ? {
      kind: row.only_email ? "email" : "wallet", yours, label: row.only_wallet ? short(only) : mine ? only : masked(only),
      ...(row.only_wallet && yours && { wallet: only as `0x${string}` }),
    } : null,
    claim: claim ? { indexId: String(claim.index_id), at: Number(claim.at) } : null,
  };
}

export function readCard(code: string, user: UserRow | null, stocks: Stock[], identity = UNPROVEN, now = Date.now()) {
  const row = storedCard(code);
  if (row.chain_state === "pending" && row.sender_id !== user?.id) throw new DeskError(MISSING, 404);
  return viewCard(row, user, stocks, identity, now);
}

export function listCards(user: UserRow, stocks: Stock[], identity = UNPROVEN, now = Date.now()) {
  const query = (sql: string, ...values: string[]) => db()
    .prepare(`SELECT c.*, a.handle FROM cards c JOIN accounts a ON a.id = c.sender_id ${sql}`)
    .all(...values).map((row) => viewCard(row, user, stocks, identity, now));
  const wallets = [...new Set<string>([...identity.wallets, ...linkedWallets(user)])];
  const any = (values: string[]) => values.map(() => "?").join(",") || "NULL";
  return {
    sent: query("WHERE c.sender_id = ? AND c.chain_state IS NOT 'pending' ORDER BY c.created_at DESC", user.id),
    received: query(`LEFT JOIN card_claims k ON k.code = c.code AND k.account_id = ?
      WHERE k.account_id IS NOT NULL OR c.claimer_id = ? ORDER BY COALESCE(k.at, c.claimed_at) DESC`, user.id, user.id),
    // A card with a link key is left out: its key travels only in the link, so it can't be claimed from here.
    waiting: query(`WHERE c.remaining > 0 AND c.link IS NULL AND c.sender_id <> ?
      AND (c.only_email IN (${any(identity.emails)}) OR c.only_wallet IN (${any(wallets)})) ORDER BY c.created_at DESC`,
    user.id, ...identity.emails, ...wallets),
  };
}

export function createCard(user: UserRow, input: NewCard, stocks: Stock[], now = Date.now()) {
  return atomic(() => {
    const only = input.only ? parseRecipient(input.only) : null;
    const terms = [JSON.stringify(input.indexIds), input.cents, input.copies, only && "email" in only ? only.email : null, only && "wallet" in only ? only.wallet : null, input.link ?? null];
    const previous = db().prepare("SELECT code, index_ids, cents, copies, only_email, only_wallet, link FROM cards WHERE request_id = ? AND sender_id = ?").get(input.requestId, user.id);
    if (previous) {
      const { code, ...made } = previous;
      if (Object.values(made).some((value, i) => value !== terms[i])) throw new DeskError("This card was already sent with other details. You’ll find it under Cards.", 409);
      return readCard(String(code), user, stocks, UNPROVEN, now);
    }
    const indexes = input.indexIds.map(storedIndex);
    if (indexes.some((index) => priceOf(index, stocks) === null)) throw new DeskError("A quote is temporarily unavailable.");
    // The dearest creator fee among the indexes is set aside per card; the difference comes back on each claim.
    const fee = input.link ? 0 : Math.max(...indexes.map((index) => feeFor(index, input.cents, user.id, now)));
    if (fee > input.feeCents) throw new DeskError("The creator fee changed. Review the card again.", 409);
    if (!input.link) {
      const total = (input.cents + fee) * input.copies;
      const debit = db().prepare("UPDATE accounts SET cents = cents - ? WHERE id = ? AND cents >= ?").run(total, user.id, total);
      if (!debit.changes) throw new DeskError("This costs more than your buying power.");
    }
    const code = randomBytes(12).toString("base64url");
    db().prepare(`
      INSERT INTO cards (code, request_id, sender_id, index_ids, cents, fee_cents, copies, remaining, design, recipient, sender_name, message, details, created_at,
        only_email, only_wallet, link, chain_state)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(code, input.requestId, user.id, JSON.stringify(input.indexIds), input.cents, fee, input.copies, input.copies, input.design,
      input.to, input.from, input.message, JSON.stringify(input.details), now,
      only && "email" in only ? only.email : null, only && "wallet" in only ? only.wallet : null, input.link, input.link ? "pending" : null);
    return readCard(code, user, stocks, UNPROVEN, now);
  });
}

export function requireClaimable(row: Row, user: UserRow, identity: Identity) {
  if (row.sender_id === user.id) throw new DeskError("This is your own card. Send the link to someone else.", 409);
  if (row.closed_at !== null) throw new DeskError("The sender took this card back.", 410);
  if (Number(row.remaining) < 1) throw new DeskError("Every card on this link has been claimed.", 410);
  requireRecipient(row, user, identity);
}

/** Buys the card's index for `user`, choosing at random when it holds several. Claiming twice returns the first claim. */
export function claimCard(user: UserRow, code: string, stocks: Stock[], identity = UNPROVEN, now = Date.now()) {
  return atomic(() => {
    const row = storedCard(code);
    const connection = db();
    if (connection.prepare("SELECT 1 FROM card_claims WHERE code = ? AND account_id = ?").get(code, user.id)) {
      return viewCard(row, user, stocks, identity, now);
    }
    if (row.link) throw new DeskError("Open this card from its full link to claim it.", 409);
    requireClaimable(row, user, identity);

    const options = (JSON.parse(String(row.index_ids)) as string[]).map(storedIndex)
      .flatMap((index) => { const price = priceOf(index, stocks); return price === null ? [] : [{ index, price }]; });
    if (!options.length) throw new DeskError("A quote is temporarily unavailable. Your card is safe, so try again soon.", 503);
    const { index, price } = options[randomInt(options.length)];

    const cents = Number(row.cents);
    const reserved = Number(row.fee_cents);
    const fee = index.ownerId === user.id ? 0 : Math.min(reserved, feeFor(index, cents, String(row.sender_id), now));
    if (fee && index.ownerId) credit(index.ownerId, fee);
    if (reserved > fee) credit(row.sender_id, reserved - fee);

    const units = cents / 100 / price;
    const orderId = randomUUID();
    connection.prepare(`
      INSERT INTO positions VALUES (?, ?, ?, ?) ON CONFLICT(account_id, index_id)
      DO UPDATE SET units = units + excluded.units, cost_cents = cost_cents + excluded.cost_cents
    `).run(user.id, index.id, units, cents);
    connection.prepare("INSERT INTO orders VALUES (?, ?, ?, 'buy', ?, ?, ?, ?, ?)")
      .run(orderId, user.id, index.id, cents, fee, units, price, now);
    connection.prepare("INSERT INTO card_claims VALUES (?, ?, ?, ?, ?)").run(code, user.id, index.id, orderId, now);
    connection.prepare("UPDATE cards SET remaining = remaining - 1 WHERE code = ?").run(code);
    return readCard(code, user, stocks, identity, now);
  });
}

/** Stops the link and returns the money for every unclaimed card to the sender. */
export function takeBackCard(user: UserRow, code: string, stocks: Stock[], now = Date.now()) {
  return atomic(() => {
    const row = storedCard(code);
    if (row.sender_id !== user.id) throw new DeskError("Only the sender can take back a card.", 403);
    if (row.link) throw new DeskError("Take this card back from the wallet that paid for it.", 409);
    if (row.closed_at !== null) return viewCard(row, user, stocks, UNPROVEN, now);
    if (Number(row.remaining) < 1) throw new DeskError("Every card on this link has been claimed.", 409);
    credit(user.id, (Number(row.cents) + Number(row.fee_cents)) * Number(row.remaining));
    db().prepare("UPDATE cards SET closed_at = ?, remaining = 0 WHERE code = ?").run(now, code);
    return readCard(code, user, stocks, UNPROVEN, now);
  });
}

/** What the MandateCards contract says about a card, for `saveChainCard`. */
export type ChainCard = { state: "ready" | "claimed" | "taken-back"; cents: number; recipient: string };

export function saveChainCard(code: string, card: ChainCard, claimerId?: string, now = Date.now()) {
  const claimer = card.state !== "claimed" ? null
    : claimerId ?? db().prepare("SELECT account_id FROM wallets WHERE address = ?").get(card.recipient.toLowerCase())?.account_id ?? null;
  db().prepare(`
    UPDATE cards SET chain_state = ?, cents = ?, remaining = ?,
      claimer_id = COALESCE(claimer_id, ?), claimed_at = COALESCE(claimed_at, ?), closed_at = COALESCE(closed_at, ?)
    WHERE code = ? AND link IS NOT NULL
  `).run(card.state, card.cents, card.state === "ready" ? 1 : 0, claimer, card.state === "claimed" ? now : null,
    card.state === "taken-back" ? now : null, code);
}

/** Cards whose payment this sender started but never confirmed here, for example because the tab was closed. The ones checked longest ago come first. */
export const unconfirmedCards = (user: UserRow) => db().prepare(`
  SELECT c.code FROM cards c LEFT JOIN card_checks k ON k.code = c.code
  WHERE c.sender_id = ? AND c.chain_state = 'pending' ORDER BY COALESCE(k.at, 0), c.created_at DESC
`).all(user.id).map((row) => String(row.code));

export function markChecked(codes: string[], now = Date.now()) {
  const save = db().prepare("INSERT INTO card_checks VALUES (?, ?) ON CONFLICT(code) DO UPDATE SET at = excluded.at");
  atomic(() => codes.forEach((code) => save.run(code, now)));
}
