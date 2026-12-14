import { z } from "zod";
import type { Address, Hex } from "viem";
import { ROUTER } from "./network";

/* Live swap routes across Base's exchanges and market makers: https://docs.kyberswap.com/developer-guide/aggregator-api */

const API = process.env.KYBERSWAP_API_URL || "https://aggregator-api.kyberswap.com/base/api/v1";
const CLIENT = process.env.KYBERSWAP_CLIENT_ID || "index-app";

/** A creator fee taken from the USDC going in, inside the same transaction as the swap. */
export type SwapFee = { receiver: Address; amount: bigint };
export type Route = { amountOut: bigint; summary: Record<string, unknown> };

const digits = z.string().regex(/^\d+$/);
const routeReply = z.object({ data: z.object({
  routeSummary: z.looseObject({ amountIn: digits, amountOut: digits }), routerAddress: z.string(),
}) });
const buildReply = z.object({ data: z.object({
  data: z.string().regex(/^0x[0-9a-fA-F]+$/), routerAddress: z.string(), amountOut: digits, transactionValue: digits.optional(),
}) });

const isRouter = (address: string) => address.toLowerCase() === ROUTER.toLowerCase();

async function request(path: string, init?: RequestInit) {
  for (let attempt = 0; ; attempt++) {
    const response = await fetch(`${API}${path}`, {
      ...init, cache: "no-store", headers: { "x-client-id": CLIENT, "content-type": "application/json" }, signal: AbortSignal.timeout(10_000),
    });
    if (response.status === 429 && attempt < 5) {
      await new Promise((resolve) => setTimeout(resolve, 400 * 2 ** attempt));
      continue;
    }
    return { ok: response.ok, status: response.status, body: await response.json().catch(() => null) as unknown };
  }
}

/** KyberSwap's codes for "nobody will make this trade", as opposed to a request it couldn't serve. */
const NO_ROUTE = new Set([4008, 4009, 4010, 4011]);

/** The best route now, or null when nobody will make the trade. Throws when the service can't be reached. */
export async function findRoute(tokenIn: Address, tokenOut: Address, amountIn: bigint, fee?: SwapFee): Promise<Route | null> {
  const query = new URLSearchParams({ tokenIn, tokenOut, amountIn: String(amountIn) });
  if (fee && fee.amount > BigInt(0)) {
    query.set("feeAmount", String(fee.amount));
    query.set("chargeFeeBy", "currency_in");
    query.set("isInBps", "false");
    query.set("feeReceiver", fee.receiver);
  }
  const { ok, status, body } = await request(`/routes?${query}`);
  if (!ok) {
    const code = (body as { code?: number } | null)?.code;
    if (code !== undefined && NO_ROUTE.has(code)) return null;
    throw new Error(`swap route: ${status} ${code ?? ""}`);
  }
  const { data } = routeReply.parse(body);
  if (!isRouter(data.routerAddress)) throw new Error("swap route: unexpected router");
  return { amountOut: BigInt(data.routeSummary.amountOut), summary: data.routeSummary };
}

/**
 * The transaction for `route`, paying out to `wallet`. It reverts if it would return `slippageBps` less than the route,
 * or if it is mined after `deadline` (Unix seconds).
 */
export async function buildSwap(route: Route, wallet: Address, slippageBps: number, deadline: number): Promise<{ to: Address; data: Hex }> {
  const { ok, status, body } = await request("/route/build", {
    method: "POST",
    body: JSON.stringify({ routeSummary: route.summary, sender: wallet, recipient: wallet, slippageTolerance: slippageBps, deadline, source: CLIENT }),
  });
  if (!ok) throw new Error(`swap build: ${status}`);
  const { data } = buildReply.parse(body);
  if (!isRouter(data.routerAddress) || BigInt(data.transactionValue ?? 0) !== BigInt(0)) throw new Error("swap build: unexpected transaction");
  return { to: ROUTER, data: data.data as Hex };
}
