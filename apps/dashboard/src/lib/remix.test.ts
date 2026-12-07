import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => { process.env.MANDATE_DEMO_DB = ":memory:"; });

import { getAccount, publication, publishIndex, readDesk, recordUnlock, saveUnlockQuote, signIn, unlockQuotes } from "./desk-db";
import type { Index } from "./index-model";
import { REMIX_UNLOCK_CENTS } from "./remix";
import snapshot from "./stocks.snapshot.json";
import type { Stock } from "./universe";

const stocks = snapshot as Stock[];
const HOLDINGS = ["NVDA", "TSLA", "AMZN", "GOOGL", "INTC"];
const WEIGHTS = [0.25, 0.25, 0.18, 0.18, 0.09];

function account(handle: string) {
  return getAccount(signIn({ email: `${handle}@example.com`, password: "password123", handle }))!;
}

function publish(creator: ReturnType<typeof account>, name: string, extra: { remixOf?: string; holdings?: string[] } = {}) {
  const symbols = extra.holdings ?? HOLDINGS;
  return publishIndex(creator, publication.parse({
    name, prompt: "Robotics, max 25% per company, keep 5% in cash", themes: ["robotics"], remixOf: extra.remixOf,
    basket: { cash: 0.05, flags: [], holdings: symbols.map((symbol, i) => ({ symbol, weight: WEIGHTS[i], why: "", shapedBy: "" })) },
    mandate: { maxWeight: 0.25, cashFloor: 0.05, autoTrim: true, maxAutoTrade: 0.1, feeBps: 50 },
  }), stocks);
}

const find = (indexes: Index[], id: string) => indexes.find((index) => index.id === id)!;
const cents = (user: ReturnType<typeof account>) => Math.round(readDesk(user, stocks).usdc * 100);
const tx = (n: number) => `0x${String(n).padStart(64, "0")}`;
const earnings = (user: ReturnType<typeof account>, id: string) => readDesk(user, stocks).creator.find((item) => item.indexId === id)?.earnings;

describe("remixing a gated index", () => {
  const author = account("author");
  const remixer = account("remixer");
  const source = publish(author, "Source Basket");

  it("refuses a remix of a basket the creator hasn't unlocked", () => {
    expect(find(readDesk(remixer, stocks).indexes, source.id).locked?.teaser).toHaveLength(2);
    expect(() => publish(remixer, "Sneaky Copy", { remixOf: source.id })).toThrow(/Unlock/);
  });

  it("keeps the basket unlocked after a verified payment, without touching buying power", () => {
    const before = { remixer: cents(remixer), author: cents(author) };
    recordUnlock(remixer, source.id, { tx: tx(1), toCreator: true });
    recordUnlock(remixer, source.id, { tx: tx(2), toCreator: true });
    expect(cents(remixer)).toBe(before.remixer);
    expect(cents(author)).toBe(before.author);
    expect(find(readDesk(remixer, stocks).indexes, source.id).positions.map((p) => p.symbol)).toEqual(HOLDINGS);
    expect(earnings(author, source.id)).toBe(REMIX_UNLOCK_CENTS / 100);
  });

  it("refuses a payment that already unlocked a basket", () => {
    const other = publish(author, "Second Basket");
    expect(() => recordUnlock(remixer, other.id, { tx: tx(1).toUpperCase().replace("0X", "0x"), toCreator: true })).toThrow(/already unlocked/);
    expect(find(readDesk(remixer, stocks).indexes, other.id).locked).toBeDefined();
  });

  it("leaves a payment that went to Stockmix out of the creator's earnings", () => {
    const other = publish(author, "Third Basket");
    recordUnlock(remixer, other.id, { tx: tx(3), toCreator: false });
    expect(find(readDesk(remixer, stocks).indexes, other.id).locked).toBeUndefined();
    expect(earnings(author, other.id)).toBe(0);
  });

  it("publishes the remix with attribution that every reader sees", () => {
    const remix = publish(remixer, "Source Plus", { remixOf: source.id, holdings: ["NVDA", "TSLA", "AMZN", "GOOGL", "MSFT"] });
    expect(remix.remixOf).toEqual({ id: source.id, name: "Source Basket", creator: "author" });
    const publicCopy = find(readDesk(null, stocks).indexes, remix.id);
    expect(publicCopy.locked).toBeDefined();
    expect(publicCopy.remixOf?.id).toBe(source.id);
  });

  it("keeps every recipient quoted to an account for an index until the unlock is recorded", () => {
    const other = publish(author, "Fourth Basket");
    const first = `0x${"2".repeat(40)}` as const;
    const second = `0x${"3".repeat(40)}` as const;
    saveUnlockQuote(remixer, other.id, { payee: first, toCreator: false });
    saveUnlockQuote(remixer, other.id, { payee: second, toCreator: true });
    expect(unlockQuotes(remixer, other.id)).toEqual([{ payee: first, toCreator: false }, { payee: second, toCreator: true }]);
    expect(unlockQuotes(author, other.id)).toEqual([]);
    recordUnlock(remixer, other.id, { tx: tx(5), toCreator: true });
    expect(unlockQuotes(remixer, other.id)).toEqual([]);
  });

  it("records a payment for a basket the account can already see", () => {
    const own = publish(remixer, "Own Basket");
    recordUnlock(remixer, own.id, { tx: tx(6), toCreator: false });
    expect(() => recordUnlock(author, source.id, { tx: tx(6), toCreator: true })).toThrow(/already unlocked/);
  });

  it("unlocks a Stockmix sample", () => {
    recordUnlock(remixer, "robots-at-work", { tx: tx(4), toCreator: false });
    expect(find(readDesk(remixer, stocks).indexes, "robots-at-work").locked).toBeUndefined();
  });
});
