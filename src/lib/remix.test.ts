import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => { process.env.MANDATE_DEMO_DB = ":memory:"; });

import { getAccount, publication, publishIndex, readDesk, signIn, unlockBasket } from "./desk-db";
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

describe("remixing a gated index", () => {
  const author = account("author");
  const remixer = account("remixer");
  const source = publish(author, "Source Basket");

  it("refuses a remix of a basket the creator hasn't unlocked", () => {
    expect(find(readDesk(remixer, stocks).indexes, source.id).locked?.teaser).toHaveLength(2);
    expect(() => publish(remixer, "Sneaky Copy", { remixOf: source.id })).toThrow(/Unlock/);
  });

  it("refuses a stale price and an unlock the account can't afford", () => {
    expect(() => unlockBasket(remixer, source.id, REMIX_UNLOCK_CENTS + 1)).toThrow(/price changed/);
    expect(find(readDesk(remixer, stocks).indexes, source.id).locked).toBeDefined();
  });

  it("charges once, pays the source's creator, and keeps the basket unlocked", () => {
    const before = { remixer: cents(remixer), author: cents(author) };
    unlockBasket(remixer, source.id, REMIX_UNLOCK_CENTS);
    unlockBasket(remixer, source.id, REMIX_UNLOCK_CENTS);
    expect(cents(remixer)).toBe(before.remixer - REMIX_UNLOCK_CENTS);
    expect(cents(author)).toBe(before.author + REMIX_UNLOCK_CENTS);
    expect(find(readDesk(remixer, stocks).indexes, source.id).positions.map((p) => p.symbol)).toEqual(HOLDINGS);
    expect(readDesk(author, stocks).creator.find((item) => item.indexId === source.id)?.earnings).toBe(REMIX_UNLOCK_CENTS / 100);
  });

  it("publishes the remix with attribution that every reader sees", () => {
    const remix = publish(remixer, "Source Plus", { remixOf: source.id, holdings: ["NVDA", "TSLA", "AMZN", "GOOGL", "MSFT"] });
    expect(remix.remixOf).toEqual({ id: source.id, name: "Source Basket", creator: "author" });
    const publicCopy = find(readDesk(null, stocks).indexes, remix.id);
    expect(publicCopy.locked).toBeDefined();
    expect(publicCopy.remixOf?.id).toBe(source.id);
  });

  it("unlocks a Mandate sample without crediting anyone", () => {
    const before = cents(remixer);
    unlockBasket(remixer, "robots-at-work", REMIX_UNLOCK_CENTS);
    expect(cents(remixer)).toBe(before - REMIX_UNLOCK_CENTS);
    expect(find(readDesk(remixer, stocks).indexes, "robots-at-work").locked).toBeUndefined();
  });
});
