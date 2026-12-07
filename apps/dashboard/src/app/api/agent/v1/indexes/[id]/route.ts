import type { NextRequest } from "next/server";
import { formatUnits } from "viem";
import { indexDetail, networkOf } from "@/lib/agent-api";
import { agentDeployment, publishedBy, readVaultQuote } from "@/lib/agent-chain";
import { agentError, agentJson, limited, linker, SHORT_CACHE } from "@/lib/agent-http";
import { findPublicIndex } from "@/lib/agent-index";
import { getStocks } from "@/lib/stocks";

async function onchain(id: string, publishers: string[]) {
  const network = networkOf(agentDeployment.chainId);
  try {
    const quote = await readVaultQuote(id);
    if (!quote || !publishedBy(quote, publishers)) return { status: "none" as const, network };
    return {
      status: "published" as const, network, vault: quote.vault,
      sharePriceUsd: formatUnits(quote.sharePrice, 18), feeBps: quote.feeBps,
    };
  } catch {
    return { status: "unavailable" as const, network };
  }
}

export async function GET(request: NextRequest, context: RouteContext<"/api/agent/v1/indexes/[id]">) {
  const blocked = limited(request, "read");
  if (blocked) return blocked;
  const { id } = await context.params;
  if (!/^[\w-]{1,120}$/.test(id)) return agentError(404, "not_found", "No index has this id.");
  const stocks = await getStocks();
  const found = await findPublicIndex(id, stocks);
  if (!found) return agentError(404, "not_found", "No index has this id.");
  return agentJson({ index: { ...indexDetail(found.index, stocks, linker(request)), onchain: await onchain(id, found.publishers) } }, { cache: SHORT_CACHE });
}
