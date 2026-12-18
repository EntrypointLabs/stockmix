import { createHash, randomBytes, randomUUID, scryptSync, timingSafeEqual } from "node:crypto";
import { mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, resolve } from "node:path";
import { DatabaseSync, type SQLOutputValue } from "node:sqlite";
import { z } from "zod";
import { applyProposal, checkMandate, valueOf } from "./engine";
import { currentFee, feeBpsSchema, planFeeChange } from "./fees";
import { loadHistory } from "./history";
import { LIVE } from "./network";
import { tokenUsd } from "./swaps";
import { canSeeBasket, redactIndex, withCurrentFee, type Reader } from "./gate";
import { creatorFeeCents, draftIndex, LAUNCH_PRICE, pricesFrom, settle, STARTING_USDC, type Account, type CreatorIndex, type Desk, type Index, type IndexCoin, type Order } from "./index-model";
import { REMIX_UNLOCK_CENTS } from "./remix";
import { seedIndexes } from "./seeds";
import { snapshotSchema } from "./shared-index";
import { exactPct, slug } from "./format";
import type { Stock } from "./universe";

type Row = Record<string, SQLOutputValue>;
export type UserRow = { id: string; email: string; handle: string; password: string; cents: number };
let database: DatabaseSync | undefined;
/** Test accounts start with money to try the app; real ones hold only what is in their wallet. */
const STARTING_CENTS = LIVE ? 0 : STARTING_USDC * 100;

/**
 * True when the database is synced to Vercel Blob, so every serverless instance shares one copy. A connected store
 * sets BLOB_STORE_ID (signed in with the deployment's OIDC token) or, on older stores, BLOB_READ_WRITE_TOKEN.
 */
export function usesBlobDatabase() {
  return Boolean(process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID) && !process.env.MANDATE_DEMO_DB;
}

/** True on Vercel when state lives only in one function instance's temporary disk. */
export function usesTemporaryDatabase() {
  const environment = process.env.VERCEL_ENV;
  return (environment === "preview" || environment === "production") && !process.env.MANDATE_DEMO_DB && !usesBlobDatabase();
}

/** Real trades and test trades never share a database. */
const NAME = LIVE ? "mandate-desk-live" : "mandate-desk";
const DATABASE_FILE = process.env.MANDATE_DEMO_DB ?? (process.env.VERCEL_ENV
  ? resolve(tmpdir(), `${NAME}.sqlite`)
  : resolve(".mandate-data", LIVE ? "desk-live.sqlite" : "desk.sqlite"));

export function databaseFile() {
  return DATABASE_FILE;
}

/** Closes the open connection so the next query reopens the file, e.g. after it was replaced. */
export function closeDatabase() {
  database?.close();
  database = undefined;
}

export function db() {
  if (database) return database;
  const file = databaseFile();
  if (file !== ":memory:") mkdirSync(dirname(file), { recursive: true });
  const connection = new DatabaseSync(file);
  // A Blob-synced database is uploaded as one file, so keep all committed state in the main file.
  connection.exec(`
    PRAGMA busy_timeout = 5000;
    PRAGMA journal_mode = ${usesBlobDatabase() ? "DELETE" : "WAL"};
    CREATE TABLE IF NOT EXISTS accounts (
      id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, handle TEXT NOT NULL UNIQUE COLLATE NOCASE,
      password TEXT NOT NULL, cents INTEGER NOT NULL CHECK(cents >= 0)
    );
    CREATE TABLE IF NOT EXISTS profiles (
      account_id TEXT PRIMARY KEY REFERENCES accounts(id), name TEXT, avatar TEXT, onboarded INTEGER
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES accounts(id), expires INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS indexes (
      id TEXT PRIMARY KEY, owner_id TEXT REFERENCES accounts(id), document TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS positions (
      account_id TEXT NOT NULL REFERENCES accounts(id), index_id TEXT NOT NULL REFERENCES indexes(id),
      units REAL NOT NULL CHECK(units > 0), cost_cents INTEGER NOT NULL CHECK(cost_cents >= 0),
      PRIMARY KEY(account_id, index_id)
    );
    CREATE TABLE IF NOT EXISTS orders (
      id TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES accounts(id), index_id TEXT NOT NULL REFERENCES indexes(id),
      side TEXT NOT NULL CHECK(side IN ('buy', 'sell')), cents INTEGER NOT NULL, fee INTEGER NOT NULL,
      units REAL NOT NULL, price REAL NOT NULL, at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS orders_by_account ON orders(account_id, at);
    CREATE INDEX IF NOT EXISTS orders_by_index ON orders(index_id);
    CREATE INDEX IF NOT EXISTS positions_by_index ON positions(index_id);
    CREATE TABLE IF NOT EXISTS wallets (
      address TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES accounts(id), linked_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS wallet_challenges (
      account_id TEXT PRIMARY KEY REFERENCES accounts(id), address TEXT NOT NULL, message TEXT NOT NULL, expires INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS vault_access (
      account_id TEXT NOT NULL REFERENCES accounts(id), index_id TEXT NOT NULL REFERENCES indexes(id), at INTEGER NOT NULL,
      PRIMARY KEY(account_id, index_id)
    );
    CREATE TABLE IF NOT EXISTS basket_unlocks (
      account_id TEXT NOT NULL REFERENCES accounts(id), index_id TEXT NOT NULL REFERENCES indexes(id),
      cents INTEGER NOT NULL, at INTEGER NOT NULL, tx TEXT NOT NULL UNIQUE, to_creator INTEGER NOT NULL,
      PRIMARY KEY(account_id, index_id)
    );
    CREATE INDEX IF NOT EXISTS basket_unlocks_by_index ON basket_unlocks(index_id);
    CREATE TABLE IF NOT EXISTS unlock_quotes (
      account_id TEXT NOT NULL REFERENCES accounts(id), index_id TEXT NOT NULL REFERENCES indexes(id),
      payee TEXT NOT NULL, to_creator INTEGER NOT NULL, PRIMARY KEY(account_id, index_id, payee)
    );
    CREATE TABLE IF NOT EXISTS cards (
      code TEXT PRIMARY KEY, request_id TEXT NOT NULL UNIQUE, sender_id TEXT NOT NULL REFERENCES accounts(id),
      index_ids TEXT NOT NULL, cents INTEGER NOT NULL CHECK(cents > 0), fee_cents INTEGER NOT NULL CHECK(fee_cents >= 0),
      copies INTEGER NOT NULL, remaining INTEGER NOT NULL CHECK(remaining >= 0), design TEXT NOT NULL,
      recipient TEXT NOT NULL, sender_name TEXT NOT NULL, message TEXT NOT NULL, details TEXT NOT NULL,
      created_at INTEGER NOT NULL, closed_at INTEGER, only_email TEXT, only_wallet TEXT,
      link TEXT UNIQUE, chain_state TEXT, claimer_id TEXT REFERENCES accounts(id), claimed_at INTEGER
    );
    CREATE TABLE IF NOT EXISTS card_checks (code TEXT PRIMARY KEY REFERENCES cards(code), at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS cards_by_sender ON cards(sender_id, created_at);
    CREATE INDEX IF NOT EXISTS cards_by_email ON cards(only_email);
    CREATE INDEX IF NOT EXISTS cards_by_wallet ON cards(only_wallet);
    CREATE INDEX IF NOT EXISTS cards_by_claimer ON cards(claimer_id);
    CREATE TABLE IF NOT EXISTS card_claims (
      code TEXT NOT NULL REFERENCES cards(code), account_id TEXT NOT NULL REFERENCES accounts(id),
      index_id TEXT NOT NULL REFERENCES indexes(id), order_id TEXT NOT NULL UNIQUE REFERENCES orders(id), at INTEGER NOT NULL,
      PRIMARY KEY(code, account_id)
    );
    CREATE INDEX IF NOT EXISTS card_claims_by_account ON card_claims(account_id, at);
    CREATE INDEX IF NOT EXISTS wallets_by_account ON wallets(account_id);
    CREATE TABLE IF NOT EXISTS follows (
      follower_id TEXT NOT NULL REFERENCES accounts(id), followed_id TEXT NOT NULL REFERENCES accounts(id), at INTEGER NOT NULL,
      PRIMARY KEY(follower_id, followed_id)
    );
    CREATE INDEX IF NOT EXISTS follows_by_followed ON follows(followed_id);
    CREATE TABLE IF NOT EXISTS feed_seen (account_id TEXT PRIMARY KEY REFERENCES accounts(id), at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS posts (
      id TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES accounts(id), index_id TEXT NOT NULL REFERENCES indexes(id),
      order_id TEXT NOT NULL UNIQUE REFERENCES orders(id), side TEXT NOT NULL, note TEXT NOT NULL, price REAL NOT NULL, at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS posts_by_account ON posts(account_id, at);
    CREATE TABLE IF NOT EXISTS copies (order_id TEXT PRIMARY KEY REFERENCES orders(id), post_id TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS copies_by_post ON copies(post_id);
    CREATE VIEW IF NOT EXISTS feed_events AS
      SELECT 'index-' || id AS id, 'publish' AS kind, owner_id AS account_id, id AS index_id,
        json_extract(document, '$.description') AS note, ${LAUNCH_PRICE} AS price, json_extract(document, '$.createdAt') AS at
      FROM indexes WHERE owner_id IS NOT NULL
      UNION ALL SELECT id, side, account_id, index_id, note, price, at FROM posts;
    CREATE TABLE IF NOT EXISTS swaps (
      id TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES accounts(id), index_id TEXT NOT NULL REFERENCES indexes(id),
      side TEXT NOT NULL CHECK(side IN ('buy', 'sell')), wallet TEXT NOT NULL, fee_receiver TEXT, copy_of TEXT, price REAL NOT NULL,
      units REAL NOT NULL, cost_cents INTEGER NOT NULL, legs TEXT NOT NULL, created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS swaps_by_account ON swaps(account_id, created_at);
    CREATE TABLE IF NOT EXISTS fills (
      tx TEXT PRIMARY KEY, swap_id TEXT NOT NULL REFERENCES swaps(id), symbol TEXT NOT NULL,
      state TEXT NOT NULL CHECK(state IN ('sent', 'filled', 'failed')), usdc TEXT, fee TEXT, stock TEXT, at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS fills_by_swap ON fills(swap_id);
    CREATE TABLE IF NOT EXISTS leg_holds (
      swap_id TEXT NOT NULL REFERENCES swaps(id), symbol TEXT NOT NULL, usdc INTEGER NOT NULL, at INTEGER NOT NULL,
      dropped INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS leg_holds_by_swap ON leg_holds(swap_id, symbol);
    CREATE TABLE IF NOT EXISTS lots (
      account_id TEXT NOT NULL REFERENCES accounts(id), wallet TEXT NOT NULL, index_id TEXT NOT NULL REFERENCES indexes(id),
      symbol TEXT NOT NULL, token TEXT NOT NULL, amount TEXT NOT NULL, PRIMARY KEY(account_id, wallet, index_id, symbol)
    );
    CREATE TABLE IF NOT EXISTS gas_drips (account_id TEXT PRIMARY KEY REFERENCES accounts(id), count INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS index_coins (
      index_id TEXT PRIMARY KEY REFERENCES indexes(id), address TEXT NOT NULL UNIQUE, symbol TEXT NOT NULL,
      name TEXT NOT NULL, creator TEXT NOT NULL, tx TEXT NOT NULL, at INTEGER NOT NULL
    );
  `);
  const insert = connection.prepare("INSERT OR IGNORE INTO indexes VALUES (?, NULL, ?)");
  seedIndexes().forEach((index) => insert.run(index.id, JSON.stringify(index)));
  database = connection;
  return connection;
}

export function atomic<T>(operation: () => T): T {
  const connection = db();
  connection.exec("BEGIN IMMEDIATE");
  try {
    const result = operation();
    connection.exec("COMMIT");
    return result;
  } catch (error) {
    connection.exec("ROLLBACK");
    throw error;
  }
}

export class DeskError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

const tokenHash = (token: string) => createHash("sha256").update(token).digest("hex");
export const SESSION_AGE = 60 * 60 * 24 * 7;

export function getAccount(token: string | undefined) {
  if (!token || !/^[a-f\d]{64}$/.test(token)) return null;
  return (db().prepare(`
    SELECT a.* FROM accounts a JOIN sessions s ON a.id = s.account_id
    WHERE s.token = ? AND s.expires > ?
  `).get(tokenHash(token), Date.now()) as UserRow | undefined) ?? null;
}

export function endSession(token: string | undefined) {
  if (token) db().prepare("DELETE FROM sessions WHERE token = ?").run(tokenHash(token));
}

function digest(password: string, salt: string) {
  return scryptSync(password, salt, 64);
}

export function signIn(input: { email: string; password: string; handle?: string }, previousToken?: string) {
  const { email, password, handle } = input;
  const existing = db().prepare("SELECT * FROM accounts WHERE email = ?").get(email) as UserRow | undefined;
  let accountId: string;
  if (handle) {
    if (existing || db().prepare("SELECT 1 FROM accounts WHERE handle = ?").get(handle)) {
      throw new DeskError("That email or username is already registered.", 409);
    }
    if (handle === "mandate") throw new DeskError("Choose a different username.");
    const salt = randomBytes(16).toString("hex");
    accountId = randomUUID();
    const inserted = db().prepare("INSERT OR IGNORE INTO accounts VALUES (?, ?, ?, ?, ?)")
      .run(accountId, email, handle, `${salt}:${digest(password, salt).toString("hex")}`, STARTING_CENTS);
    if (!inserted.changes) throw new DeskError("That email or username is already registered.", 409);
  } else {
    const [salt, hash] = (existing?.password.includes(":") ? existing.password.split(":") : undefined) ?? ["missing-account", "00".repeat(64)];
    if (!timingSafeEqual(digest(password, salt), Buffer.from(hash, "hex")) || !existing) {
      throw new DeskError("Email or password is incorrect.", 401);
    }
    accountId = existing.id;
  }

  return issueSession(accountId, previousToken);
}

function issueSession(accountId: string, previousToken?: string) {
  const token = randomBytes(32).toString("hex");
  atomic(() => {
    endSession(previousToken);
    db().prepare("DELETE FROM sessions WHERE expires <= ?").run(Date.now());
    db().prepare("INSERT INTO sessions VALUES (?, ?, ?)").run(tokenHash(token), accountId, Date.now() + SESSION_AGE * 1000);
  });
  return token;
}

const privyFingerprint = (appId: string, subject: string) => tokenHash(`${appId}/${subject}`);
export const privyAccountId = (appId: string, subject: string) => `privy-${privyFingerprint(appId, subject)}`;

export function signInWithPrivy(appId: string, subject: string, previousToken?: string) {
  const fingerprint = privyFingerprint(appId, subject);
  const accountId = privyAccountId(appId, subject);
  const email = `${fingerprint}@privy.invalid`;
  for (let attempt = 0; attempt < 5; attempt++) {
    if (db().prepare("SELECT 1 FROM accounts WHERE id = ?").get(accountId)) {
      return issueSession(accountId, previousToken);
    }
    const handle = `member_${fingerprint.slice(attempt * 3, attempt * 3 + 12)}`;
    const created = db().prepare("INSERT OR IGNORE INTO accounts VALUES (?, ?, ?, ?, ?)")
      .run(accountId, email, handle, "privy", STARTING_CENTS);
    if (created.changes) return issueSession(accountId, previousToken);
  }
  throw new DeskError("Couldn’t create your Stockmix profile. Try again.", 409);
}

/** Saves the display name and photo. `finish` marks first-sign-in setup as done. Pass avatar null to remove it. */
export function saveProfile(user: UserRow, input: { name?: string; avatar?: string | null; finish?: boolean }) {
  const current = db().prepare("SELECT name, avatar, onboarded FROM profiles WHERE account_id = ?").get(user.id);
  const name = input.name !== undefined ? input.name.trim() || null : current?.name ?? null;
  const avatar = input.avatar !== undefined ? input.avatar : current?.avatar ?? null;
  const onboarded = input.finish ? 1 : Number(current?.onboarded ?? 0);
  db().prepare("INSERT INTO profiles VALUES (?, ?, ?, ?) ON CONFLICT(account_id) DO UPDATE SET name = excluded.name, avatar = excluded.avatar, onboarded = excluded.onboarded")
    .run(user.id, name, avatar, onboarded);
}

/** Changes the account's username, and the creator name on every index it published. Index ids keep the old name. */
export function renameAccount(user: UserRow, handle: string) {
  if (handle === user.handle) return;
  if (handle === "mandate" || handle.startsWith("member_")) throw new DeskError("Choose a different username.");
  atomic(() => {
    const taken = db().prepare("SELECT 1 FROM accounts WHERE handle = ? AND id <> ?").get(handle, user.id);
    if (taken) throw new DeskError("That username is taken.", 409);
    db().prepare("UPDATE accounts SET handle = ? WHERE id = ?").run(handle, user.id);
    db().prepare("UPDATE indexes SET document = json_set(document, '$.creator', ?) WHERE owner_id = ?").run(handle, user.id);
  });
}

export function storedIndex(id: string) {
  const row = db().prepare("SELECT document FROM indexes WHERE id = ?").get(id);
  if (!row) throw new DeskError("This index is unavailable.", 404);
  return JSON.parse(String(row.document)) as Index;
}

export function asOrder(row: Row): Order {
  return {
    id: String(row.id), indexId: String(row.index_id), indexName: String(row.index_name),
    side: row.side === "sell" ? "sell" : "buy", amount: Number(row.cents) / 100,
    // The sender of a gift card paid its creator fee, so the person who claimed it sees none.
    fee: row.gift ? 0 : Number(row.fee) / 100, ...(row.gift ? { gift: true } : {}),
    units: Number(row.units), price: Number(row.price), at: Number(row.at),
  };
}

const asCoin = (row: Row): IndexCoin => ({
  address: String(row.address) as `0x${string}`, symbol: String(row.symbol), name: String(row.name),
  creator: String(row.creator) as `0x${string}`, launchedAt: Number(row.at),
});

/** Every index's coin, by index id. */
function indexCoins() {
  return new Map(db().prepare("SELECT * FROM index_coins").all().map((row) => [String(row.index_id), asCoin(row)]));
}

/** The index with its full basket, for its creator only. */
export function ownedIndex(user: UserRow, id: string) {
  const index = storedIndex(id);
  if (!index.ownerId || index.ownerId !== user.id) throw new DeskError("Only the creator can manage this index.", 403);
  return index;
}

export function indexCoin(indexId: string) {
  const row = db().prepare("SELECT * FROM index_coins WHERE index_id = ?").get(indexId);
  return row ? asCoin(row) : null;
}

/** Records the coin the creator launched for their index. An index has one coin, and a coin belongs to one index. */
export function saveIndexCoin(user: UserRow, indexId: string, coin: Omit<IndexCoin, "launchedAt"> & { tx: string }, now = Date.now()) {
  atomic(() => {
    const index = ownedIndex(user, indexId);
    const address = coin.address.toLowerCase();
    const existing = db().prepare("SELECT index_id, address FROM index_coins WHERE index_id = ? OR address = ?").get(index.id, address);
    if (existing?.index_id === index.id && existing.address === address) return;
    if (existing) throw new DeskError(existing.index_id === index.id ? "This index already has a coin." : "That coin belongs to another index.", 409);
    db().prepare("INSERT INTO index_coins VALUES (?, ?, ?, ?, ?, ?, ?)")
      .run(index.id, address, coin.symbol, coin.name, coin.creator.toLowerCase(), coin.tx.toLowerCase(), now);
  });
}

/** Who `user` is for gating: the indexes they hold now and the ones they have ever bought. */
function readerOf(user: UserRow | null): Reader {
  if (!user) return null;
  const connection = db();
  const ids = (sql: string) => new Set(connection.prepare(sql).all(user.id).map((row) => String(row.index_id)));
  return {
    id: user.id,
    holds: ids("SELECT index_id FROM positions WHERE account_id = ?"),
    // Demo purchases, plus indexes unlocked by holding vault shares in a linked wallet.
    bought: ids(`SELECT DISTINCT index_id FROM orders WHERE account_id = ?1 AND side = 'buy'
      UNION SELECT index_id FROM vault_access WHERE account_id = ?1`),
    unlocked: ids("SELECT index_id FROM basket_unlocks WHERE account_id = ?"),
  };
}

/** The index as `reader` may see it: the current fee applied, and the basket redacted unless they're entitled. */
export function viewIndex(index: Index, reader: Reader, stocks: Stock[], now = Date.now()): Index {
  loadHistory(stocks);
  const current = withCurrentFee(index, now);
  if (canSeeBasket(current, reader)) return current;
  return redactIndex(current, pricesFrom(stocks, index.priceFactors ?? {}), pricesFrom(stocks, {}));
}

/**
 * Positions bought as real stocks are worth what those stocks are, which isn't the index's own performance when only
 * some of them were bought. Their units are worked out from the stocks held, and stored units are used for the rest.
 */
const SUPPLY = `COUNT(p.account_id) AS holders, COALESCE(SUM(CASE WHEN EXISTS
  (SELECT 1 FROM lots l WHERE l.account_id = p.account_id AND l.index_id = p.index_id) THEN 0 ELSE p.units END), 0) AS supply`;

/** Units of `index` that `lots` (raw amounts by stock) are worth. */
function unitsOf(index: Index, lots: { symbol: string; amount: number }[], stocks: Stock[]) {
  if (!lots.length) return 0;
  const prices = pricesFrom(stocks, index.priceFactors ?? {});
  const { nav } = valueOf(index.positions, index.cash, prices);
  return nav > 0 ? lots.reduce((sum, { symbol, amount }) => sum + tokenUsd(BigInt(Math.round(amount)), prices[symbol] ?? 0), 0) / nav : 0;
}

/** Everyone's stocks by the index they were bought for, or only one index's, as raw amounts. */
function lotTotals(indexId: string | null = null) {
  const totals = new Map<string, { symbol: string; amount: number }[]>();
  for (const row of db().prepare("SELECT index_id, symbol, SUM(CAST(amount AS REAL)) AS amount FROM lots WHERE ?1 IS NULL OR index_id = ?1 GROUP BY index_id, symbol").all(indexId)) {
    const id = String(row.index_id);
    totals.set(id, [...totals.get(id) ?? [], { symbol: String(row.symbol), amount: Number(row.amount) }]);
  }
  return totals;
}

function readIndex(row: Record<string, SQLOutputValue>, totals: ReturnType<typeof lotTotals>, stocks: Stock[]): Index {
  const index = JSON.parse(String(row.document)) as Index;
  return { ...index, holders: Number(row.holders), supply: Number(row.supply) + unitsOf(index, totals.get(index.id) ?? [], stocks) };
}

/** One index for a reader who isn't signed in, e.g. for link previews. */
export function readPublicIndex(id: string, stocks: Stock[], now = Date.now()) {
  const row = db().prepare(`
    SELECT i.document, ${SUPPLY} FROM indexes i LEFT JOIN positions p ON p.index_id = i.id WHERE i.id = ? GROUP BY i.id
  `).get(id);
  if (!row) return null;
  const coin = indexCoin(id);
  return viewIndex({ ...readIndex(row, lotTotals(id), stocks), ...(coin ? { coin } : {}) }, null, stocks, now);
}

/**
 * Everything the signed-in user (or a visitor, when `user` is null) may see. Gated baskets are redacted here,
 * on the server, so neither the API nor any page that renders this sends holdings to a reader without access.
 */
/** Whether the reader may see what an index holds. */
export const canRead = (user: UserRow, indexId: string) => canSeeBasket(storedIndex(indexId), readerOf(user));

export function readDesk(user: UserRow | null, stocks: Stock[], now = Date.now()): Desk {
  const connection = db();
  const reader = readerOf(user);
  const coins = indexCoins();
  const withCoin = (index: Index): Index => coins.has(index.id) ? { ...index, coin: coins.get(index.id) } : index;
  const totals = lotTotals();
  const stored = connection.prepare(`
    SELECT i.document, ${SUPPLY} FROM indexes i LEFT JOIN positions p ON p.index_id = i.id GROUP BY i.id
  `).all().map((row) => withCoin(readIndex(row, totals, stocks))).sort((a, b) => Number(Boolean(a.sample)) - Number(Boolean(b.sample)) || b.createdAt - a.createdAt);
  const indexes = stored.map((index) => viewIndex(index, reader, stocks, now));

  if (!user) return { account: null, usdc: 0, held: {}, orders: [], creator: [], indexes, wallets: [], following: [], feedUnseen: 0 };
  const profile = connection.prepare("SELECT name, avatar, onboarded FROM profiles WHERE account_id = ?").get(user.id);
  const account: Account = {
    id: user.id, email: user.password === "privy" ? "" : user.email, handle: user.handle,
    name: profile?.name ? String(profile.name) : null, avatar: profile?.avatar ? String(profile.avatar) : null,
    // Password accounts chose a username at sign-up; Privy accounts finish setup on /welcome.
    onboarded: Boolean(profile?.onboarded) || user.password !== "privy",
  };
  const held = Object.fromEntries(connection.prepare("SELECT * FROM positions WHERE account_id = ?").all(user.id)
    .map((row) => [row.index_id, { tokens: Number(row.units), cost: Number(row.cost_cents) / 100 }]));
  const orders = connection.prepare(`
    SELECT o.*, json_extract(i.document, '$.name') AS index_name,
      EXISTS(SELECT 1 FROM card_claims c WHERE c.order_id = o.id) AS gift FROM orders o
    JOIN indexes i ON i.id = o.index_id WHERE o.account_id = ? ORDER BY o.at DESC, o.rowid DESC
  `).all(user.id).map(asOrder);
  const creator: CreatorIndex[] = indexes.filter((index) => index.ownerId === user.id).map((index) => {
    const metrics = connection.prepare(`
      SELECT COALESCE(SUM(fee), 0) + (SELECT COALESCE(SUM(cents), 0) FROM basket_unlocks WHERE index_id = ?1 AND to_creator = 1) AS earnings,
        COALESCE(SUM(cents), 0) AS volume, COUNT(*) AS purchases
      FROM orders WHERE index_id = ?1 AND side = 'buy' AND account_id != ?2
    `).get(index.id, user.id);
    const lots = connection.prepare("SELECT account_id, symbol, CAST(amount AS REAL) AS amount FROM lots WHERE index_id = ?").all(index.id);
    const holders = connection.prepare(`
      SELECT a.handle, p.units, p.account_id FROM positions p JOIN accounts a ON p.account_id = a.id
      WHERE p.index_id = ? AND p.account_id != ? ORDER BY p.units DESC
    `).all(index.id, user.id).map((row) => {
      const own = lots.filter((lot) => lot.account_id === row.account_id).map((lot) => ({ symbol: String(lot.symbol), amount: Number(lot.amount) }));
      return { handle: String(row.handle), units: own.length ? unitsOf(index, own, stocks) : Number(row.units) };
    }).sort((a, b) => b.units - a.units);
    const recentPurchases = connection.prepare(`
      SELECT o.id, a.handle, o.cents, o.fee, o.at FROM orders o JOIN accounts a ON o.account_id = a.id
      WHERE o.index_id = ? AND o.side = 'buy' AND o.account_id != ?
      ORDER BY o.at DESC, o.rowid DESC LIMIT 10
    `).all(index.id, user.id).map((row) => ({
      id: String(row.id), handle: String(row.handle), amount: Number(row.cents) / 100, fee: Number(row.fee) / 100, at: Number(row.at),
    }));
    // Daily totals for the studio charts: the last 30 days of other accounts' buys and remix unlocks.
    const since = Date.now() - 30 * 86_400_000;
    const daily = connection.prepare(`
      SELECT CAST(at / 86400000 AS INTEGER) AS day, SUM(fee) AS fee, SUM(cents) AS cents, SUM(buy) AS buys FROM (
        SELECT at, fee, cents, 1 AS buy FROM orders WHERE index_id = ?1 AND side = 'buy' AND account_id != ?2 AND at >= ?3
        UNION ALL SELECT at, cents, 0, 0 FROM basket_unlocks WHERE index_id = ?1 AND to_creator = 1 AND at >= ?3
      ) GROUP BY day ORDER BY day
    `).all(index.id, user.id, since).map((row) => ({
      day: Number(row.day), fees: Number(row.fee) / 100, volume: Number(row.cents) / 100, buys: Number(row.buys),
    }));
    return { indexId: index.id, earnings: Number(metrics?.earnings) / 100, buyVolume: Number(metrics?.volume) / 100,
      purchases: Number(metrics?.purchases), holders, recentPurchases, daily };
  });
  return { account, usdc: Number(connection.prepare("SELECT cents FROM accounts WHERE id = ?").get(user.id)?.cents) / 100, held, orders, creator, indexes,
    wallets: linkedWallets(user), ...followState(user) };
}

/** Who the account follows, and how many of their posts are newer than its last look at the feed. */
function followState(user: UserRow) {
  const connection = db();
  return {
    following: connection.prepare("SELECT a.handle FROM follows f JOIN accounts a ON a.id = f.followed_id WHERE f.follower_id = ? ORDER BY f.at DESC")
      .all(user.id).map((row) => String(row.handle)),
    feedUnseen: Number(connection.prepare(`
      SELECT COUNT(*) AS n FROM feed_events e JOIN follows f ON f.followed_id = e.account_id AND f.follower_id = ?1
      WHERE e.at > max(f.at, COALESCE((SELECT at FROM feed_seen WHERE account_id = ?1), 0))
    `).get(user.id)?.n),
  };
}

const fraction = z.number().min(0).max(1);
export const publication = z.object({
  name: z.string().trim().min(1).max(32),
  prompt: z.string().trim().min(1).max(1200),
  themes: snapshotSchema.shape.themes,
  basket: z.object({
    cash: fraction,
    holdings: z.array(z.object({
      symbol: z.string().regex(/^[A-Z0-9][A-Z0-9.-]{0,14}$/),
      weight: fraction.refine((n) => n > 0),
      why: z.string().max(500),
      shapedBy: z.string().max(500),
    })).min(1).max(20),
    flags: snapshotSchema.shape.flags,
  }),
  mandate: z.object({
    maxWeight: fraction.refine((n) => n > 0), cashFloor: fraction,
    autoTrim: z.boolean(), maxAutoTrade: fraction,
    feeBps: feeBpsSchema,
  }),
  /** Show the full basket to everyone instead of only to buyers. */
  publicBasket: z.boolean().default(false),
  description: z.string().trim().max(200).optional(),
  /** The index this one was remixed from. */
  remixOf: z.string().min(1).max(120).optional(),
});

export function publishIndex(user: UserRow, input: z.infer<typeof publication>, stocks: Stock[]) {
  const { basket, mandate } = input;
  const prices = pricesFrom(stocks, {});
  const symbols = new Set(basket.holdings.map((h) => h.symbol));
  if (!slug(input.name) || basket.holdings.length !== symbols.size ||
      basket.holdings.some((h) => !Number.isFinite(prices[h.symbol]) || prices[h.symbol] <= 0 || h.weight > mandate.maxWeight + 1e-9) ||
      Math.abs(basket.cash + basket.holdings.reduce((sum, h) => sum + h.weight, 0) - 1) > 1e-6 ||
      mandate.cashFloor > basket.cash + 1e-9 || (mandate.autoTrim && mandate.maxAutoTrade <= 0)) {
    throw new DeskError("Review the allocation, stock availability and rebalance limits before publishing.");
  }
  const { publicBasket, description, remixOf, ...draft } = input;
  // Attribution is taken from the stored source, and only for a basket this creator was able to see.
  const source = remixOf ? storedIndex(remixOf) : null;
  if (source && !canSeeBasket(source, readerOf(user))) throw new DeskError("Unlock that index’s basket before remixing it.", 403);
  const index = draftIndex({ ...draft, creator: user.handle, prices, mandate: { ...mandate, tolerance: 0.01 } });
  index.id = `${user.handle}-${slug(input.name)}`;
  index.ownerId = user.id;
  index.publicBasket = publicBasket;
  if (description) index.description = description;
  if (source) index.remixOf = { id: source.id, name: source.name, creator: source.creator };
  const result = db().prepare("INSERT OR IGNORE INTO indexes VALUES (?, ?, ?)")
    .run(index.id, user.id, JSON.stringify(index));
  if (!result.changes) throw new DeskError("You already published an index with that name.", 409);
  return index;
}

type UnlockQuote = { payee: `0x${string}`; toCreator: boolean };

/**
 * Remembers who `user` was told to pay for this basket. A payment is checked against every recipient they were
 * quoted, so neither a newer quote nor the creator changing their linked wallets can strand one already sent.
 */
export function saveUnlockQuote(user: UserRow, indexId: string, quote: UnlockQuote) {
  db().prepare("INSERT OR REPLACE INTO unlock_quotes VALUES (?, ?, ?, ?)").run(user.id, indexId, quote.payee.toLowerCase(), quote.toCreator ? 1 : 0);
}

export function unlockQuotes(user: UserRow, indexId: string): UnlockQuote[] {
  return db().prepare("SELECT payee, to_creator FROM unlock_quotes WHERE account_id = ? AND index_id = ?").all(user.id, indexId)
    .map((row) => ({ payee: String(row.payee) as `0x${string}`, toCreator: Boolean(row.to_creator) }));
}

/** True once `user` has paid to unlock this basket. Unlike seeing it, this outlasts the creator's visibility setting. */
export function hasUnlock(user: UserRow, indexId: string) {
  return Boolean(db().prepare("SELECT 1 FROM basket_unlocks WHERE account_id = ? AND index_id = ?").get(user.id, indexId));
}

/**
 * Keeps a gated basket open for `user` after their unlock payment was verified on-chain. `tx` is that payment's
 * transaction, which can open one basket only; `toCreator` says whether it reached the creator's own wallet,
 * and so whether it counts as their earnings. A no-op when they have already paid for this basket.
 */
export function recordUnlock(user: UserRow, indexId: string, payment: { tx: string; toCreator: boolean }, now = Date.now()) {
  atomic(() => {
    const connection = db();
    const index = storedIndex(indexId);
    if (hasUnlock(user, index.id)) return;
    const tx = payment.tx.toLowerCase();
    if (connection.prepare("SELECT 1 FROM basket_unlocks WHERE tx = ?").get(tx)) {
      throw new DeskError("That payment already unlocked a basket.", 409);
    }
    connection.prepare("INSERT INTO basket_unlocks VALUES (?, ?, ?, ?, ?, ?)")
      .run(user.id, index.id, REMIX_UNLOCK_CENTS, now, tx, payment.toCreator ? 1 : 0);
    connection.prepare("DELETE FROM unlock_quotes WHERE account_id = ? AND index_id = ?").run(user.id, index.id);
  });
}

export const tradeOrder = z.object({
  orderId: z.uuid(), indexId: z.string().min(1).max(120), side: z.enum(["buy", "sell"]),
  cents: z.number().int().min(1).max(100_000_000), sellAll: z.boolean().optional(),
  quote: z.number().positive(),
  /** The creator fee the buyer was shown. The order is refused if the fee is now higher. */
  feeBps: feeBpsSchema.optional(),
  /** The feed post this buy copies. */
  copyOf: z.string().min(1).max(140).optional(),
});

export function placeOrder(user: UserRow, request: z.infer<typeof tradeOrder>, stocks: Stock[], now = Date.now()) {
  return atomic(() => {
    const connection = db();
    const index = storedIndex(request.indexId);
    const previous = connection.prepare("SELECT * FROM orders WHERE id = ? AND account_id = ?").get(request.orderId, user.id);
    if (previous) {
      if (previous.index_id !== index.id || previous.side !== request.side ||
          (!request.sellAll && previous.cents !== request.cents)) throw new DeskError("Use a new review for this order.", 409);
      return asOrder({ ...previous, index_name: index.name });
    }
    const prices = pricesFrom(stocks, index.priceFactors ?? {});
    const price = valueOf(index.positions, index.cash, prices).nav;
    if (!Number.isFinite(price) || price <= 0 || index.positions.some(({ symbol }) => !(prices[symbol] > 0))) {
      throw new DeskError("A quote is temporarily unavailable.");
    }
    if (Math.abs(price / request.quote - 1) > 0.005) {
      throw new DeskError("The quote moved. Open a new order review.", 409);
    }

    const previousPosition = connection.prepare("SELECT units, cost_cents FROM positions WHERE account_id = ? AND index_id = ?")
      .get(user.id, index.id);
    const held = Number(previousPosition?.units ?? 0);
    const cost = Number(previousPosition?.cost_cents ?? 0);
    let { cents } = request;
    let fee = 0;
    let units: number;
    if (request.side === "buy") {
      const feeBps = index.ownerId && index.ownerId !== user.id ? currentFee(index, now) : 0;
      // Never charge more than the fee the buyer saw when they reviewed the order.
      if (feeBps > (request.feeBps ?? 0)) throw new DeskError("The creator fee changed. Review the order again.", 409);
      fee = creatorFeeCents(cents, feeBps);
      const debit = connection.prepare("UPDATE accounts SET cents = cents - ? WHERE id = ? AND cents >= ?").run(cents + fee, user.id, cents + fee);
      if (!debit.changes) throw new DeskError("This order exceeds your buying power.");
      if (fee && index.ownerId) connection.prepare("UPDATE accounts SET cents = cents + ? WHERE id = ?").run(fee, index.ownerId);
      units = cents / 100 / price;
      connection.prepare(`
        INSERT INTO positions VALUES (?, ?, ?, ?) ON CONFLICT(account_id, index_id)
        DO UPDATE SET units = excluded.units, cost_cents = excluded.cost_cents
      `).run(user.id, index.id, held + units, cost + cents + fee);
    } else {
      const fullValue = Math.round(held * price * 100);
      if (!held || fullValue < 1 || (!request.sellAll && cents > fullValue)) {
        throw new DeskError("This order exceeds the value of your position.");
      }
      const sellAll = request.sellAll || cents === fullValue;
      if (sellAll) cents = fullValue;
      units = sellAll ? held : cents / 100 / price;
      if (sellAll) connection.prepare("DELETE FROM positions WHERE account_id = ? AND index_id = ?").run(user.id, index.id);
      else connection.prepare("UPDATE positions SET units = ?, cost_cents = ? WHERE account_id = ? AND index_id = ?")
        .run(held - units, Math.round(cost * (held - units) / held), user.id, index.id);
      connection.prepare("UPDATE accounts SET cents = cents + ? WHERE id = ?").run(cents, user.id);
    }
    const at = now;
    connection.prepare("INSERT INTO orders VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .run(request.orderId, user.id, index.id, request.side, cents, fee, units, price, at);
    return asOrder({ id: request.orderId, index_id: index.id, index_name: index.name, side: request.side, cents, fee, units, price, at });
  });
}

export function simulateIndex(user: UserRow, id: string, operation: { kind: "move"; symbol: string; factor: number } | { kind: "reset" | "approve" }, stocks: Stock[]) {
  atomic(() => {
    let index = storedIndex(id);
    if (index.ownerId !== user.id) throw new DeskError("Only the creator can manage this index.", 403);
    if (operation.kind === "move") {
      const { symbol, factor } = operation;
      if (!index.positions.some((position) => position.symbol === symbol)) throw new DeskError("Choose a holding in this index.");
      const next = (index.priceFactors?.[symbol] ?? 1) * factor;
      if (next < 0.01 || next > 100) throw new DeskError("Reset simulated prices before another move.");
      index.priceFactors = { ...index.priceFactors, [symbol]: next };
    } else if (operation.kind === "reset") {
      index.priceFactors = {};
    }
    const prices = pricesFrom(stocks, index.priceFactors ?? {});
    if (operation.kind === "approve") {
      const proposal = index.pending && checkMandate(index.positions, index.cash, prices, index.mandate);
      if (!proposal) throw new DeskError("There is no trim to approve.", 409);
      index = {
        ...index, ...applyProposal(index.positions, index.cash, prices, proposal), pending: null,
        log: [{ at: Date.now(), kind: "approved", text: `The creator approved trimming ${proposal.breaches.map((b) => b.symbol).join(", ")} back to ${exactPct(index.mandate.maxWeight)}.` }, ...index.log],
      };
    } else {
      index = settle(index, prices);
    }
    db().prepare("UPDATE indexes SET document = ? WHERE id = ?").run(JSON.stringify(index), id);
  });
}

export const indexSettings = z.union([
  z.object({ feeBps: feeBpsSchema }),
  z.object({ publicBasket: z.boolean() }),
]);

/** The creator changes the fee (see `planFeeChange`) or who can see the basket. Each change is logged. */
export function updateIndexSettings(user: UserRow, id: string, change: z.infer<typeof indexSettings>, now = Date.now()) {
  return atomic(() => {
    const index = storedIndex(id);
    if (!index.ownerId || index.ownerId !== user.id) throw new DeskError("Only the creator can manage this index.", 403);
    let next: Index;
    if ("feeBps" in change) {
      const plan = planFeeChange(index, change.feeBps, now);
      if ("error" in plan) throw new DeskError(plan.error);
      next = { ...index, mandate: { ...index.mandate, feeBps: plan.feeBps }, feeChange: plan.feeChange,
        log: [{ at: now, kind: "fee", text: plan.text }, ...index.log] };
    } else {
      if (Boolean(index.publicBasket) === change.publicBasket) throw new DeskError("Nothing to change.");
      next = { ...index, publicBasket: change.publicBasket, log: [{ at: now, kind: "visibility", text: change.publicBasket
        ? "The creator made the full basket public."
        : "The creator made the basket visible to buyers only." }, ...index.log] };
    }
    db().prepare("UPDATE indexes SET document = ? WHERE id = ?").run(JSON.stringify(next), id);
    return next;
  });
}

/*
 * Wallet linking. A buyer who buys through a vault has no demo order, so the gate can't see them. They link a
 * wallet by signing a challenge the server wrote (see vault-access.ts); the server then reads their vault shares
 * and records access here, which lasts after they redeem, like a demo purchase. One wallet links to one account,
 * so a single wallet's shares can't unlock baskets for many accounts.
 */

export const walletAddress = z.string().regex(/^0x[0-9a-fA-F]{40}$/).transform((value) => value.toLowerCase() as `0x${string}`);

export function linkedWallets(user: UserRow) {
  return db().prepare("SELECT address FROM wallets WHERE account_id = ? ORDER BY linked_at").all(user.id)
    .map((row) => String(row.address) as `0x${string}`);
}

export const MAX_GAS_DRIPS = 5;

/** True while the account may still receive a gas top-up. */
export function gasDripAllowed(user: UserRow) {
  return Number(db().prepare("SELECT count FROM gas_drips WHERE account_id = ?").get(user.id)?.count ?? 0) < MAX_GAS_DRIPS;
}

/** Counts one gas top-up against the account. */
export function recordGasDrip(user: UserRow) {
  db().prepare("INSERT INTO gas_drips VALUES (?, 1) ON CONFLICT(account_id) DO UPDATE SET count = count + 1").run(user.id);
}

/** Stores the one outstanding challenge for this account, replacing any earlier one. */
export function saveWalletChallenge(user: UserRow, address: string, message: string, expires: number) {
  db().prepare("INSERT OR REPLACE INTO wallet_challenges VALUES (?, ?, ?, ?)").run(user.id, address.toLowerCase(), message, expires);
}

/** The challenge this account was given for `address`, if it hasn't expired. */
export function walletChallengeFor(user: UserRow, address: string, now = Date.now()) {
  const row = db().prepare("SELECT message FROM wallet_challenges WHERE account_id = ? AND address = ? AND expires > ?")
    .get(user.id, address.toLowerCase(), now);
  return row ? String(row.message) : null;
}

/**
 * Links `address` to the account once its signature over `message` has been verified, consuming the challenge
 * so it can't be replayed, and records any indexes the wallet's vault shares unlock.
 */
export function linkWallet(user: UserRow, address: string, message: string, unlocked: string[], now = Date.now()) {
  atomic(() => {
    const wallet = address.toLowerCase();
    const used = db().prepare("DELETE FROM wallet_challenges WHERE account_id = ? AND address = ? AND message = ? AND expires > ?")
      .run(user.id, wallet, message, now);
    if (!used.changes) throw new DeskError("That signature request expired. Try linking again.", 409);
    const owner = db().prepare("SELECT account_id FROM wallets WHERE address = ?").get(wallet);
    if (owner && owner.account_id !== user.id) throw new DeskError("That wallet is linked to another Stockmix account.", 409);
    if (!owner) db().prepare("INSERT INTO wallets VALUES (?, ?, ?)").run(wallet, user.id, now);
    grantVaultAccess(user, unlocked, now);
  });
}

/**
 * Wallets that may have published `indexId`'s vault: those linked to its owner. `owned` says whether `accountId`
 * owns it. Null if the index doesn't exist.
 */
export function indexPublishers(indexId: string, accountId?: string) {
  const index = db().prepare("SELECT owner_id FROM indexes WHERE id = ?").get(indexId);
  if (!index) return null;
  if (index.owner_id == null) return { sample: true, owned: false, wallets: [] as `0x${string}`[] };
  const wallets = db().prepare("SELECT address FROM wallets WHERE account_id = ?").all(String(index.owner_id))
    .map((row) => String(row.address) as `0x${string}`);
  return { sample: false, owned: accountId === String(index.owner_id), wallets };
}

export function grantVaultAccess(user: UserRow, indexIds: string[], now = Date.now()) {
  const insert = db().prepare("INSERT OR IGNORE INTO vault_access SELECT ?, id, ? FROM indexes WHERE id = ?");
  for (const id of indexIds) insert.run(user.id, now, id);
}

export function unlinkWallet(user: UserRow, address: string) {
  const removed = db().prepare("DELETE FROM wallets WHERE address = ? AND account_id = ?").run(address.toLowerCase(), user.id);
  if (!removed.changes) throw new DeskError("That wallet isn’t linked to your account.", 404);
}
