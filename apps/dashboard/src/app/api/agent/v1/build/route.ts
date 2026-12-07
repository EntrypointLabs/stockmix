import type { NextRequest } from "next/server";
import { buildRequest, proposedBasket } from "@/lib/agent-api";
import { agentError, agentJson, jsonBody, limited, linker } from "@/lib/agent-http";
import { buildBasket, parsePrefs } from "@/lib/engine";
import { interpretRequest } from "@/lib/interpret";
import { getStocks } from "@/lib/stocks";

export async function POST(request: NextRequest) {
  const blocked = limited(request, "write");
  if (blocked) return blocked;
  const parsed = buildRequest.safeParse(await jsonBody(request));
  if (!parsed.success) return agentError(400, "invalid_request", "Send JSON like {\"description\": \"...\"} with 3 to 1200 characters.");
  const { description } = parsed.data;
  const stocks = await getStocks();
  const token = process.env.AI_GATEWAY_API_KEY || request.headers.get("x-vercel-oidc-token") || process.env.VERCEL_OIDC_TOKEN;
  const read = await interpretRequest(description, stocks, token, AbortSignal.timeout(8000)).catch(() => null);
  const prefs = read ?? parsePrefs(description, stocks);
  return agentJson({ proposal: proposedBasket(description, prefs, buildBasket(prefs, stocks), stocks, read ? "model" : "keywords", linker(request)) });
}
