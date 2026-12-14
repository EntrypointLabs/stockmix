import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE } from "@mandate/config";
import { DeskError } from "@/lib/desk-db";
import { sessionAccount } from "@/lib/desk-session";
import { syncedRead } from "@/lib/desk-sync";
import { trade, tradeAction } from "@/lib/live";
import { LIVE } from "@/lib/network";
import { isSameOrigin, restrictedRegion } from "@/lib/same-origin";
import { getStocks } from "@/lib/stocks";

export const maxDuration = 60;

const json = (value: unknown, status = 200) => NextResponse.json(value, { status, headers: { "Cache-Control": "private, no-store" } });

/** Buys and sells with real money: review an order, get each stock's transaction, and report what was sent. */
export async function POST(request: NextRequest) {
  try {
    if (!LIVE) return json({ error: "That isn’t available yet." }, 404);
    if (!isSameOrigin(request)) return json({ error: "Open Stockmix directly to continue." }, 403);
    if (!request.headers.get("content-type")?.startsWith("application/json")) return json({ error: "Use a JSON request." }, 415);
    const parsed = tradeAction.safeParse(await request.json());
    if (!parsed.success) return json({ error: "Check the amount and try again." }, 400);
    const user = await syncedRead(() => sessionAccount(request.cookies.get(SESSION_COOKIE)?.value));
    if (!user) return json({ error: "Sign in to continue." }, 401);
    // Selling stays open everywhere, so nobody is stuck with what they hold.
    if (parsed.data.action === "review" && parsed.data.side === "buy" && restrictedRegion(request)) {
      return json({ error: "Buying indexes isn’t available in your country." }, 451);
    }
    return json(await trade(user, parsed.data, await getStocks()));
  } catch (error) {
    if (error instanceof DeskError) return json({ error: error.message }, error.status);
    if (error instanceof SyntaxError) return json({ error: "Invalid request." }, 400);
    console.error("Stockmix trade failed", error);
    return json({ error: "Something went wrong. Try again." }, 500);
  }
}
