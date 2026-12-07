import { beforeAll, describe, expect, it, vi } from "vitest";

vi.hoisted(() => { process.env.MANDATE_DEMO_DB = ":memory:"; });

import {
  BASE_USDC, CoinError, coinStats, coinTicker, dividendBasket, feeSplit, launchedCoin, launchForm, launchRequest, prepareLaunch,
  sessionWallet, type LaunchRequest,
} from "./basestonk";
import { getAccount, indexCoin, publication, publishIndex, readDesk, saveIndexCoin, signIn } from "./desk-db";
import type { Stock } from "./universe";

const token = (n: number) => `0xb2${n.toString(16).padStart(38, "0")}` as `0x${string}`;
const stock = (symbol: string, n: number): Stock => ({ symbol, token: `${symbol}c`, name: symbol, address: token(n), price: 100, icon: null });
const symbols = ["AA", "BB", "CC", "DD", "EE", "FF", "GG", "HH", "II", "JJ", "KK", "LL"];
const stocks = symbols.map((symbol, i) => stock(symbol, i + 1));
const wallet = "0x2e8942b5d4a5f6659f5e751d0fe073e78d1b848b" as const;
const form = (change: Record<string, unknown> = {}) => launchForm.parse({
  name: "Robots at Work", symbol: "robot", marketCapUsd: 5000, tradeFeeBps: 100, holderShareBps: 5000, pairSymbol: null, ...change,
});
const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

describe("dividend basket", () => {
  it("mirrors a small index with weights that total exactly 100%", () => {
    const positions = [{ symbol: "AA", target: 0.25 }, { symbol: "BB", target: 0.25 }, { symbol: "CC", target: 0.18 }, { symbol: "DD", target: 0.18 }, { symbol: "EE", target: 0.09 }];
    const { slots, unavailable, holdings } = dividendBasket(positions, stocks);
    expect(slots.map((slot) => slot.symbol)).toEqual(["AA", "BB", "CC", "DD", "EE"]);
    expect(sum(slots.map((slot) => slot.weightBps))).toBe(10_000);
    // 5% of the index is cash, so each stock's share of the basket is its target over 95%.
    expect(slots[0].weightBps).toBe(2632);
    expect(slots[4].weightBps).toBe(947);
    expect(slots[0].token).toBe(token(1));
    expect(unavailable).toEqual([]);
    expect(holdings).toBe(5);
  });

  it("keeps the ten largest of a bigger index and scales them back to 100%", () => {
    const positions = symbols.map((symbol, i) => ({ symbol, target: (i + 1) / 100 }));
    const { slots, holdings } = dividendBasket(positions, stocks);
    expect(slots).toHaveLength(10);
    expect(slots.map((slot) => slot.symbol)).toEqual([...symbols].reverse().slice(0, 10));
    expect(slots.map((slot) => slot.symbol)).not.toContain("AA");
    expect(sum(slots.map((slot) => slot.weightBps))).toBe(10_000);
    expect(slots.every((slot, i) => i === 0 || slot.weightBps <= slots[i - 1].weightBps)).toBe(true);
    expect(holdings).toBe(12);
  });

  it("gives thirds the leftover basis point instead of losing it", () => {
    const { slots } = dividendBasket(["AA", "BB", "CC"].map((symbol) => ({ symbol, target: 0.3 })), stocks);
    expect(slots.map((slot) => slot.weightBps).sort()).toEqual([3333, 3333, 3334]);
  });

  it("leaves out stocks with no Base token or that BaseStonk doesn't accept", () => {
    const positions = [{ symbol: "AA", target: 0.5 }, { symbol: "ZZ", target: 0.3 }, { symbol: "BB", target: 0.2 }];
    const missing = dividendBasket(positions, stocks);
    expect(missing.unavailable).toEqual(["ZZ"]);
    expect(missing.slots.map((slot) => [slot.symbol, slot.weightBps])).toEqual([["AA", 7143], ["BB", 2857]]);
    const refused = dividendBasket(positions, [...stocks, stock("ZZ", 99)], new Set([token(1), token(99)]));
    expect(refused.unavailable).toEqual(["BB"]);
    expect(refused.slots.map((slot) => slot.symbol)).toEqual(["AA", "ZZ"]);
  });

  it("fills a slot freed by an unavailable stock with the next largest", () => {
    const positions = symbols.map((symbol, i) => ({ symbol, target: (i + 1) / 100 }));
    const admitted = new Set(stocks.filter((item) => item.symbol !== "LL").map((item) => item.address.toLowerCase()));
    const { slots, unavailable } = dividendBasket(positions, stocks, admitted);
    expect(unavailable).toEqual(["LL"]);
    expect(slots).toHaveLength(10);
    expect(slots.at(-1)!.symbol).toBe("BB");
  });
});

describe("launch form and fee split", () => {
  it("upper-cases the ticker and accepts a dividend coin", () => {
    expect(form().symbol).toBe("ROBOT");
    expect(feeSplit(form().holderShareBps)).toEqual({ rewardsBps: 5000, creatorBps: 5000 });
    expect(feeSplit(10_000)).toEqual({ rewardsBps: 10_000, creatorBps: 0 });
  });

  it.each([
    ["more than all of the fees to holders", { holderShareBps: 10_001 }],
    ["a negative holder share", { holderShareBps: -1 }],
    ["a fractional basis point", { holderShareBps: 2500.5 }],
    ["a trade fee over BaseStonk's 10% cap", { tradeFeeBps: 1001 }],
    ["dividends on a coin paired with a stock", { pairSymbol: "AA" }],
    ["a USDC coin that pays holders nothing", { holderShareBps: 0 }],
    ["dividends with no trade fee to fund them", { tradeFeeBps: 0 }],
    ["a market cap of zero", { marketCapUsd: 0 }],
    ["a ticker with punctuation", { symbol: "RO-BOT" }],
  ])("refuses %s", (_, change) => {
    expect(launchForm.safeParse({ ...form(), ...change }).success).toBe(false);
  });

  it("makes a ticker from the index name", () => {
    expect(coinTicker("Robots at Work")).toBe("ROBOTS");
    expect(coinTicker("AI 100")).toBe("AI100");
    expect(coinTicker("é")).toBe("INDEX");
  });
});

describe("launch request", () => {
  const positions = [{ symbol: "AA", target: 0.6 }, { symbol: "BB", target: 0.35 }];

  it("pairs with USDC and pays the index's basket", () => {
    const { request, basket } = launchRequest({ positions, form: form({ holderShareBps: 4000 }), stocks, creator: wallet });
    expect(request).toEqual({
      chainId: 8453, name: "Robots at Work", symbol: "ROBOT", pairToken: BASE_USDC, marketCapUsd: 5000, creator: wallet,
      buyTaxBps: 100, sellTaxBps: 100, rewardsBps: 4000,
      basket: [{ token: token(1), weightBps: 6316 }, { token: token(2), weightBps: 3684 }],
    });
    expect(basket?.slots).toHaveLength(2);
  });

  it("pairs with a stock from the index and sends no basket or dividends", () => {
    const { request, basket } = launchRequest({ positions, form: form({ holderShareBps: 0, pairSymbol: "BB" }), stocks, creator: wallet });
    expect(request.pairToken).toBe(token(2));
    expect(request).not.toHaveProperty("basket");
    expect(request).not.toHaveProperty("rewardsBps");
    expect(basket).toBeNull();
  });

  it("refuses a pair stock outside the index, and an index with nothing payable", () => {
    expect(() => launchRequest({ positions, form: form({ holderShareBps: 0, pairSymbol: "CC" }), stocks, creator: wallet })).toThrow(CoinError);
    expect(() => launchRequest({ positions, form: form(), stocks, creator: wallet, admitted: new Set() })).toThrow(/dividend/);
  });
});

const request: LaunchRequest = {
  chainId: 8453, name: "Robots at Work", symbol: "ROBOT", pairToken: BASE_USDC, marketCapUsd: 5000, creator: wallet,
  buyTaxBps: 100, sellTaxBps: 100, rewardsBps: 5000, basket: [{ token: token(1), weightBps: 10_000 }],
};
const launcher = "0x4BC0E8c2caaB145612956652A5668864FfcC7AF7";
const coin = "0x23a262feBC87cad4f79C39A407eBB8E735419222";
const passing = { ok: true, checks: [{ id: "simulated", ok: true, detail: "eth_call against the live launcher succeeds" }] };
const preparedBody = (change: Record<string, unknown> = {}) => ({
  intent: { action: "launch", token: coin, rewardsBps: 5000 },
  tx: { to: launcher, data: "0xdeb04576", value: "0", chainId: 8453, gas: "11837337" },
  approvalTx: null, verdict: passing, expiresAtBlock: "67425254", idempotencyKey: "0xc7", ...change,
});
const answering = (status: number, body: unknown) => vi.fn(async (..._call: Parameters<typeof fetch>) => new Response(JSON.stringify(body), { status }));

describe("prepareLaunch", () => {
  it("forwards the creator's session and returns the unsigned transaction", async () => {
    const fetcher = answering(200, preparedBody());
    const result = await prepareLaunch(request, "v1.session", fetcher);
    const [url, init] = fetcher.mock.calls[0];
    expect(url).toBe("https://api.basestonk.io/api/v1/agent/launch/prepare");
    expect(new Headers(init!.headers).get("authorization")).toBe("Bearer v1.session");
    expect(JSON.parse(String(init!.body))).toEqual(request);
    expect(result).toMatchObject({ ok: true, token: coin, approvalTx: null, expiresAtBlock: "67425254", tx: { to: launcher, chainId: 8453 } });
  });

  it("returns the verdict and the failed check's reason on a 422", async () => {
    const verdict = { ok: false, checks: [passing.checks[0], { id: "create2_free", ok: false, detail: "0x23a2 already holds code" }] };
    const result = await prepareLaunch(request, "v1.session", answering(422, preparedBody({ verdict, tx: { to: launcher, data: "0x", value: "0", chainId: 8453, gas: null } })));
    expect(result).toEqual({ ok: false, status: 422, message: "0x23a2 already holds code", verdict });
  });

  it("reads BaseStonk's plain refusal when a 422 carries no verdict", async () => {
    const result = await prepareLaunch(request, "v1.session", answering(422, {
      error: { code: "a_b20_pair_does_not_carry_a_dividend_bas", message: "a B20 pair does not carry a dividend basket, holder rewards - the standard has no field for it" },
    }));
    expect(result).toEqual({
      ok: false, status: 422, verdict: null,
      message: "A B20 pair does not carry a dividend basket, holder rewards - the standard has no field for it.",
    });
  });

  it("never treats a failed verdict as ready, even with HTTP 200", async () => {
    const verdict = { ok: false, checks: [{ id: "simulated", ok: false, detail: "eth_call reverted" }] };
    expect(await prepareLaunch(request, "v1.session", answering(200, preparedBody({ verdict })))).toMatchObject({ ok: false, status: 422, message: "eth_call reverted" });
  });

  it("refuses a transaction for another chain or with nothing to sign", async () => {
    const elsewhere = preparedBody({ tx: { to: launcher, data: "0xdeb04576", value: "0", chainId: 1, gas: null } });
    expect(await prepareLaunch(request, "v1.session", answering(200, elsewhere))).toMatchObject({ ok: false, status: 502 });
    const empty = preparedBody({ tx: { to: launcher, data: "0x", value: "0", chainId: 8453, gas: null } });
    expect(await prepareLaunch(request, "v1.session", answering(200, empty))).toMatchObject({ ok: false, status: 502 });
  });

  it("explains an expired session, a rate limit and an unreachable API", async () => {
    expect(await prepareLaunch(request, "old", answering(401, { error: { code: "unauthorized", message: "signature already used" } })))
      .toMatchObject({ ok: false, status: 401, message: expect.stringContaining("expired") });
    expect(await prepareLaunch(request, "v1.session", answering(429, { error: { code: "rate_limited", message: "ceiling reached", retryAfter: 23 } })))
      .toMatchObject({ ok: false, status: 429, retryAfter: 23, message: expect.stringContaining("23 seconds") });
    const down = vi.fn(async () => { throw new Error("network"); }) as unknown as typeof fetch;
    expect(await prepareLaunch(request, "v1.session", down)).toMatchObject({ ok: false, status: 503 });
  });
});

describe("BaseStonk reads", () => {
  it("names the wallet behind a session, and nobody for an anonymous one", async () => {
    expect(await sessionWallet("v1.session", answering(200, { identity: "wallet", wallet: wallet.toUpperCase().replace("0X", "0x"), scopes: ["read", "prepare"] }))).toBe(wallet);
    expect(await sessionWallet("junk", answering(200, { identity: "ip" }))).toBeNull();
  });

  it("returns a launched coin's record and null before BaseStonk has indexed it", async () => {
    const fetcher = answering(200, { token: { address: coin, name: "Robots at Work", symbol: "ROBOT", creator: wallet, holders: 3 } });
    expect(await launchedCoin(coin, "0xabc", fetcher)).toEqual({ address: coin, name: "Robots at Work", symbol: "ROBOT", creator: wallet });
    expect(String(fetcher.mock.calls[0][0])).toContain(`/launchpad/tokens/${coin}?chain=base&tx=0xabc`);
    expect(await launchedCoin(coin, undefined, answering(404, { error: { code: "not_found", message: "token not found" } }))).toBeNull();
  });

  it("combines the coin's figures with the creator's own earnings from it", async () => {
    const fetcher = vi.fn(async (url: Parameters<typeof fetch>[0]) => new Response(JSON.stringify(String(url).includes("/facts")
      ? { token: { holders: 42, marketCapUsd: 6100, priceUsd: 0.0000061, change24hPct: 22, volume24hUsd: 900, liquidityUsd: 4000 } }
      : { tokens: [{ address: coin.toLowerCase(), feesUsd: 12, earnedUsd: 6 }, { address: launcher, feesUsd: 99, earnedUsd: 99 }] })));
    expect(await coinStats(coin, wallet, fetcher)).toEqual({ holders: 42, marketCapUsd: 6100, priceUsd: 0.0000061, change24hPct: 22, creatorFeesUsd: 6 });
    expect(await coinStats(coin, wallet, answering(404, { error: { code: "not_found", message: "token not found" } }))).toBeNull();
  });
});

describe("the coin on the index", () => {
  const account = (handle: string) => getAccount(signIn({ email: `${handle}@example.com`, password: "password123", handle }))!;
  const live = [..."NVDA TSLA AMZN".split(" ").map((symbol, i) => stock(symbol, 50 + i))];
  let owner: ReturnType<typeof account>;
  let indexId: string;

  beforeAll(() => {
    owner = account("coinmaker");
    indexId = publishIndex(owner, publication.parse({
      name: "Coin Robots", prompt: "Robotics", themes: ["robotics"],
      basket: { cash: 0.1, flags: [], holdings: live.map(({ symbol }) => ({ symbol, weight: 0.3, why: "", shapedBy: "" })) },
      mandate: { maxWeight: 0.4, cashFloor: 0.05, autoTrim: true, maxAutoTrade: 0.1, feeBps: 50 },
    }), live).id;
  });

  it("is saved once by the creator and shown to every reader, even with the basket gated", () => {
    const launch = { address: coin as `0x${string}`, symbol: "ROBOT", name: "Coin Robots", creator: wallet, tx: `0x${"ab".repeat(32)}` };
    expect(() => saveIndexCoin(account("stranger"), indexId, launch)).toThrow(/Only the creator/);
    saveIndexCoin(owner, indexId, launch, 1_800_000_000_000);
    saveIndexCoin(owner, indexId, launch);
    expect(indexCoin(indexId)).toEqual({ address: coin.toLowerCase(), symbol: "ROBOT", name: "Coin Robots", creator: wallet, launchedAt: 1_800_000_000_000 });
    expect(() => saveIndexCoin(owner, indexId, { ...launch, address: launcher })).toThrow(/already has a coin/);
    const visitor = readDesk(null, live).indexes.find((index) => index.id === indexId)!;
    expect(visitor.locked).toBeDefined();
    expect(visitor.coin?.symbol).toBe("ROBOT");
  });
});
