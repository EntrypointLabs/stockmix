import { beforeEach, expect, it, vi } from "vitest";
import { keepSent, keptTrades, reportSent, type SentTrade } from "./sent-trades";

const trade = (n: number, account = "ada"): SentTrade => ({ account, id: `order-${n}`, leg: 0, hash: `0x${n}` });
const answer = (status: number, body: object = {}) =>
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(body), { status })));

beforeEach(() => {
  const storage = {};
  const method = (value: unknown) => ({ value, enumerable: false });
  Object.defineProperties(storage, {
    setItem: method((key: string, value: string) => Object.assign(storage, { [key]: value })),
    getItem: method((key: string) => Reflect.get(storage, key) ?? null),
    removeItem: method((key: string) => Reflect.deleteProperty(storage, key)),
  });
  vi.stubGlobal("localStorage", storage);
});

it("keeps a trade until the server has answered for it", async () => {
  keepSent(trade(1));
  vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Failed to fetch"); }));
  await expect(reportSent(trade(1))).rejects.toThrow();
  for (const status of [401, 500, 503]) {
    answer(status);
    await expect(reportSent(trade(1))).rejects.toThrow();
  }
  expect(keptTrades("ada")).toEqual([trade(1)]);

  answer(200, { state: "sent" });
  await reportSent(trade(1));
  expect(keptTrades("ada")).toEqual([]);
});

it("drops a trade the server will never accept", async () => {
  keepSent(trade(1));
  answer(409, { error: "That transaction belongs to another trade." });
  await expect(reportSent(trade(1))).rejects.toThrow(/another trade/);
  expect(keptTrades("ada")).toEqual([]);
});

it("only returns the signed-in person's trades", () => {
  keepSent(trade(1)); keepSent(trade(2, "bob"));
  expect(keptTrades("bob")).toEqual([trade(2, "bob")]);
});
