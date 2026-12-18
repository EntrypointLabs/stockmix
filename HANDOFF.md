# Stockmix: handoff

Last updated 7 December 2026.

Stockmix lets someone build a stock index (by describing it in plain words or picking stocks), publish it
with locked rules, and let other people buy it in one order. It is an entry for Base's Stocks Maxxing
Season, Programmable Stock Markets track, under the "Build-your-own stock indexes" idea.

## Where it stands

| Area | State |
|---|---|
| Web app, full flow | Working. On `main` and live at mandate-ecru.vercel.app (Vercel project `mandate`) |
| Accounts, indexes, orders | Server-side SQLite (`apps/dashboard/src/lib/desk-db.ts`), not browser storage |
| Shared storage on Vercel | Blob store connected (3 December 2026); the SQLite file is synced through it |
| Sign-in | Privy, live. Email code and Google confirmed working; Apple parked, untested. Demo password accounts hidden |
| Stock list and prices | Coinbase's public API, cached about a minute, snapshot fallback. Stocks it doesn't price (485 of 498 on 13 December 2026) use the underlying share's latest close times the token's multiplier, marked `lastClose` |
| Chart history | Backtest on real daily closes (`apps/dashboard/src/lib/price-history.ts`, Yahoo Finance data, cached 15 minutes; pages ship history for the stocks in `PROFILES` and fetch the rest from `/api/history`); simulated fallback in `apps/dashboard/src/lib/history.ts` |
| Vault contracts | Redeployed to Base Sepolia on 7 December 2026 from a fresh key, with publish permits and a per-purchase creator fee. Addresses in `contracts/deployments/84532.json`; factory `0x3258c5d37e24a1e015fc8c29ad4b9998b3552b2f`, sample vault (Robots at Work) `0x793B2508110FFF10813CaEA3f86AA7fd801F29c9` |
| Wallet at sign-in | `PRIVY_CONFIG` (`apps/dashboard/src/lib/privy-config.ts`) creates a Privy wallet at sign-in. The index page and Portfolio load Privy lazily (`embedded-wallet.tsx`, `privy-wallet-source.tsx`); the on-chain card buys with that wallet with no pop-ups. `/api/desk` action `gas` sends 0.0001 test ETH from the operations key to a linked wallet, at most 5 times per account (tested on Base Sepolia). **The Privy part has not been run in a real browser session yet**: sign in on the live site and buy from an index page to confirm. A browser wallet still works as before |
| On-chain prices | `/api/oracle` copies live Coinbase prices onto the test oracle when one has moved 0.25%. Called daily by Vercel Cron and whenever an on-chain panel opens |
| First sign-in setup | `/welcome` (`apps/dashboard/src/components/welcome.tsx`). A new Privy account picks a photo, display name and username, then funds its wallet with the Transfer Receive panel or skips. Saving the profile sets `profiles.onboarded`; until then the app shell sends the account back to `/welcome` |
| Installable app (PWA) | `app/manifest.ts`, icons and store screenshots in `public/pwa/`, `public/sw.js` (production only: network-first pages with `/offline` as the fallback, cached static assets, never `/api/`), `components/pwa.tsx`. Android and desktop Chrome/Edge get an Install button from `beforeinstallprompt`; iOS has no install API, so signed-in phones see Share → Add to Home Screen steps after 4 seconds (dismissed for 14 days). Settings → App has the same entry. `theme-color` follows Invest/Creator. Bump `VERSION` in `sw.js` when its caching rules change |
| Builder | Works signed out; sign-in is asked for at the publish step and the draft survives it |
| Wallet and on-chain buy/redeem/trim | On the index page ("On-chain vault" panel), reading and writing the deployed contracts |
| Terms and Privacy | `/terms`, `/privacy`, linked from sign-up and the footer |
| Landing | Our own code (`apps/web/src/components/landing.tsx`, `apps/web/src/app/landing.css`) |
| Creator fees | Any fee from 0% to 5% per purchase, editable in Creator Studio (cuts at once, rises after 7 days' notice) |
| Gated baskets | Full holdings only for the creator, holders and past buyers; redacted on the server |
| Tests | 150, Vitest: engine, fees, gating, wallet linking, Blob sync, oracle sync, agent API, BaseStonk, vault, deploy |

### The own-wallet version (13 December 2026)

Built and off by default (`NEXT_PUBLIC_STOCKMIX_LIVE`). Where things are in `apps/dashboard/src`:

- `lib/network.ts` chooses Base or Base Sepolia. `lib/live.ts` runs reviews, trades and balances; `lib/swaps.ts` splits
  an order and reads receipts; `lib/swaps-db.ts` stores orders and which shares belong to which index; `lib/kyber.ts`
  is the only caller of KyberSwap; `lib/tradable.ts` checks that a stock can be bought and sold.
- `components/live-ticket.tsx` and `components/use-order.ts` are the trade panel, used on index pages and in the feed.
- `components/live-terms.tsx` has draft Terms and Privacy for this version. A lawyer still has to review them.

Tested against Base's live prices with pretend balances and simulated transactions. Not yet tested: a real trade, or
Privy sign-in and gas sponsorship in this mode.

## To do by hand

These need an account or a key this repository can't hold.

1. **Blob store: done.** It is connected to `mandate` for Production and Preview. New stores set
   `BLOB_STORE_ID` and sign in with the deployment's OIDC token; older ones set `BLOB_READ_WRITE_TOKEN`. Either
   switches the app to the shared database.
2. **Privy: email code and Google work on the live site** (signed in by the owner, 3 December 2026; Portfolio
   loads and survives a refresh). **Apple sign-in is parked** by the owner's decision and has not been tested;
   before relying on it, check it is enabled in dashboard.privy.io and try it once.
3. **Contracts: deployed.** To redeploy: `pnpm contracts:build && PRIVATE_KEY=0x… node contracts/scripts/deploy.mjs`
   and commit the `contracts/deployments/84532.json` it writes. The deployer (`0x05c6…dB00`) owns the mock oracle
   and signs publish permits; its key is on Vercel as `MANDATE_PUBLISHER_KEY` (sensitive) and nowhere else, so a
   redeploy from another key needs that variable replaced. It holds about 0.05 test ETH for oracle updates.
4. **Read `/terms` and `/privacy`.** They promise that demo data is deleted after judging. Their contact,
   `NEXT_PUBLIC_MANDATE_CONTACT`, is set on Vercel to the team address (3 December 2026).

## Decisions taken

- **Testnet (Base Sepolia).** The rules allow it, and it sidesteps the open mainnet questions (can a
  contract hold B20 stock tokens, and where would it trade). Stock tokens, USDC, the price oracle and the
  swap venue are mocks we deploy.
- **The landing is ours.** The previous "approved landing" downloaded cash.app's live HTML and compiled
  JavaScript on every Vercel build and rewrote its text. That was a copyright and eligibility risk and made
  our build depend on their site. It is deleted; `landing.tsx` rebuilds the same look in our own code and is the
  landing. `cash-app-preview/` and `vercel.json` are gone.
- **Design reference: Robinhood.** Sign-in and Portfolio follow Robinhood's web app. Portfolio copies its home
  layout: a large balance that follows the cursor on a bare line chart coloured by direction, range tabs
  underlined in that colour, a Buying power row that opens, flat History rows, and a sticky holdings card on the
  right (below the chart on phones). Screenshots: `screenshots/portfolio-*.png`.
- **Coinbase Advanced, one to one (7 December 2026).** The whole app (not `/` or `/account`) is dark:
  `[data-theme="dark"]` in `globals.css` holds Coinbase's neutrals (#0a0b0d surfaces, #1e2025 pills, #8a919e grey
  text) with Stockmix red only on primary buttons and active states. `apps/dashboard/src/components/mode.tsx` sets the theme before
  first paint and keeps a section, Invest or Creator (`data-mode`), which only changes the navigation.
- **App shell** (`apps/dashboard/src/components/nav.tsx`): an 80px icon rail (icon over label: Portfolio, Markets, Orders; in
  Creator, Studio, New index, Markets) with the Creator switch at its foot, like Coinbase's Advanced toggle; a top bar
  with the page title, Transfer and the avatar (photo, or the username's initial); a bottom tab bar on phones.
  `/portfolio`, `/transfer` and `/orders` are full-bleed (`site-main.tsx`).
- **Portfolio** (`/portfolio`) follows Coinbase Advanced's Portfolio: a second panel (Total balance, the indexes
  held, Fund your wallet, Buying power, on-chain vaults), then the balance with a small chart, Overview and
  Transactions tabs, and collapsible Cash, Indexes and What moved it sections. `/orders` lists every order.
- **Transfer** (`/transfer`, `apps/dashboard/src/components/fund-wallet.tsx`) funds the Privy wallet. It uses the standard Receive
  layout: network picker (Base Sepolia live, Solana shown as Soon), USDC balance, QR code, address with Copy, a
  wrong-network warning, Privy's Add funds sheet (`useAddFunds`, sandbox on testnet) and a test USDC faucet (the
  server tops up gas once the wallet is linked). Funding must be enabled for the app in the Privy dashboard for the
  Add funds sheet to open. Official marks: `apps/dashboard/public/brand/usdc.svg` and `solana-mark.svg` (both from Privy's bundle).
- **Not done yet:** buying power still comes from the server ledger ($10,000 at sign-up), not wallet USDC. That needs
  vault deposits per index. Also pending: the first-sign-in setup (display name, photo, fund), with the `profile` desk
  action and `profiles` table already in place.
- **Profile** (`/profile`): avatar header, Account rows that edit in place (username rename via the `rename` desk
  action, which also updates the creator name on the account's indexes), linked wallets and sign out. Privy accounts
  start as `@member_…` and are prompted to pick a username.
- **Browser crashes** go to the server log through `/api/client-error` (`apps/dashboard/src/app/error.tsx`, `global-error.tsx`).
- **Demo password accounts once Privy is on:** hidden, so there is one account system. Set
  `MANDATE_ALLOW_DEMO_ACCOUNTS=1` to keep them as a "Use a demo account instead" link (useful if judges
  should not need their own email).
- **Storage:** the SQLite file is synced to one private Vercel Blob with ETag-checked writes
  (`apps/dashboard/src/lib/desk-sync.ts`). Chosen because it needs no new vendor and keeps the existing SQL. Fine for
  demo traffic; every write uploads the whole file, so move to Postgres if usage grows.

## Creator fees and gated baskets (3 December 2026)

**Fee cap: 5.00% per purchase** (`MAX_FEE_BPS = 500` in `apps/dashboard/src/lib/fees.ts`), in steps of 0.01% (whole basis points).
Traditional fund front-end loads top out around 5.75%, and above about 5% a one-off fee eats most of a year's
expected return. Enforced by zod (`feeBpsSchema`) on publish, on fee edits and on orders, not only in the form.

**Fee edits** (Creator Studio, `updateIndexSettings` in `desk-db.ts`, rules in `planFeeChange`):
- A cut applies immediately. A rise is scheduled 7 days ahead (`FEE_NOTICE_DAYS`) and shown on the index page
  ("Rising to 2% on …"). Setting the current fee again cancels a scheduled rise.
- Every order carries the fee rate the buyer reviewed (`feeBps`). The server charges the fee in force, and
  refuses the order ("The creator fee changed. Review the order again.") if that fee is higher than the one shown.
  If it's lower, the buyer pays the lower fee. So nobody pays more than what they saw.
- Each change goes into the index's Activity log (kind `fee`; visibility changes are kind `visibility`).

**Who sees the basket.** Gated by default, including the three samples. The full basket goes to the creator,
anyone holding the index, and anyone who has ever bought it (it stays visible after they sell). Creators can
choose to publish openly: the "Show the full basket to everyone" toggle, off by default, in the composer and in
Creator Studio.

Everyone else gets `redactIndex()` (`apps/dashboard/src/lib/gate.ts`), applied in `readDesk`/`readPublicIndex`. They see the
name, creator, themes, a public description, the rules and fee, the number of stocks, cash, the performance
chart and stats (computed on the server from the full basket), and a teaser: the largest holding for 3 to 4
stocks, the largest two for 5 or more, never more than half the basket. Not sent to them: other positions and
their reasons, the creator's original prompt, simulated price moves, trim proposals (replaced by a "trim awaits
approval" flag), and symbols in the activity log (rewritten by kind).

Where holdings could leak, and how each is handled:

| Place | Handling |
|---|---|
| `/api/desk` JSON | Redacted per reader in `readDesk` |
| `/i/[id]` page and RSC payload | Carries no index data (the client loads it from the API). Checked: no hidden symbols beyond the stock universe list |
| Link previews (`generateMetadata`) | Built from the signed-out view: public description, fee, cap |
| Explore cards and search | Teaser symbols and a count only; the server-rendered list is the signed-out view |
| Activity log, trim proposals | Rewritten without symbols; proposal replaced by a flag |
| Client JS bundle | Sample seeds moved to `apps/dashboard/src/lib/seeds.ts` (server only); the store starts empty. Their prompts plus the public engine would rebuild the baskets |
| Creator's prompt | Hidden from non-buyers for the same reason. The composer has an optional public description; otherwise a summary from themes and rules is shown |
| Landing copy | No longer lists Robots at Work's weights |
| Order review | A buyer sees the fee, rules, stock count, cash and teaser, and is told the full list unlocks once the order fills. `/terms` sections 5 and 6 say this |

Known limits:
- **On-chain vault:** its token list and target weights are public on Base Sepolia, and the panel links to the
  contract. Gating can't cover a vault; a creator who wants a secret basket shouldn't publish one.
- **The chart can be inverted:** history is a deterministic walk per stock (`history.ts`), so the index series
  could be regressed against the public per-stock series to estimate weights. Real price history makes this
  noisier but not impossible (returns-based style analysis). Accepted: the brief keeps the chart public.
- **Engine-built baskets are reproducible:** anyone can type a similar prompt into `/create`. Gating protects a
  curated or hand-picked basket, not the engine's output.
- **Legacy `?snapshot=` links** embed the full basket in the URL itself and still render. Nothing creates them
  any more.
- A buyer can share what they see.

**Unlocking through a vault (wallet linking).** Someone who bought through the on-chain vault has no Stockmix
order, so the basket stayed locked for them. The on-chain panel now shows them "Link wallet to unlock" when the
connected wallet holds shares and the basket is locked:
1. `wallet-challenge` stores a "Sign in with Ethereum" (EIP-4361) message for the account, valid 10 minutes.
2. The wallet signs it (no transaction). `wallet-link` checks the signature on the server (`verifyMessage`
   offline, then ERC-1271/6492 on Base Sepolia for smart wallets), consumes the challenge so it can't be replayed,
   and links the address. One wallet belongs to one account.
3. The server reads `vaultOf(indexId)`, the vault's `creator()` and `balanceOf(wallet)` itself; shares > 0
   records a row in `vault_access`, which `readerOf` treats like a filled order. A linked wallet just calls
   `vault-access`.
4. **The vault must be the creator's.** `MandateFactory.create` takes any index ID from anyone, so a squatter
   could deploy a vault under a gated index's ID and buy shares in it. A vault only counts when its `creator()` is
   a wallet linked to the index owner's account (`indexPublishers`), or the deployer in `84532.json` for sample
   indexes. Publishing from the on-chain panel links the publishing wallet first; a creator whose vault predates
   this sees "Link this wallet".
5. **Index IDs can't be squatted (publish permits).** `MandateFactory.create` now needs an EIP-712 permit
   signed by the factory's `publisher` for (indexId, `msg.sender`, deadline). The server signs one
   (`vault-permit` action, `apps/dashboard/src/lib/publish-permit.ts`, 15-minute deadline) only for the index's owner and only
   for a wallet linked to their account. A forged, expired or other wallet's permit reverts `InvalidPermit` /
   `PermitExpired`; the permit names the sender, so one seen in the mempool is useless to anyone else.
   **Not live yet:** the factory on Base Sepolia predates this. Until `deploy.mjs` is re-run (it writes
   `publisher` into `84532.json`), the app calls the old `create` without a permit and the check in step 4 is
   what protects gated baskets. To switch over: run `PRIVATE_KEY=0x... node contracts/scripts/deploy.mjs`
   (optionally `PUBLISHER_KEY=0x...`, defaulting to the deploy key), commit the new `84532.json`, and set
   `MANDATE_PUBLISHER_KEY` on Vercel to the publisher key. Redeploying starts a fresh factory: vaults on the old
   one are no longer shown.
Code: `apps/dashboard/src/lib/vault-access.ts`, the wallet functions in `desk-db.ts`, `walletCommand` in `api/desk/route.ts`.
Chain reads and signature checks run before the database write, never inside it. Limits: only a current balance
counts (someone who already redeemed and never linked isn't recognised; there's no event scan); access, like a
sold order, stays after unlinking or redeeming.

**Unlinking** (`/account`, "Linked wallets", `apps/dashboard/src/components/linked-wallets.tsx`): deletes the `wallets` row only.
A link just records that this account controls the address; nothing on-chain changes, shares stay in the wallet,
and baskets already unlocked stay unlocked (`vault_access` is kept). Reasons to unlink: a wrong or compromised
wallet, or moving it to another Stockmix account (one account per wallet). The confirm step warns creators: a
vault published from that wallet stops unlocking their basket for buyers until it is linked again, because
`indexPublishers` only trusts linked wallets. Screenshots: `screenshots/account-wallets-*.png`.

**On-chain fee.** The vault charges the same kind of fee as the app: `feeBps` of each deposit (up to 5%,
`MAX_FEE_BPS = 500`), paid to the creator as index shares; the creator's own deposits pay none. One difference
remains: the vault's rate is immutable, so fee edits in Creator Studio don't reach an existing vault. That is
stricter than the app (a buyer can never be charged more than the vault shows), not looser.

## BaseStonk index coin (7 December 2026)

A creator can launch a coin for a published index on BaseStonk (Base mainnet, chain 8453) from Creator Studio,
and the index page shows a coin card. The vault flow on Base Sepolia is unchanged; Base is a second Privy chain.

**How it works.** The "+ Coin" pill on a Studio row opens a short form (name, ticker, opening cap, trade fee).
Review signs BaseStonk's EIP-712 session message with the creator's Privy wallet (no gas, nothing sent) and trades
it at `POST /agent/session` for a one-hour bearer. `POST /api/coin` (`prepare`) checks the bearer's wallet with
BaseStonk, maps the index to a `launch/prepare` request and returns the unsigned transaction and verdict.
"Launch on Base" sends `approvalTx` (if any) and `tx`, waits for the receipt, then `record` stores the coin in
`index_coins` after confirming with BaseStonk that the session wallet created it. The coin card reads price,
market cap, holders and creator fees through a cached server fetch (`lib/coin-stats.ts`).

**Stock pair or dividends, not both.** BaseStonk refuses a stock-paired coin that also carries a dividend basket
or holder rewards. The default is a USDC pair whose dividend basket mirrors the index: top 10 holdings by weight,
renormalised to 10000 bps. The form says so in one line and offers "Paired with a stock" as the alternative.
A coin's basket is public on Base, so launching one for a gated index reveals its top holdings; the review step
says that.

**Where the live API differed from its docs.**

- The OpenAPI security scheme describes `personal_sign`; the EIP-712 `Authorization` message is what works.
- A refused `launch/prepare` is not always a 422 with a verdict. The stock-pair-plus-basket case is a 422 with a
  plain `{error}` body, and bad basket weights or fee splits are 400s. `prepareLaunch` handles each shape.
- Prepare is limited to about 3 calls a minute and sessions to 3 an hour per IP (429 with `retryAfter`).
- Trade fee is capped at 1000 bps. Stock tokens in the basket work without an `issuer` field.

**Checked without spending anything.** Session mint, `whoami`, successful and refused `launch/prepare` calls and
the read endpoints were run against the live API with a throwaway key. Tests mock the API.

**Still needs a real mainnet launch to confirm.**

1. Base enabled as a chain for the Privy app, and the creator's wallet holding ETH on Base for gas (about 11.8M gas).
2. The Privy wallet's real EIP-712 signature being accepted (only a local key was tried).
3. Sending `tx`, the receipt, and the coin appearing at the address `prepare` predicted.
4. `record` right after launch: BaseStonk may take a moment to index the coin, so the client retries.
5. The "Creator fees earned" figure, read from `/creators/{address}/summary`, on a coin that has traded.
6. Opening market cap bounds (none are documented), and coin image or metadata, which the form does not send.
## Bankr agents (7 December 2026)

Bankr (docs.bankr.bot) is a competition partner: an AI agent with its own wallet that people talk to in chat.
Third parties reach its agents through "skills", folders of instructions contributed by pull request to
https://github.com/BankrBot/skills. Stockmix now has both halves: a public API an agent can call, and the skill
that teaches a Bankr agent to use it.

**The API** (`apps/dashboard/src/app/api/agent/`, no key, described in plain text at `/llms.txt` and `/api/agent`):

| Endpoint | What it does |
|---|---|
| `GET /api/agent/v1/indexes` | Published indexes: id, name, creator, fee, share price, link. `?q=` and `?limit=` |
| `GET /api/agent/v1/indexes/{id}` | One index with rules, basket and vault. Read as a signed-out visitor, so a gated basket shows only its teaser holdings |
| `POST /api/agent/v1/build` | A description in plain words becomes a proposed basket (`interpret.ts`, falling back to the keyword parser). Nothing is published; the response links to `/create?q=…` for a person to sign in and publish |
| `POST /api/agent/v1/buy/prepare` | The two unsigned transactions for a buy, in order: USDC `approve(vault, amount)`, then `deposit(usdcIn, minShares)`. `minShares` is the shares expected at the vault's current share price after its fee, less the stated slippage (default 1%) |

Errors are `{"error": {"code", "message"}}`. Limits are 60 reads and 10 POSTs a minute per client IP, counted in
each server instance's memory (`rate-limit.ts`), so on Vercel they slow a noisy client rather than enforce an exact
quota. `buy/prepare` only prepares a vault whose on-chain creator is a wallet linked to the index's owner (the same
rule as basket unlocking), and answers 451 for callers Vercel places in the United States.

**The buy step can't be completed by a Bankr agent yet.** Bankr's wallet API (`POST https://api.bankr.bot/wallet/submit`,
one transaction per call) sends on main networks only; Base Sepolia is not among them. `buy/prepare` takes the chain
from `contracts/deployments/84532.json` and says so in its response: `network.testnet: true` and
`execution.bankrCanExecute: false` with the reason. Listing, reading and building work for a Bankr agent today.
For buying to work, the vaults must be on Base mainnet (see "Facts about tokenized stocks on Base"), and then
`agent-chain.ts` must point at that deployment file; `BANKR_CHAIN_IDS` in `agent-api.ts` already lists 8453.
Two more things to check then: Bankr's servers may call from the United States, which the 451 rule would block,
and Bankr refuses raw transactions unless the wallet has "Enable arbitrary contract calls" on.

**The skill** is `integrations/bankr/stockmix/`: `SKILL.md`, `catalog.json`, `logo.svg` (the red tile from
`packages/brand`) and `references/api.md`. It hardcodes the production host, mandate-ecru.vercel.app; change it in
all three text files if the domain changes. Bankr publishes no schema or validator for `catalog.json`; the file
copies the shape in their contributing page and an existing skill (`agenticbets`).

**To submit it** (needs the owner's GitHub account; nothing has been sent to Bankr):

1. Merge this work and deploy, then check `https://mandate-ecru.vercel.app/llms.txt` and
   `https://mandate-ecru.vercel.app/api/agent/v1/indexes` answer.
2. Run the skill in one agent, as Bankr's guidelines ask. In Bankr: upload `integrations/bankr/stockmix/` as a
   private skill and ask "what stock indexes are on Stockmix?" and "build me a robotics index, max 25% per company".
3. Fork https://github.com/BankrBot/skills and create a branch.
4. Copy `integrations/bankr/stockmix/` to the fork's root as `stockmix/` (the folder name must equal `slug` in
   `catalog.json`).
5. Open a pull request with the title and body in `integrations/bankr/PULL_REQUEST.md`, filling in its Testing section.
6. Once it merges, the skill installs from its GitHub folder at once ("install the stockmix skill from
   https://github.com/BankrBot/skills/tree/main/stockmix"). It reaches Bankr's catalog only after a holding period
   whose length Bankr doesn't state, so it may not be listed by the deadline.

## The competition

- **Event:** Stocks Maxxing Season, run by Base. https://base.org/stocksmaxxing, rules at
  https://www.base.org/stocksmaxxing/rules.
- **Deadline:** the official page said 12 December 2026, 11:59 PM UTC. Confirm before planning around it.
- **Submission:** a public X post with a demo video tagging @buildonbase, plus the form on the page.
- **Testnet is allowed** and not judged less favourably. **Not eligible:** projects enabling trading for US
  users.
- Existing competitors: Inphinity and Bundle Index already do build-your-own indexes on Base.

The brief's demo must show preference → basket → approval → rebalance, including one unavailable stock and
one breached weight limit. Both are in the demo script below.

## Running it

Node 22.18+ (24 recommended) and pnpm 10.

```bash
pnpm install
pnpm dev
```

`pnpm dev` starts the landing on http://localhost:3000 and the dashboard on http://localhost:3001;
`pnpm dev:web` and `pnpm dev:dashboard` start one. The same suffixes work for `build` and `lint`.

```bash
pnpm test
```

```bash
pnpm typecheck && pnpm lint && pnpm build
```

Locally the database is `apps/dashboard/.mandate-data/desk.sqlite`. Set `MANDATE_DEMO_DB` to put it on a persistent
volume instead (single Node host). Environment variables, all optional:

| Variable | Effect |
|---|---|
| `BLOB_STORE_ID` or `BLOB_READ_WRITE_TOKEN` | Share the database through Vercel Blob (set by connecting a store) |
| `MANDATE_DEMO_DB` | Absolute SQLite path (persistent volume); disables Blob sync |
| `PRIVY_APP_ID`, `PRIVY_VERIFICATION_KEY` | Privy sign-in |
| `MANDATE_ALLOW_DEMO_ACCOUNTS=1` | Keep password accounts alongside Privy |
| `NEXT_PUBLIC_MANDATE_CONTACT` | Contact on Terms and Privacy |
| `MANDATE_PUBLISHER_KEY` | Testnet key: signs publish permits and updates the price oracle |
| `NEXT_PUBLIC_BASE_SEPOLIA_RPC_URL` | RPC for on-chain reads (defaults to the public one) |
| `NEXT_PUBLIC_BASE_RPC_URL` | RPC for Base mainnet reads in the coin launch (defaults to the public one) |
| `MANDATE_PUBLISHER_KEY` | Signs publish permits for the vault factory; must be the key whose address is `publisher` in `84532.json` |

Next.js is version 16 with Cache Components. Read `apps/dashboard/node_modules/next/dist/docs/` before changing routing
or data fetching. Things that already caught us out:

- A page that reads `params`/`searchParams` needs `export const instant = false` or a Suspense boundary.
- Uncached fetches during prerender fail the build. `getStocks()` uses `"use cache"` for that reason.
- `next build` type-checks app code at ES2017 whatever `tsconfig.json` says, so app code can't use
  bigint literals (`0n`); use `BigInt(0)`. Contract tests have their own `contracts/tsconfig.json`.
- A restored Turbopack build cache once shipped a stale `globals.css`;
  `turbopackFileSystemCacheForBuild: false` in each app's `next.config.ts` prevents it (checked on the PR #4 build).

## Demo script

1. Sign up (`/account?mode=register`). Demo accounts start with $10,000.
2. Create: "Robotics with Boston Dynamics, no crypto, max 25% per company, keep 5% in cash".
3. The basket: NVDA 25%, TSLA 25%, AMZN 18%, GOOGL 18%, INTC 9%, cash 5%, each with its reason.
4. **Unavailable stock:** Boston Dynamics is flagged as privately held.
5. Publish, open the index, buy $1,000 (the review shows the split per stock). Signed out, the same page shows
   the paywall: the top two holdings, then "Buy to see the full basket".
6. **Breached limit, automatic:** in the creator's market controls, move NVDA +60%. It reaches ~34.8% and is
   trimmed back to 25%; Activity says why.
7. **Breached limit, needs approval:** switch auto-trim off, move again; "Approve this trim" appears.
8. On-chain: the same index page's "On-chain vault" panel. Connect a wallet, get test
   USDC, buy, then redeem for the underlying test stock tokens. The vault enforces the same cap.

## Code map

```
apps/web/src/
  app/page.tsx              Landing (styles in app/landing.css)
  components/landing.tsx    Landing sections
  proxy.ts                  Sends a visitor who has a session to the dashboard
apps/dashboard/src/
  proxy.ts                  "/" on the dashboard: signed-in visitors go to Explore, others get the landing
  app/
    explore/, create/, creator/, portfolio/, i/[id]/, account/
    terms/, privacy/        Legal pages
    api/desk/route.ts       The main API: sign-in, publish, trade, simulate; every write goes through desk-sync
    api/coin/route.ts       Index coin: prepare a BaseStonk launch, record the coin, read its stats
    api/agent/              Public API for AI agents (see "Bankr agents"); llms.txt/ serves its description
  components/
    signup-flow.tsx, signup-privy.tsx, account-form.tsx, auth-shell.tsx   Sign-in
    index-view.tsx          Index page; onchain-panel.tsx is its vault panel
    coin-launcher.tsx, coin-card.tsx   Launch a coin from Studio; the coin card on the index page
    composer.tsx, manual-builder.tsx, creator-studio.tsx, portfolio.tsx, explore-market.tsx
    legal-page.tsx, site-footer.tsx, nav.tsx, ui.tsx, chart.tsx
  lib/
    engine.ts               Pure rules: parse a prompt, build a basket, check and apply a trim (tested)
    fees.ts                 Fee cap, parsing, notice period and fee-change rules (tested)
    gate.ts                 Who sees a basket, and the redacted copy everyone else gets (tested)
    seeds.ts                Sample indexes; server only
    desk-db.ts              SQLite schema and every server operation
    desk-sync.ts            Blob sync for SQLite on Vercel (tested with simulated write races)
    chain.ts                viem: wallet, vault reads, buy, redeem, trim, publish to the factory
    basestonk.ts            BaseStonk API: index-to-launch mapping, prepare, reads (tested); the host lives here
    base-chain.ts           Base mainnet in the browser: session signature, send and confirm a prepared launch
    agent-api.ts            Agent API shapes and the prepared buy transactions (tested through the routes)
    agent-chain.ts, agent-index.ts, agent-http.ts, agent-guide.ts, rate-limit.ts   Its chain read, lookup, responses, guide and limits
    index-model.ts          Index type, seed indexes, settle()
    privy-server.ts         Privy settings and token verification
    stocks.ts, universe.ts, market.ts, history.ts, store.ts, format.ts
packages/ui/tokens.css      Palette, Tailwind theme mapping and base rules for both apps
packages/config/            webUrl(), dashboardUrl() and the session cookie name
contracts/                  See contracts/README.md
integrations/bankr/         The Stockmix skill for Bankr agents and the pull request text
```

## What is real and what is not

| Thing | Source |
|---|---|
| Stock names, symbols, prices | Coinbase `GET /v1/tokenized-stocks` (`nav_price`, a NAV, not a bid/ask) |
| Buyable stocks | Only those with a price: 13 of the profiled stocks on 1 December 2026 |
| Chart history | A repeatable random walk (`history.ts`) |
| Demo accounts, balances, orders, creator fees | Simulated, stored server-side |
| Creator fee in the demo | Charged per purchase, 0–5%, editable with notice. The vault charges the same per-purchase fee, fixed when the vault is created |
| Vault | Real contracts on Base Sepolia, with mock stock tokens, a hand-set oracle and a mock venue |

## Facts about tokenized stocks on Base (for a mainnet vault later)

From https://docs.base.org/specifications/b20/tokenized-stocks-on-base, read 1 December 2026.

- B20 tokens extend ERC-20 and are native precompiles. Decimals are 8; the mock tokens use 18, and the
  vault's `valueOf` assumes 18-decimal stock tokens. A mainnet vault must scale per token.
- Transfers can be blocked by policy (`isAuthorized(policyID, account)`). Unknown whether a vault contract
  passes. This decides whether a mainnet vault is possible.
- Dividends and splits change a `uiMultiplier()`.
- Prices are Chainlink feeds (8 decimals) that hold their last value out of hours; never settle on a stale
  feed. No DEX or venue is documented.

## Known gaps

- Apple sign-in through Privy is untested (parked). Email code and Google are confirmed on the live site.
- The on-chain panel has been clicked through in a browser against the deployed contracts on a local chain
  with Base Sepolia's chain id (3 December 2026): connect, faucet, approve and buy, a 60% NVDA move flagged as
  over the cap, "Run the trim" (NVDA back to exactly 25.00%, proceeds to cash), and redeem in kind. Screenshots:
  `screenshots/onchain-*.png`. On Base Sepolia itself (3 December 2026): the same
  panel was clicked through in a browser against the deployed vault, with a test wallet injected into the page:
  connect, approve and buy $2, then "Redeem all for the underlying tokens" (shares back to 0, no errors).
  Screenshots: `screenshots/onchain-sepolia-*.png`. The same click-through then passed on the
  live site, mandate-ecru.vercel.app (`screenshots/onchain-live-*.png`). The wallet was a test key injected into
  the page, not MetaMask or another wallet extension; try one of those once before the demo.
- A vault with a creator fee keeps a few cents' worth of fee shares after everyone else redeems, so its share
  price becomes dust ÷ dust. The panel shows "—" then; deposits still price fairly.
- Rule parsing covers seven themes and seven exclusions.
- Seeded creators and holder counts are invented.

Gated and unlocked index pages at desktop and phone width: `screenshots/index-gated-*.png`,
`screenshots/index-unlocked-*.png`; Creator Studio fee editor: `screenshots/creator-fee-desktop.png`.
Screenshots of sign-in, sign-up, Portfolio (empty and with a holding), Terms and the landing at desktop and
phone widths are in `screenshots/`.
