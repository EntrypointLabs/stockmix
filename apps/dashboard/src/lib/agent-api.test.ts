import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { decodeFunctionData, erc20Abi, parseUnits } from "viem";
import { mandateVaultAbi } from "@mandate/contracts/abi";
import deployment from "@mandate/contracts/deployments/84532.json";

vi.hoisted(() => { process.env.MANDATE_DEMO_DB = ":memory:"; });
vi.mock("@/lib/stocks", async () => ({ getStocks: async () => (await import("./stocks.snapshot.json")).default }));
const chain = vi.hoisted(() => ({ readVaultQuote: vi.fn() }));
vi.mock("@/lib/agent-chain", async (original) => ({ ...await original<typeof import("./agent-chain")>(), readVaultQuote: chain.readVaultQuote }));

import { GET as guide } from "@/app/api/agent/route";
import { POST as build } from "@/app/api/agent/v1/build/route";
import { POST as prepare } from "@/app/api/agent/v1/buy/prepare/route";
import { GET as detail } from "@/app/api/agent/v1/indexes/[id]/route";
import { GET as list } from "@/app/api/agent/v1/indexes/route";
import { bankrExecution, networkOf, prepareBuy } from "./agent-api";
import { getAccount, publication, publishIndex, signIn } from "./desk-db";
import { resetRateLimits } from "./rate-limit";
import snapshot from "./stocks.snapshot.json";
import type { Stock } from "./universe";

const stocks = snapshot as Stock[];
const ORIGIN = "https://stockmix.test";
const VAULT = "0x793B2508110FFF10813CaEA3f86AA7fd801F29c9";
const SECRET = ["NVDA", "TSLA", "AMZN", "GOOGL", "INTC"];

const get = (path: string) => new NextRequest(`${ORIGIN}${path}`);
const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  new NextRequest(`${ORIGIN}${path}`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
const one = (id: string) => detail(get(`/api/agent/v1/indexes/${id}`), { params: Promise.resolve({ id }) });

function publish(name: string, extra: Record<string, unknown> = {}) {
  const creator = getAccount(signIn({ email: `${name.replace(/\W/g, "")}@example.com`, password: "password123", handle: name.replace(/\W/g, "").toLowerCase() }))!;
  return publishIndex(creator, publication.parse({
    name, prompt: "A secret robotics recipe", themes: ["robotics"],
    basket: { cash: 0.05, flags: [], holdings: SECRET.map((symbol) => ({ symbol, weight: 0.19, why: `Why ${symbol}`, shapedBy: "" })) },
    mandate: { maxWeight: 0.25, cashFloor: 0.05, autoTrim: true, maxAutoTrade: 0.1, feeBps: 50 },
    ...extra,
  }), stocks);
}

let gatedId: string;
let openId: string;

beforeAll(() => {
  gatedId = publish("Agent Gated").id;
  openId = publish("Agent Open", { publicBasket: true }).id;
});

beforeEach(() => {
  resetRateLimits();
  chain.readVaultQuote.mockReset().mockResolvedValue(null);
});

describe("listing indexes", () => {
  it("lists published indexes with fee, share price and absolute links", async () => {
    const response = await list(get("/api/agent/v1/indexes"));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("s-maxage");
    const { indexes, count } = await response.json();
    expect(count).toBe(indexes.length);
    const gated = indexes.find((index: { id: string }) => index.id === gatedId);
    expect(gated).toMatchObject({
      name: "Agent Gated", creator: "agentgated", feeBps: 50, feePercent: "0.5%", holdings: 5, basketVisible: false,
      url: `${ORIGIN}/i/${gatedId}`, api: `${ORIGIN}/api/agent/v1/indexes/${gatedId}`,
    });
    expect(gated.sharePriceUsd).toBeCloseTo(100, 0);
    expect(indexes.some((index: { id: string }) => index.id === "robots-at-work")).toBe(true);
  });

  it("filters by q and honours limit, and rejects a bad limit", async () => {
    const filtered = await (await list(get("/api/agent/v1/indexes?q=agent%20open"))).json();
    expect(filtered.indexes.map((index: { id: string }) => index.id)).toEqual([openId]);
    expect((await (await list(get("/api/agent/v1/indexes?limit=1"))).json()).indexes).toHaveLength(1);
    const bad = await list(get("/api/agent/v1/indexes?limit=0"));
    expect(bad.status).toBe(400);
    expect((await bad.json()).error.code).toBe("invalid_request");
  });

  it("answers 429 with Retry-After once a client passes the limit", async () => {
    let response = await list(get("/api/agent/v1/indexes"));
    for (let i = 0; i < 60; i++) response = await list(get("/api/agent/v1/indexes"));
    expect(response.status).toBe(429);
    expect(Number(response.headers.get("retry-after"))).toBeGreaterThan(0);
    expect((await response.json()).error.code).toBe("rate_limited");
  });
});

describe("one index", () => {
  it("keeps a gated basket redacted: only the teaser holdings, no prompt, no other symbols", async () => {
    const response = await one(gatedId);
    const text = await response.clone().text();
    const { index } = await response.json();
    expect(index.basket.visible).toBe(false);
    expect(index.basket.shown).toHaveLength(2);
    expect(index.basket.hidden).toBe(3);
    const shown = index.basket.shown.map((h: { symbol: string }) => h.symbol);
    for (const symbol of SECRET.filter((s) => !shown.includes(s))) expect(text).not.toContain(symbol);
    expect(text).not.toContain("secret robotics recipe");
    expect(index.rules).toMatchObject({ maxWeightPercent: 25, cashFloorPercent: 5, autoTrim: true });
  });

  it("shows the whole basket when the creator opened it", async () => {
    const { index } = await (await one(openId)).json();
    expect(index.basket.visible).toBe(true);
    expect(index.basket.shown.map((h: { symbol: string }) => h.symbol).sort()).toEqual([...SECRET].sort());
    expect(index.basket.shown[0]).toMatchObject({ weightPercent: 19, why: expect.stringContaining("Why ") });
    expect(index.basket.cashPercent).toBe(5);
  });

  it("reports the vault and its network, and only a vault its publisher created", async () => {
    expect((await (await one("robots-at-work")).json()).index.onchain).toMatchObject({ status: "none", network: { chainId: 84532, testnet: true } });
    chain.readVaultQuote.mockResolvedValue({ vault: VAULT, creator: deployment.deployer, sharePrice: parseUnits("101.5", 18), feeBps: 0 });
    expect((await (await one("robots-at-work")).json()).index.onchain).toMatchObject({ status: "published", vault: VAULT, sharePriceUsd: "101.5" });
    chain.readVaultQuote.mockResolvedValue({ vault: VAULT, creator: "0x00000000000000000000000000000000000000aa", sharePrice: parseUnits("1", 18), feeBps: 0 });
    expect((await (await one("robots-at-work")).json()).index.onchain.status).toBe("none");
    chain.readVaultQuote.mockRejectedValue(new Error("rpc down"));
    expect((await (await one("robots-at-work")).json()).index.onchain.status).toBe("unavailable");
  });

  it("answers 404 for an unknown id", async () => {
    const response = await one("no-such-index");
    expect(response.status).toBe(404);
    expect((await response.json()).error.code).toBe("not_found");
  });
});

describe("building from a description", () => {
  it("proposes a basket that follows the stated rules and flags an unavailable company", async () => {
    const response = await build(post("/api/agent/v1/build", { description: "Robotics with Boston Dynamics, no crypto, max 25% per company, keep 5% in cash" }));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const { proposal } = await response.json();
    expect(proposal.readBy).toBe("keywords");
    expect(proposal.rules).toEqual({ maxWeightPercent: 25, cashPercent: 5 });
    expect(proposal.basket.holdings.length).toBeGreaterThan(2);
    for (const holding of proposal.basket.holdings) expect(holding.weightPercent).toBeLessThanOrEqual(25);
    const total = proposal.basket.holdings.reduce((sum: number, h: { weightPercent: number }) => sum + h.weightPercent, 0) + proposal.basket.cashPercent;
    expect(total).toBeCloseTo(100, 0);
    expect(proposal.notices.some((n: { kind: string; title: string }) => n.kind === "unavailable" && n.title.includes("Boston Dynamics"))).toBe(true);
    expect(proposal.publish.url).toMatch(new RegExp(`^${ORIGIN}/create\\?q=Robotics`));
  });

  it("rejects a missing description or a non-JSON body", async () => {
    expect((await build(post("/api/agent/v1/build", {}))).status).toBe(400);
    const text = await build(new NextRequest(`${ORIGIN}/api/agent/v1/build`, { method: "POST", body: "robotics" }));
    expect(text.status).toBe(400);
    expect((await text.json()).error.code).toBe("invalid_request");
  });
});

describe("preparing a buy", () => {
  const quote = { vault: VAULT, creator: deployment.deployer, sharePrice: parseUnits("125", 18), feeBps: 50 };

  it("returns approve then deposit, whose calldata decodes to the amount and the minimum shares", async () => {
    chain.readVaultQuote.mockResolvedValue(quote);
    const response = await prepare(post("/api/agent/v1/buy/prepare", { indexId: "robots-at-work", amountUsdc: 250, slippageBps: 200 }));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const body = await response.json();
    const [approve, deposit] = body.transactions;
    expect(body.transactions).toHaveLength(2);

    expect(approve).toMatchObject({ to: deployment.usdc, chainId: deployment.chainId, value: "0" });
    const approved = decodeFunctionData({ abi: erc20Abi, data: approve.data });
    expect(approved.functionName).toBe("approve");
    expect(approved.args).toEqual([VAULT, parseUnits("250", 6)]);

    expect(deposit).toMatchObject({ to: VAULT, chainId: deployment.chainId, value: "0" });
    const deposited = decodeFunctionData({ abi: mandateVaultAbi, data: deposit.data });
    expect(deposited.functionName).toBe("deposit");
    // 250 / 125 = 2 shares, less the 0.5% fee = 1.99, less 2% slippage = 1.9502.
    expect(deposited.args).toEqual([parseUnits("250", 6), parseUnits("1.9502", 18)]);
    expect(body.quote).toMatchObject({ amountUsdc: "250", sharePriceUsd: "125", feeBps: 50, slippageBps: 200, expectedShares: "1.99", minShares: "1.9502" });
    for (const tx of body.transactions) expect(tx.description).toContain("Robots at Work");
  });

  it("says plainly that a Bankr agent cannot buy from a test-network vault", async () => {
    chain.readVaultQuote.mockResolvedValue(quote);
    const body = await (await prepare(post("/api/agent/v1/buy/prepare", { indexId: "robots-at-work", amountUsdc: "10.5" }))).json();
    expect(body.network).toEqual({ chainId: 84532, name: "Base Sepolia", testnet: true, bankrSupported: false });
    expect(body.execution.bankrCanExecute).toBe(false);
    expect(body.execution.reason).toMatch(/test network/);
    expect(body.quote.slippageBps).toBe(100);
    expect(bankrExecution(networkOf(8453))).toEqual({ bankrCanExecute: true });
  });

  it("refuses when there is no vault, or the vault isn't the publisher's", async () => {
    const none = await prepare(post("/api/agent/v1/buy/prepare", { indexId: gatedId, amountUsdc: 25 }));
    expect(none.status).toBe(409);
    expect((await none.json()).error).toMatchObject({ code: "no_vault", message: expect.stringContaining(`${ORIGIN}/i/${gatedId}`) });
    chain.readVaultQuote.mockResolvedValue({ ...quote, creator: "0x00000000000000000000000000000000000000aa" });
    expect((await prepare(post("/api/agent/v1/buy/prepare", { indexId: gatedId, amountUsdc: 25 }))).status).toBe(409);
  });

  it("validates the request, and reports an unknown index or an unreachable chain", async () => {
    for (const body of [{ indexId: "robots-at-work" }, { indexId: "robots-at-work", amountUsdc: 0.5 }, { indexId: "robots-at-work", amountUsdc: "1.1234567" },
      { indexId: "robots-at-work", amountUsdc: 25, slippageBps: 5000 }, { indexId: "../etc", amountUsdc: 25 }]) {
      expect((await prepare(post("/api/agent/v1/buy/prepare", body))).status).toBe(400);
    }
    expect((await prepare(post("/api/agent/v1/buy/prepare", { indexId: "no-such-index", amountUsdc: 25 }))).status).toBe(404);
    chain.readVaultQuote.mockRejectedValue(new Error("rpc down"));
    const down = await prepare(post("/api/agent/v1/buy/prepare", { indexId: "robots-at-work", amountUsdc: 25 }));
    expect(down.status).toBe(503);
    expect((await down.json()).error.code).toBe("chain_unavailable");
  });

  it("is not offered to callers in the United States", async () => {
    chain.readVaultQuote.mockResolvedValue(quote);
    const response = await prepare(post("/api/agent/v1/buy/prepare", { indexId: "robots-at-work", amountUsdc: 25 }, { "x-vercel-ip-country": "US" }));
    expect(response.status).toBe(451);
    expect((await response.json()).error.code).toBe("region_restricted");
  });

  it("rounds the minimum shares down and refuses a vault without a price", () => {
    const input = { chainId: 8453, usdc: deployment.usdc as `0x${string}`, vault: VAULT as `0x${string}`, indexName: "X", amountUsdc: "1", feeBps: 0, slippageBps: 1 };
    const { transactions } = prepareBuy({ ...input, sharePrice: parseUnits("3", 18) });
    const { args } = decodeFunctionData({ abi: mandateVaultAbi, data: transactions[1].data });
    expect(args![1]).toBe(BigInt("333299999999999999"));
    expect(transactions[1].chainId).toBe(8453);
    expect(() => prepareBuy({ ...input, sharePrice: BigInt(0) })).toThrow();
  });
});

describe("the endpoint guide", () => {
  it("is plain text naming every endpoint on the caller's host", async () => {
    const response = guide(get("/llms.txt"));
    expect(response.headers.get("content-type")).toContain("text/plain");
    const text = await response.text();
    for (const path of ["/indexes", "/indexes/{id}", "/build", "/buy/prepare"]) expect(text).toContain(`${ORIGIN}/api/agent/v1${path}`);
    expect(text).toContain("Base Sepolia (chain 84532), a test network");
  });
});
