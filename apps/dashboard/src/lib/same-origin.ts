import type { NextRequest } from "next/server";

/** False for a request another site made the browser send. */
export function isSameOrigin(request: NextRequest) {
  const origin = request.headers.get("origin");
  return request.headers.get("sec-fetch-site") !== "cross-site" && (!origin || new URL(origin).host === request.headers.get("host"));
}

const RESTRICTED = new Set((process.env.STOCKMIX_RESTRICTED_COUNTRIES || "US").split(",").map((code) => code.trim().toUpperCase()));

/** Vercel sets the visitor's country. The tokens can't be offered in some, the United States among them. */
export const restrictedRegion = (request: NextRequest) => RESTRICTED.has(request.headers.get("x-vercel-ip-country") ?? "");
