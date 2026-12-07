import { NextResponse, type NextRequest } from "next/server";
import { dashboardUrl } from "@mandate/config";
import { rateLimit } from "./rate-limit";

const NO_STORE = "no-store";
/** Shared caches may hold a listing briefly: prices move about once a minute. */
export const SHORT_CACHE = "public, max-age=15, s-maxage=30, stale-while-revalidate=120";

export const agentJson = (body: unknown, init: { status?: number; cache?: string; headers?: Record<string, string> } = {}) =>
  NextResponse.json(body, { status: init.status ?? 200, headers: { "Cache-Control": init.cache ?? NO_STORE, ...init.headers } });

export const agentError = (status: number, code: string, message: string, extra: { headers?: Record<string, string>; details?: unknown } = {}) =>
  agentJson({ error: { code, message, ...(extra.details ? { details: extra.details } : {}) } }, { status, headers: extra.headers });

const LIMITS = { read: 60, write: 10 } as const;

/** A 429 response when this client has used its minute's allowance, otherwise null. */
export function limited(request: NextRequest, bucket: keyof typeof LIMITS) {
  const client = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "unknown";
  const result = rateLimit(`${bucket}:${client}`, LIMITS[bucket], 60_000);
  if (result.ok) return null;
  return agentError(429, "rate_limited", `Too many requests. Try again in ${result.retryAfter} seconds.`, {
    headers: { "Retry-After": String(result.retryAfter) },
  });
}

/** Absolute links for readers outside the browser. `dashboardUrl` is relative when both apps share one domain. */
export function linker(request: NextRequest) {
  return (path: string) => {
    const url = dashboardUrl(path);
    return /^https?:/.test(url) ? url : `${request.nextUrl.origin}${url}`;
  };
}

/** A JSON object body, or null when the request isn't one. */
export async function jsonBody(request: NextRequest): Promise<unknown | null> {
  if (!request.headers.get("content-type")?.startsWith("application/json")) return null;
  const text = await request.text();
  if (text.length > 8_000) return null;
  try { return JSON.parse(text); } catch { return null; }
}

/** Vercel sets the caller's country. The competition rules exclude products that let US users trade. */
export const restrictedRegion = (request: NextRequest) => request.headers.get("x-vercel-ip-country") === "US";
