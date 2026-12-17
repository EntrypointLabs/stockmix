import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { RESTRICTED_COUNTRIES } from "./config";

export const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });

export const solanaAddress = z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/);

/** Refuses cross-site calls and visitors from countries where these tokens aren't offered. */
export function refuse(request: NextRequest) {
  const origin = request.headers.get("origin");
  if (request.headers.get("sec-fetch-site") === "cross-site" || (origin && new URL(origin).host !== request.headers.get("host")))
    return json({ error: "Open Stockmix directly to continue." }, 403);
  if (RESTRICTED_COUNTRIES.has(request.headers.get("x-vercel-ip-country") ?? ""))
    return json({ error: "Tokenized stocks aren’t available to buy where you are." }, 451);
  return null;
}
