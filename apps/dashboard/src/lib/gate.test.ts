import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it, vi } from "vitest";

vi.hoisted(() => { process.env.MANDATE_DEMO_DB = ":memory:"; });

import { getAccount, placeOrder, publication, publishIndex, readDesk, readPublicIndex, signIn, simulateIndex, updateIndexSettings } from "./desk-db";
import { FEE_NOTICE_MS } from "./fees";
import { pricesFrom, type Index } from "./index-model";
import snapshot from "./stocks.snapshot.json";
import type { Stock } from "./universe";

const stocks = snapshot as Stock[];
const prices = pricesFrom(stocks, {});
const HOLDINGS = ["NVDA", "TSLA", "AMZN", "GOOGL", "INTC"];
const WEIGHTS = [0.25, 0.25, 0.18, 0.18, 0.09];

function account(handle: string) {
  const token = signIn({ email: `${handle}@example.com`, password: "password123", handle });
  return getAccount(token)!;
}

function publish(creator: ReturnType<typeof account>, name: string, options: { publicBasket?: boolean; feeBps?: number } = {}) {
  return publishIndex(creator, publication.parse({
    name, prompt: "Robotics with Boston Dynamics, no crypto, max 25% per company, keep 5% in cash",
    themes: ["robotics"], publicBasket: options.publicBasket,
    basket: {
      cash: 0.05, flags: [],
      holdings: HOLDINGS.map((symbol, i) => ({ symbol, weight: WEIGHTS[i], why: `Why ${symbol}`, shapedBy: "Cap" })),
    },
    mandate: { maxWeight: 0.25, cashFloor: 0.05, autoTrim: true, maxAutoTrade: 0.1, feeBps: options.feeBps ?? 50 },
  }), stocks);
}

function quote(index: Index) {
  return index.positions.reduce((total, p) => total + p.units * prices[p.symbol], index.cash);
}

function buy(user: ReturnType<typeof account>, index: Index, cents: number, feeBps: number | undefined, now = Date.now()) {
  return placeOrder(user, { orderId: randomUUID(), indexId: index.id, side: "buy", cents, quote: quote(index), feeBps }, stocks, now);
}

const find = (indexes: Index[], id: string) => indexes.find((index) => index.id === id)!;

let creator: ReturnType<typeof account>;
let visitor: ReturnType<typeof account>;
let buyer: ReturnType<typeof account>;
let gated: Index;

beforeAll(() => {
  creator = account("creator");
  visitor = account("visitor");
  buyer = account("buyer");
  gated = publish(creator, "Robot Basket");
});

describe("gated baskets", () => {
  it("sends a reader without access no hidden holdings, only the teaser and public facts", () => {
    for (const desk of [readDesk(null, stocks), readDesk(visitor, stocks)]) {
      const index = find(desk.indexes, gated.id);
      expect(index.positions).toEqual([]);
      expect(index.prompt).toBe("");
      expect(index.locked?.holdings).toBe(5);
      expect(index.locked?.teaser.map((t) => t.symbol)).toEqual(["NVDA", "TSLA"].filter((s) => index.locked!.teaser.some((t) => t.symbol === s)));
      expect(index.locked?.teaser).toHaveLength(2);
      expect(index.mandate).toMatchObject({ maxWeight: 0.25, cashFloor: 0.05, feeBps: 50 });
      expect(index.locked?.series).toHaveLength(90);
      expect(index.locked?.nav).toBeCloseTo(quote(gated), 6);
      const json = JSON.stringify(index);
      for (const hidden of ["AMZN", "GOOGL", "INTC", "Boston Dynamics"]) expect(json).not.toContain(hidden);
    }
  });

  it("redacts the sample indexes too, so the API never ships a sample basket to a visitor", () => {
    const samples = readDesk(null, stocks).indexes.filter((index) => index.sample);
    expect(samples.length).toBe(6);
    for (const index of samples) {
      expect(index.positions).toEqual([]);
      expect(index.prompt).toBe("");
    }
  });

  it("gives the creator the full index", () => {
    const index = find(readDesk(creator, stocks).indexes, gated.id);
    expect(index.locked).toBeUndefined();
    expect(index.positions.map((p) => p.symbol)).toEqual(HOLDINGS);
    expect(index.prompt).toContain("Boston Dynamics");
  });

  it("unlocks for a buyer once the order fills, and stays unlocked after they sell", () => {
    expect(find(readDesk(buyer, stocks).indexes, gated.id).locked).toBeDefined();
    buy(buyer, gated, 10_000, 50);
    const unlocked = find(readDesk(buyer, stocks).indexes, gated.id);
    expect(unlocked.locked).toBeUndefined();
    expect(unlocked.positions.map((p) => p.symbol)).toEqual(HOLDINGS);
    placeOrder(buyer, { orderId: randomUUID(), indexId: gated.id, side: "sell", cents: 1, sellAll: true, quote: quote(gated) }, stocks);
    expect(readDesk(buyer, stocks).held[gated.id]).toBeUndefined();
    expect(find(readDesk(buyer, stocks).indexes, gated.id).positions).toHaveLength(5);
    expect(find(readDesk(visitor, stocks).indexes, gated.id).positions).toEqual([]);
  });

  it("shows everything to everyone when the creator publishes the basket openly", () => {
    const open = publish(creator, "Open Robots", { publicBasket: true });
    expect(find(readDesk(null, stocks).indexes, open.id).positions).toHaveLength(5);
    updateIndexSettings(creator, open.id, { publicBasket: false });
    expect(find(readDesk(null, stocks).indexes, open.id).positions).toEqual([]);
    expect(find(readDesk(creator, stocks).indexes, open.id).log[0]).toMatchObject({ kind: "visibility" });
  });

  it("keeps symbols out of the activity log, trim proposals and simulated prices for readers without access", () => {
    const watched = publish(creator, "Trim Watch");
    simulateIndex(creator, watched.id, { kind: "move", symbol: "NVDA", factor: 1.6 }, stocks);
    const full = find(readDesk(creator, stocks).indexes, watched.id);
    expect(full.log[0].text).toContain("NVDA");
    const redacted = find(readDesk(visitor, stocks).indexes, watched.id);
    expect(redacted.log[0].text).toMatch(/^A holding went over the 25% cap/);
    expect(redacted.priceFactors).toBeUndefined();
    expect(redacted.pending).toBeNull();
    for (const hidden of ["AMZN", "GOOGL", "INTC"]) expect(JSON.stringify(redacted)).not.toContain(hidden);
  });

  it("builds link previews from the redacted view", () => {
    const index = readPublicIndex(gated.id, stocks)!;
    expect(index.positions).toEqual([]);
    expect(readPublicIndex("nope", stocks)).toBeNull();
  });
});

describe("creator fees", () => {
  it("refuses a published fee above 5% or with more than two decimals of a percent", () => {
    const base = { name: "X", prompt: "x", themes: [], basket: { cash: 0, flags: [], holdings: [{ symbol: "NVDA", weight: 1, why: "", shapedBy: "" }] } };
    const mandate = { maxWeight: 1, cashFloor: 0, autoTrim: false, maxAutoTrade: 0 };
    expect(publication.safeParse({ ...base, mandate: { ...mandate, feeBps: 500 } }).success).toBe(true);
    expect(publication.safeParse({ ...base, mandate: { ...mandate, feeBps: 501 } }).success).toBe(false);
    expect(publication.safeParse({ ...base, mandate: { ...mandate, feeBps: 37.5 } }).success).toBe(false);
  });

  it("never charges more than the fee the buyer saw, and applies rises only after notice", () => {
    const now = Date.now();
    const index = publish(creator, "Fee Rules", { feeBps: 100 });
    const payer = account("payer");
    expect(() => buy(payer, index, 10_000, undefined, now)).toThrow(/fee changed/);
    expect(() => buy(payer, index, 10_000, 50, now)).toThrow(/fee changed/);

    updateIndexSettings(creator, index.id, { feeBps: 300 }, now);
    const shown = find(readDesk(payer, stocks, now).indexes, index.id);
    expect(shown.mandate.feeBps).toBe(100);
    expect(shown.feeChange).toEqual({ bps: 300, at: now + FEE_NOTICE_MS });
    expect(shown.log[0]).toMatchObject({ kind: "fee" });
    expect(shown.log[0].text).toContain("from 1% to 3%");
    expect(buy(payer, index, 10_000, 100, now + 1).fee).toBe(1);

    const later = now + FEE_NOTICE_MS;
    expect(() => buy(payer, index, 10_000, 100, later)).toThrow(/fee changed/);
    expect(buy(payer, index, 10_000, 300, later).fee).toBe(3);
    expect(find(readDesk(payer, stocks, later).indexes, index.id).mandate.feeBps).toBe(300);

    updateIndexSettings(creator, index.id, { feeBps: 25 }, later + 1);
    // A buyer who saw a higher fee pays the lower one in force.
    expect(buy(payer, index, 10_000, 300, later + 2).fee).toBe(0.25);
  });

  it("lets only the creator change the fee", () => {
    expect(() => updateIndexSettings(visitor, gated.id, { feeBps: 10 })).toThrow(/Only the creator/);
    expect(() => updateIndexSettings(creator, "robots-at-work", { feeBps: 10 })).toThrow(/Only the creator/);
  });
});
