import { NextResponse, type NextRequest } from "next/server";
import { interpretRequest, MAX_REQUEST_LENGTH } from "@/lib/interpret";
import { getStocks } from "@/lib/stocks";

const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

/**
 * Reads an index description with a language model through Vercel AI Gateway. Answers `{ prefs: null }` when no
 * model is available (for example locally), and the builder falls back to its keyword parser.
 */
export async function POST(request: NextRequest) {
  const { text } = await request.json().catch(() => ({})) as { text?: unknown };
  if (typeof text !== "string" || !text.trim() || text.length > MAX_REQUEST_LENGTH) return json({ prefs: null }, 400);
  const token = process.env.AI_GATEWAY_API_KEY || request.headers.get("x-vercel-oidc-token") || process.env.VERCEL_OIDC_TOKEN;
  try {
    return json({ prefs: await interpretRequest(text, await getStocks(), token, AbortSignal.timeout(8000)) });
  } catch {
    return json({ prefs: null });
  }
}
