import { DEFAULT_SLIPPAGE_BPS, AGENT_API_VERSION, type Network } from "./agent-api";

/** The plain-text description of the agent API served at /llms.txt and /api/agent. */
export function agentGuide(origin: string, network: Network) {
  const api = `${origin}/api/agent/${AGENT_API_VERSION}`;
  return `# Stockmix

> Stockmix lets a creator build a stock index from a plain-words description or by picking stocks, publish it with locked rules, and let others buy the whole basket in one order. Indexes hold tokenized stocks on Base.

This file describes Stockmix's public API for AI agents. It needs no key. All responses are JSON. Errors have the shape {"error": {"code": "...", "message": "..."}}. Limits per client per minute: 60 reads, 10 writes (POST); a 429 carries a Retry-After header in seconds.

Base URL: ${api}

## Endpoints

### GET ${api}/indexes
Lists published indexes. Optional query: q (matches name, creator or theme), limit (1-100, default 50).
Returns {"indexes": [{id, name, creator, description, themes, feeBps, feePercent, sharePriceUsd, holdings, holders, basketVisible, url, api}], "count"}.
- feeBps is the creator's fee on each purchase in basis points (50 = 0.5%). There is no other fee.
- sharePriceUsd is the value of one index share in the Stockmix app.
- url is the index page for a person to open.

### GET ${api}/indexes/{id}
One index: the listing fields plus its rules, its basket and its on-chain vault.
- basket.visible false means the creator shares the full basket only with holders and past buyers. basket.shown then holds only the largest one or two holdings and basket.hidden counts the rest. Never guess the hidden holdings.
- onchain.status is "published" (with vault, sharePriceUsd, feeBps and the network), "none" (no vault yet, so it can only be bought in the app) or "unavailable" (the chain could not be read; try again).

### POST ${api}/build
Body: {"description": "robotics, no crypto, max 25% per company, keep 5% in cash"} (3-1200 characters).
Turns a description into a proposed basket: holdings with weights and a reason each, the rules read from the text, and notices (for example a company that is not available as a tokenized stock).
The result is a proposal, not a published index. Publishing needs a person: give them publish.url, where they sign in and confirm.

### POST ${api}/buy/prepare
Body: {"indexId": "robots-at-work", "amountUsdc": 25, "slippageBps": ${DEFAULT_SLIPPAGE_BPS}} (amountUsdc 1-1,000,000; slippageBps 1-1000, default ${DEFAULT_SLIPPAGE_BPS}).
Returns the unsigned transactions that buy the index through its vault, in order:
1. USDC approve(vault, amount)
2. vault deposit(usdcIn, minShares)
Each is {to, chainId, value, data, description}. Send them one at a time from the buying wallet and wait for each to confirm before sending the next. If the first fails, stop.
quote.minShares is the fewest shares the buyer accepts: the shares expected at the current share price after the creator's fee, less slippageBps. The vault reverts instead of minting fewer. A quote goes stale as prices move; prepare again rather than reusing one older than a few minutes.
${network.testnet
    ? `network and execution say where the vault lives. Vaults are on ${network.name} (chain ${network.chainId}), a test network: its USDC and stock tokens are test tokens with no value. When execution.bankrCanExecute is false, a Bankr agent cannot send these transactions. Say so; never change chainId.`
    : "This deployment has no vaults, so this endpoint answers 409 no_vault. Send the person to the index page to buy."}
This endpoint answers 451 for callers in the United States, where buying is not offered.

## Rules for agents
- Stockmix does not give investment advice. Report what an index holds and charges; do not promise returns.
- Buy only when the person asked for that index and that amount.
- Do not offer buying to people in the United States.

## Pages for people
- Explore indexes: ${origin}/explore
- Build an index: ${origin}/create?mode=prompt
- Terms: ${origin}/terms
`;
}
