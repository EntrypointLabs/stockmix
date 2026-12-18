# Pull request text for BankrBot/skills

Title: `Add stockmix skill`

---

## What it does

Adds a `stockmix` skill. [Stockmix](https://mandate-ecru.vercel.app) lets a creator build a stock index from a plain-words description or by picking stocks, publish it with locked rules (a cap per company, a cash floor, a fixed creator fee), and let others buy the whole basket of tokenized stocks in one order.

The skill teaches an agent to:

- list published indexes and read one (rules, fee, share price, holdings, vault);
- turn a description such as "robotics, no crypto, max 25% per company" into a proposed basket with a reason for each holding;
- prepare a purchase: Stockmix returns the two unsigned transactions (USDC `approve`, then vault `deposit` with a `minShares` guard), and the agent submits them one at a time through `POST /wallet/submit`, waiting for each confirmation.

It calls Stockmix's public agent API (`https://mandate-ecru.vercel.app/api/agent/v1`, described at `https://mandate-ecru.vercel.app/llms.txt`). The skill is instructions only: no scripts and no binaries.

## Example use cases

- "What stock indexes are on Stockmix?"
- "What's in Robots at Work, and what does it charge?"
- "Build me an index of chip makers, nothing over 20%, keep 10% in cash."
- "Buy 50 USDC of Robots at Work."

## Requirements

- **Keys:** none for Stockmix. Buying uses the agent's own Bankr API key (read-write, with arbitrary contract calls enabled).
- **Funds:** USDC for the purchase and a little ETH for gas. Listing, reading and designing indexes need nothing.
- **Fees:** the index creator's fee, 0% to 5% of each purchase, shown in every response as `feeBps`. Stockmix adds none.

## Limitation to know about

Stockmix's vaults are on **Base Sepolia (84532)** today, with test USDC and test stock tokens. Bankr's wallet API does not send to Base Sepolia, so a Bankr agent can list, read and design indexes but cannot complete a purchase yet. The skill and the API both say this plainly: `buy/prepare` returns `"execution": {"bankrCanExecute": false, "reason": "..."}` and the skill tells the agent to stop there, never to change `chainId`, and to send the user to the index page. Once vaults are on Base mainnet the same response returns `bankrCanExecute: true` and the documented flow applies with no change to the skill.

## Safety

- `approve` is for exactly the purchase amount and only for the vault.
- `deposit` carries `minShares`, so the vault reverts rather than fill at a worse price.
- The skill tells the agent to confirm index, amount and fee with the user first, to give no investment advice, and not to offer buying to people in the United States (the API answers 451 there).
- Gated baskets stay gated: the API returns only the holdings a signed-out visitor sees on the site.

## Testing

<!-- Fill in before opening: which agent you ran the skill in, and what you asked it. Bankr's guidelines ask for at least one. -->

## Checklist

- [x] Folder `stockmix/` with `SKILL.md` (`name` and `description` frontmatter) and `catalog.json`
- [x] `catalog.json` `slug` equals the folder name; `install.type` is `bankr`, `repoPath` is `stockmix`
- [x] `logo.svg` is Stockmix's own square mark
- [ ] Run in at least one agent
