import { NextRequest } from "next/server";

/** Receives crashes from the browser's error pages and writes them to the server log, where they can be read. */
export async function POST(request: NextRequest) {
  const origin = request.headers.get("origin");
  if (request.headers.get("sec-fetch-site") === "cross-site" || (origin && new URL(origin).host !== request.headers.get("host"))) {
    return new Response(null, { status: 403 });
  }
  const body = (await request.text()).slice(0, 8_000);
  console.error("client-error", body);
  return new Response(null, { status: 204 });
}
