import type { NextRequest } from "next/server";
import { dailyPrices } from "@/lib/solana/coingecko";
import { json } from "@/lib/solana/request";
import { getSolanaStocks } from "@/lib/solana/stocks";

export async function GET(request: NextRequest) {
  const wanted = new Set((request.nextUrl.searchParams.get("ids") ?? "").split(",").slice(0, 10));
  try {
    const ids = (await getSolanaStocks()).map((s) => s.coinId).filter((id) => wanted.has(id));
    const history: Record<string, number[]> = {};
    for (const id of ids) {
      try { history[id] = await dailyPrices(id, 90); } catch {}
    }
    return json({ history });
  } catch {
    return json({ history: {} }, 502);
  }
}
