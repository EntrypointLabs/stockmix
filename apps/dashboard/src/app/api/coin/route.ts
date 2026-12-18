import { NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE } from "@mandate/config";
import { z } from "zod";
import { CoinError, coinUrl, launchedCoin, launchForm, launchRequest, prepareLaunch, sessionWallet } from "@/lib/basestonk";
import { getBasketAssets, getCoinStats } from "@/lib/coin-stats";
import { DeskError, getAccount, indexCoin, ownedIndex, readDesk, saveIndexCoin } from "@/lib/desk-db";
import { syncedRead, syncedWrite } from "@/lib/desk-sync";
import { demoAccountsAllowed } from "@/lib/privy-server";
import { getStocks } from "@/lib/stocks";

const indexId = z.string().min(1).max(120);
/** The creator's own BaseStonk session. It is forwarded to BaseStonk and never stored. */
const bearer = z.string().min(8).max(4000).regex(/^[\w.~+/=-]+$/);
const actionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("prepare"), indexId, bearer, form: launchForm }),
  z.object({
    action: z.literal("record"), indexId, bearer,
    address: z.string().regex(/^0x[0-9a-fA-F]{40}$/), tx: z.string().regex(/^0x[0-9a-fA-F]{64}$/),
  }),
]);

const json = (value: unknown, status = 200) => NextResponse.json(value, {
  status, headers: { "Cache-Control": "private, no-store" },
});

function sessionAccount(request: NextRequest) {
  const user = getAccount(request.cookies.get(SESSION_COOKIE)?.value);
  return user?.password !== "privy" && !demoAccountsAllowed() ? null : user;
}

/** The index's coin with its live BaseStonk figures. `stats` is null while BaseStonk is still indexing the coin. */
export async function GET(request: NextRequest) {
  const id = indexId.safeParse(request.nextUrl.searchParams.get("indexId"));
  if (!id.success) return json({ error: "Name an index." }, 400);
  const coin = await syncedRead(() => indexCoin(id.data));
  if (!coin) return json({ coin: null });
  const stats = await getCoinStats(coin.address, coin.creator).catch(() => undefined);
  return json({ coin, url: coinUrl(coin.address), stats: stats ?? null, unavailable: stats === undefined });
}

export async function POST(request: NextRequest) {
  try {
    const origin = request.headers.get("origin");
    if (request.headers.get("sec-fetch-site") === "cross-site" ||
        (origin && new URL(origin).host !== request.headers.get("host"))) {
      return json({ error: "Open Stockmix directly to continue." }, 403);
    }
    const body = await request.text();
    if (body.length > 16_000) return json({ error: "This request is too large." }, 413);
    const parsed = actionSchema.safeParse(JSON.parse(body));
    if (!parsed.success) return json({ error: parsed.error.issues[0]?.path[0] === "form" ? parsed.error.issues[0].message : "Check the form fields and try again." }, 400);
    const command = parsed.data;
    if (request.headers.get("x-vercel-ip-country") === "US") {
      return json({ error: "Launching a coin isn’t available in the United States." }, 451);
    }
    const user = await syncedRead(() => sessionAccount(request));
    if (!user) throw new DeskError("Sign in to continue.", 401);
    const index = await syncedRead(() => ownedIndex(user, command.indexId));

    // The session proves which wallet is asking: BaseStonk only issues one against that wallet's signature.
    const wallet = await sessionWallet(command.bearer).catch(() => { throw new CoinError("Couldn’t reach BaseStonk. Try again.", 503); });
    if (!wallet) throw new CoinError("Your BaseStonk session expired. Sign again to continue.", 401);

    if (command.action === "prepare") {
      if (await syncedRead(() => indexCoin(index.id))) throw new CoinError("This index already has a coin.", 409);
      const [stocks, admitted] = await Promise.all([getStocks(), getBasketAssets().catch(() => null)]);
      const { request: launch, basket } = launchRequest({
        positions: index.positions, form: command.form, stocks, creator: wallet, admitted: admitted ? new Set(admitted) : undefined,
      });
      const result = await prepareLaunch(launch, command.bearer);
      if (!result.ok) return json({ error: result.message, verdict: result.verdict, retryAfter: result.retryAfter }, result.status);
      return json({
        token: result.token, tx: result.tx, approvalTx: result.approvalTx, verdict: result.verdict, expiresAtBlock: result.expiresAtBlock,
        basket: basket?.slots ?? null, unavailable: basket?.unavailable ?? [], holdings: basket?.holdings ?? 0,
      });
    }

    const coin = await launchedCoin(command.address, command.tx).catch(() => { throw new CoinError("Couldn’t reach BaseStonk. Try again.", 503); });
    if (!coin) throw new CoinError("BaseStonk hasn’t picked up this launch yet. Try again in a moment.", 409);
    if (coin.creator.toLowerCase() !== wallet) throw new CoinError("That coin was launched from a different wallet.", 403);
    const stocks = await getStocks();
    return json(await syncedWrite(() => {
      saveIndexCoin(user, index.id, { address: coin.address as `0x${string}`, symbol: coin.symbol, name: coin.name, creator: wallet, tx: command.tx });
      return { desk: readDesk(user, stocks) };
    }));
  } catch (error) {
    if (error instanceof DeskError || error instanceof CoinError) return json({ error: error.message }, error.status);
    if (error instanceof SyntaxError) return json({ error: "Invalid request." }, 400);
    console.error("Stockmix coin request failed", error);
    return json({ error: "Something went wrong. Try again." }, 500);
  }
}
