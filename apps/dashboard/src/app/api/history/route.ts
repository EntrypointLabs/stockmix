import { NextResponse, type NextRequest } from "next/server";
import { getStocks } from "@/lib/stocks";

const MAX_SYMBOLS = 40;

/** Price histories for the stocks a page didn't ship, as multiples of the latest close. */
export async function GET(request: NextRequest) {
  const symbols = new Set((request.nextUrl.searchParams.get("symbols") ?? "").split(",").filter(Boolean));
  if (!symbols.size || symbols.size > MAX_SYMBOLS) return NextResponse.json({ error: `Ask for 1 to ${MAX_SYMBOLS} symbols.` }, { status: 400 });
  const histories = Object.fromEntries((await getStocks()).flatMap((stock) =>
    symbols.has(stock.symbol) && stock.history ? [[stock.symbol, stock.history]] : []));
  return NextResponse.json(histories, { headers: { "Cache-Control": "public, max-age=300, s-maxage=900, stale-while-revalidate=3600" } });
}
