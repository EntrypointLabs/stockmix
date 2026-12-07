---
name: stockmix
description: Find, inspect, design and buy Stockmix stock indexes (baskets of tokenized stocks on Base with locked rules) when the user asks about stock indexes, a themed basket of stocks such as "AI and chips" or "robotics", or buying many stocks in one order.
tags: [stocks, indexes, base, tokenized-stocks, defi]
metadata:
  clawdbot:
    emoji: "📈"
    homepage: "https://mandate-ecru.vercel.app"
---

# Stockmix

Stockmix lets a creator build a stock index from a plain-words description or by picking stocks, publish it with locked rules (a cap per company, a cash floor, a fixed creator fee), and let anyone buy the whole basket in one order. Each published index can have an on-chain vault: the buyer deposits USDC and receives index shares, and can redeem them at any time for the underlying tokens.

Stockmix has a public API for agents. It needs no key and no account.

- Base URL: `https://mandate-ecru.vercel.app/api/agent/v1`
- Plain-text endpoint guide: `https://mandate-ecru.vercel.app/llms.txt`

## When To Use

- The user wants a ready-made basket of stocks: "show me stock indexes", "is there an AI index?", "what does Robots at Work hold?"
- The user describes a basket they want: "build me an index of chip makers, max 20% each, keep 10% in cash".
- The user wants to buy an index with USDC from their Bankr wallet.

Do not use it for single-stock trades, price charts of one stock, or anything outside Stockmix's indexes.

## Read This First: Where Buying Works

Check `execution.bankrCanExecute` in every `buy/prepare` response before sending anything.

- Stockmix's vaults are currently on **Base Sepolia (chain 84532)**, a test network whose USDC and stock tokens are test tokens with no value.
- Bankr's wallet API sends transactions on main networks only (Base is 8453). It cannot send to Base Sepolia.
- So today a Bankr agent can **list indexes, read an index and design a basket**, but **cannot complete a purchase**. `buy/prepare` says so itself: `"bankrCanExecute": false` with a `reason`.
- When `bankrCanExecute` is `false`: do not call `wallet/submit`, do not change `chainId` (the contracts exist only on the chain named in the response), tell the user plainly, and give them the index's `url` so they can buy on the page.
- When `bankrCanExecute` is `true`, follow "Buy An Index" below.

## Rules

- No investment advice. Report what an index holds and what it charges. Never promise or predict returns.
- Buy only the index and the amount the user asked for. Confirm both, and the creator fee, before submitting.
- Buying is not offered to people in the United States. `buy/prepare` answers HTTP 451 for callers there; do not look for a way around it.
- A gated index shows only its largest one or two holdings (`basket.visible: false`). Say how many are hidden. Never guess them.
- Limits: 60 reads and 10 POSTs per minute per client. On HTTP 429 wait the `Retry-After` seconds.

## Quick Start

```bash
STOCKMIX=https://mandate-ecru.vercel.app/api/agent/v1

# List indexes (optional: ?q=robotics&limit=10)
curl -s "$STOCKMIX/indexes"

# One index: rules, basket, fee, vault
curl -s "$STOCKMIX/indexes/robots-at-work"

# Design a basket from a description
curl -s -X POST "$STOCKMIX/build" -H "Content-Type: application/json" \
  -d '{"description": "Robotics, no crypto, max 25% per company, keep 5% in cash"}'

# Prepare the transactions that buy 25 USDC of an index
curl -s -X POST "$STOCKMIX/buy/prepare" -H "Content-Type: application/json" \
  -d '{"indexId": "robots-at-work", "amountUsdc": 25}'
```

## Find And Inspect Indexes

`GET /indexes` returns `{ "indexes": [...], "count": n }`. Each index has:

| Field | Meaning |
|---|---|
| `id` | Use it in every other call |
| `name`, `creator`, `description`, `themes` | What it is and who made it |
| `feeBps`, `feePercent` | The creator's fee on each purchase (50 bps = 0.5%). There is no other fee |
| `sharePriceUsd` | Value of one index share in the Stockmix app |
| `holdings`, `holders` | Number of stocks, number of holders |
| `basketVisible` | `false` when the full basket is shared only with holders and past buyers |
| `url` | The index page, for the user to open |

`GET /indexes/{id}` adds `rules` (`maxWeightPercent`, `cashFloorPercent`, `autoTrim`), `basket` (`shown` holdings with `symbol`, `name`, `weightPercent` and, where public, `why`; `hidden` count; `cashPercent`) and `onchain`:

- `"status": "published"`: has a vault. Includes `vault`, `sharePriceUsd`, `feeBps` and `network` (`chainId`, `name`, `testnet`, `bankrSupported`).
- `"status": "none"`: no vault. It can only be bought in the Stockmix app; give the user `url`.
- `"status": "unavailable"`: the chain could not be read. Try again shortly.

## Design A Basket

`POST /build` with `{"description": "..."}` (3 to 1200 characters) returns a `proposal`:

- `basket.holdings`: `symbol`, `name`, `weightPercent`, `why` (the reason it fits) and `shapedBy` (the rule that set its weight).
- `rules`: the cap per company and the cash share read from the text.
- `notices`: things the user should know, such as a company that is not available as a tokenized stock (`kind: "unavailable"`).
- `publish.url`: where a person turns the proposal into a published index.

A proposal is not an index. Publishing needs the user to open `publish.url`, sign in to Stockmix and confirm the rules; an agent cannot publish. Show the user the holdings, weights and notices, then give them the link.

## Buy An Index

1. **Confirm** the index, the USDC amount and the fee (`feePercent`) with the user.
2. **Prepare**: `POST /buy/prepare` with `{"indexId": "...", "amountUsdc": 25, "slippageBps": 100}`. `amountUsdc` is 1 to 1,000,000 with up to six decimals. `slippageBps` is optional (1 to 1000, default 100 = 1%).
3. **Check** `execution.bankrCanExecute`. If `false`, stop and follow "Read This First".
4. **Check funds**: the wallet needs `quote.amountUsdc` USDC and a little ETH for gas on the chain in `network`.
5. **Submit `transactions[0]`** (USDC `approve`) through Bankr and wait for it to confirm.
6. **Submit `transactions[1]`** (vault `deposit`) only after the first shows `status: "success"`, and wait for it to confirm.
7. **Report** both transaction hashes and the index `url`. The wallet now holds index shares (an ERC-20 at the `vault` address).

The response looks like this (calldata shortened):

```json
{
  "index": { "id": "robots-at-work", "name": "Robots at Work", "url": "https://mandate-ecru.vercel.app/i/robots-at-work" },
  "network": { "chainId": 84532, "name": "Base Sepolia", "testnet": true, "bankrSupported": false },
  "execution": { "bankrCanExecute": false, "reason": "This vault is on Base Sepolia (chain 84532), a test network ..." },
  "vault": "0x793B2508110FFF10813CaEA3f86AA7fd801F29c9",
  "usdc": "0xab2ba218d1b2e1ddbac71dff8e2fc328a250e36d",
  "quote": {
    "amountUsdc": "25", "usdcIn": "25000000", "sharePriceUsd": "100", "feeBps": 0, "slippageBps": 100,
    "expectedShares": "0.25", "minShares": "0.2475", "minSharesRaw": "247500000000000000"
  },
  "transactions": [
    { "to": "0xab2ba218d1b2e1ddbac71dff8e2fc328a250e36d", "chainId": 84532, "value": "0", "data": "0x095ea7b3...017d7840", "description": "Approve 25 USDC for the Stockmix vault of Robots at Work" },
    { "to": "0x793B2508110FFF10813CaEA3f86AA7fd801F29c9", "chainId": 84532, "value": "0", "data": "0xe2bbb158...4de8c000", "description": "Buy 25 USDC of Robots at Work on Stockmix" }
  ]
}
```

### Submitting Through Bankr

Bankr sends one transaction per call and has no batch call, so submit the two in order. For each item of `transactions`, pass `to`, `chainId`, `value` and `data` through unchanged:

```bash
curl -s -X POST https://api.bankr.bot/wallet/submit \
  -H "X-API-Key: $BANKR_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "transaction": { "to": "<to>", "chainId": <chainId>, "value": "<value>", "data": "<data>" },
    "description": "<description>",
    "waitForConfirmation": true
  }'
```

- Keep `waitForConfirmation: true` so the response carries the receipt.
- Go on to the second transaction only when the first returns `"success": true` and `"status": "success"`.
- If either returns `"status": "reverted"` or `"success": false`, stop and tell the user what failed. Do not retry the deposit blindly.
- The wallet needs "Enable arbitrary contract calls" switched on and a read-write API key, or Bankr refuses raw submissions.

### What Protects The Buyer

- `approve` is for exactly the purchase amount and only for that vault.
- `quote.minShares` is the fewest shares the buyer accepts: the shares expected at the current share price, after the creator's fee, less `slippageBps`. The vault reverts instead of minting fewer.
- A quote goes stale as prices move. If more than a few minutes pass, or the deposit reverts, call `buy/prepare` again. If `approve` already confirmed for the same amount, submit only the new `deposit`; otherwise submit both.
- The vault's fee and rules are fixed when it is created. The creator never has custody of deposits.

## Errors

Every error is `{"error": {"code": "...", "message": "..."}}`. The `message` is written to be shown to the user.

| HTTP | `code` | What to do |
|---|---|---|
| 400 | `invalid_request` | Fix the body or query as the message says |
| 404 | `not_found` | No index has that id; list indexes again |
| 409 | `no_vault` | The index has no vault; send the user to its page |
| 429 | `rate_limited` | Wait `Retry-After` seconds |
| 451 | `region_restricted` | Buying is not offered in the United States; stop |
| 503 | `chain_unavailable` | The vault could not be read; try again shortly |

## Examples

**"What stock indexes can I buy?"** Call `GET /indexes`, show name, creator, fee and share price for a handful, and offer details on any.

**"What's in Compute Stack?"** Call `GET /indexes?q=compute`, then `GET /indexes/{id}`. Show the rules, the fee and `basket.shown`. If `basket.visible` is `false`, add: "The creator shares the other N holdings only with holders."

**"Make me an index of chip makers, nothing over 20%."** Call `POST /build`, show the holdings with weights and reasons plus any notices, then give `publish.url` to publish it.

**"Buy $50 of Robots at Work."** Confirm, call `POST /buy/prepare`, check `execution.bankrCanExecute`. If `true`, submit `approve`, wait, submit `deposit`, wait, report. If `false`, explain why using `execution.reason` and give the index `url`.

## References

- [references/api.md](references/api.md): every endpoint's request and response fields.

## Resources

- App: https://mandate-ecru.vercel.app
- Endpoint guide for agents: https://mandate-ecru.vercel.app/llms.txt
- Terms: https://mandate-ecru.vercel.app/terms
- Bankr wallet API: https://docs.bankr.bot
