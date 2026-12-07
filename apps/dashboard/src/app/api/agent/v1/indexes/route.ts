import type { NextRequest } from "next/server";
import { z } from "zod";
import { indexSummary } from "@/lib/agent-api";
import { agentError, agentJson, limited, linker, SHORT_CACHE } from "@/lib/agent-http";
import { readDesk } from "@/lib/desk-db";
import { syncedRead } from "@/lib/desk-sync";
import { getStocks } from "@/lib/stocks";

const query = z.object({
  q: z.string().trim().max(60).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export async function GET(request: NextRequest) {
  const blocked = limited(request, "read");
  if (blocked) return blocked;
  const parsed = query.safeParse(Object.fromEntries(request.nextUrl.searchParams));
  if (!parsed.success) return agentError(400, "invalid_request", "limit must be 1 to 100 and q at most 60 characters.");
  const stocks = await getStocks();
  // Read as a signed-out visitor, so every gated basket arrives already redacted.
  const { indexes } = await syncedRead(() => readDesk(null, stocks));
  const link = linker(request);
  const term = parsed.data.q?.toLowerCase();
  const listed = indexes.map((index) => indexSummary(index, stocks, link))
    .filter((index) => !term || [index.name, index.creator, ...index.themes].some((text) => text.toLowerCase().includes(term)));
  return agentJson({ indexes: listed.slice(0, parsed.data.limit), count: listed.length }, { cache: SHORT_CACHE });
}
