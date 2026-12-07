import type { NextRequest } from "next/server";
import { bankrExecution, buyRequest, networkOf, prepareBuy } from "@/lib/agent-api";
import { agentDeployment, publishedBy, readVaultQuote, type VaultQuote } from "@/lib/agent-chain";
import { agentError, agentJson, jsonBody, limited, linker, restrictedRegion } from "@/lib/agent-http";
import { findPublicIndex } from "@/lib/agent-index";
import { getStocks } from "@/lib/stocks";

export async function POST(request: NextRequest) {
  const blocked = limited(request, "write");
  if (blocked) return blocked;
  if (restrictedRegion(request)) return agentError(451, "region_restricted", "Buying indexes isn’t available in the United States.");
  const parsed = buyRequest.safeParse(await jsonBody(request));
  if (!parsed.success) {
    return agentError(400, "invalid_request",
      "Send JSON like {\"indexId\": \"robots-at-work\", \"amountUsdc\": 25}. amountUsdc is 1 to 1,000,000 with up to six decimals; slippageBps is 1 to 1000.");
  }
  const { indexId, amountUsdc, slippageBps } = parsed.data;
  const stocks = await getStocks();
  const found = await findPublicIndex(indexId, stocks);
  if (!found) return agentError(404, "not_found", "No index has this id.");
  const link = linker(request);
  const page = link(`/i/${indexId}`);
  const { usdc, chainId } = agentDeployment;

  let quote: VaultQuote | null;
  try {
    quote = usdc ? await readVaultQuote(indexId) : null;
  } catch {
    return agentError(503, "chain_unavailable", "The vault’s price couldn’t be read just now. Try again shortly.", { headers: { "Retry-After": "15" } });
  }
  if (!quote || !usdc || !publishedBy(quote, found.publishers)) {
    return agentError(409, "no_vault", `${found.index.name} has no on-chain vault, so there are no transactions to prepare. It can be bought on its page: ${page}`);
  }

  const network = networkOf(chainId);
  const prepared = prepareBuy({
    chainId, usdc, vault: quote.vault, indexName: found.index.name, amountUsdc, sharePrice: quote.sharePrice, feeBps: quote.feeBps, slippageBps,
  });
  return agentJson({
    index: { id: indexId, name: found.index.name, url: page },
    network,
    execution: bankrExecution(network),
    vault: quote.vault,
    usdc,
    ...prepared,
    instructions: "Send the transactions in order from the buying wallet, one at a time, waiting for each to confirm before the next. If one fails, stop. Prepare again if more than a few minutes pass.",
    quotedAt: new Date().toISOString(),
  });
}
