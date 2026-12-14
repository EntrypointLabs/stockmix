import { NextResponse, type NextRequest } from "next/server";
import { tradability } from "@/lib/live";
import { LIVE } from "@/lib/network";
import { getStocks } from "@/lib/stocks";

const MAX_SYMBOLS = 12;

/** Which of the stocks can be bought and sold on Base right now. */
export async function GET(request: NextRequest) {
  const symbols = [...new Set((request.nextUrl.searchParams.get("symbols") ?? "").split(",").filter(Boolean))];
  if (!LIVE) return NextResponse.json({});
  if (!symbols.length || symbols.length > MAX_SYMBOLS) return NextResponse.json({ error: `Ask for 1 to ${MAX_SYMBOLS} symbols.` }, { status: 400 });
  try {
    return NextResponse.json(await tradability(symbols, await getStocks()), { headers: { "Cache-Control": "public, max-age=300, s-maxage=600" } });
  } catch {
    return NextResponse.json({ error: "Couldn’t check right now." }, { status: 503 });
  }
}
