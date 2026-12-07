# Stockmix

**Stock indexes anyone can build, publish and buy, with rules the contract enforces.**

Live: https://mandate-ecru.vercel.app · Network: Base Sepolia · Entry for Base's Stocks Maxxing Season,
Programmable Stock Markets track ("Build-your-own stock indexes").

![The landing page](screenshots/landing-desktop.png)

## What it does

1. **Build.** Describe an index in plain words ("Robotics, no crypto, max 25% per company, keep 5% in cash") or
   pick stocks and weights by hand. Stockmix builds the basket from the tokenized stocks listed on Base, explains
   each holding, and flags anything it couldn't include. No account is needed to try the builder.
2. **Publish.** The creator names the index, sets a weight cap, a cash floor, whether it may trim on its own, and
   a creator fee. Publishing locks those rules.
3. **Buy.** Anyone buys the whole basket in one order from the index's page, and can sell or redeem at any time.
4. **Rebalance inside the rules.** When a holding grows past its cap, the index trims it back. If the creator
   didn't allow automatic trims, the trim waits for their approval.

## What is different

Other build-your-own index products let the manager change the basket. A Stockmix index can't be changed after it
is published, and the contract, not the creator, enforces that.

| Promise | How the vault keeps it |
|---|---|
| The creator never has custody | No function sends assets to the creator. Fees are minted as index shares |
| Any holder can redeem at any time | `redeem` pays out a share of every holding plus cash, in kind. It uses no oracle or swap, and nothing can pause it |
| The basket can't change | Holdings and target weights are set in the constructor and have no setter |
| The only trade is trimming an over-cap holding | `rebalance` sells only the part of a holding above its cap, and only when the published rules allow it |

Details and tests: [`contracts/README.md`](contracts/README.md).

## What is real today

| Part | State |
|---|---|
| Index vault and factory | Deployed on Base Sepolia. Buy, redeem and trim work from the index page |
| Stock tokens, USDC, price oracle, swap venue | Test contracts we deploy. Oracle prices are copied from Coinbase's live prices |
| Stock list and prices in the app | Live from Coinbase's public tokenized-stocks API |
| Accounts | Privy: email code and Google. Signing in also gives the user a Privy wallet, which the index page uses to buy on-chain with no extension; the server tops it up with testnet gas |
| Demo orders, balances and creator fees | Simulated, stored on the server. Demo accounts start with $10,000 |
| Chart history | A backtest: each index's current holdings over the underlying stocks' real daily closes (Yahoo Finance chart data, about 90 trading days). Tokens of companies that aren't publicly traded are held flat. Falls back to a simulated path if the source is unreachable |

Contract addresses are in [`contracts/deployments/84532.json`](contracts/deployments/84532.json). The sample
index "Robots at Work" has a vault; a creator can publish their own index as a vault from its page.

## Run it

Node 22.18 or newer (24 recommended) and pnpm 10. The repository is a pnpm workspace:

| Path | What it is | Dev port |
|---|---|---|
| `apps/web` | The public landing page | 3000 |
| `apps/dashboard` | The product: sign-in, markets, index pages, portfolio, transfer, profile, Creator studio, Terms, Privacy and every API route | 3001 |
| `packages/ui` | Design tokens and base CSS used by both apps | |
| `packages/config` | The URLs that link the two apps, and the session cookie name | |
| `contracts` | Solidity sources, ABIs, deployments and their tests | |

```bash
pnpm install
```

```bash
pnpm dev
```

```bash
pnpm test
```

`pnpm dev` runs both apps. To work on one, use `pnpm dev:web` or `pnpm dev:dashboard`; `build` and `lint` take
the same suffixes, and `pnpm typecheck` and `pnpm test` cover the whole workspace.

Locally, data lives in `apps/dashboard/.mandate-data/desk.sqlite`. Environment variables are all optional and,
apart from the two that link the apps, belong to the dashboard:

| Variable | App | Effect |
|---|---|---|
| `NEXT_PUBLIC_DASHBOARD_URL` | web | Where the landing's links and the signed-in redirect point. Defaults to `http://localhost:3001` in dev and to the same domain in production |
| `NEXT_PUBLIC_WEB_URL` | dashboard | Where the logo on sign-in and the signed-out home link point. Defaults to `http://localhost:3000` in dev and to the same domain in production |
| `WEB_ORIGIN` | dashboard | The web app's own address. When set, the dashboard serves the landing at `/` on its own domain |
| `PRIVY_APP_ID`, `PRIVY_VERIFICATION_KEY` | dashboard | Privy sign-in instead of demo password accounts |
| `BLOB_STORE_ID` or `BLOB_READ_WRITE_TOKEN` | dashboard | On Vercel, share the database across instances through Vercel Blob |
| `MANDATE_DEMO_DB` | dashboard | Absolute SQLite path on a persistent volume (single Node host) |
| `AI_GATEWAY_API_KEY` | dashboard | Optional: a Vercel AI Gateway key. On Vercel the deployment's own token is used |
| `MANDATE_PUBLISHER_KEY` | dashboard | Testnet key that signs publish permits and updates the price oracle |
| `NEXT_PUBLIC_BASE_SEPOLIA_RPC_URL` | dashboard | RPC for on-chain reads (defaults to the public one) |
| `NEXT_PUBLIC_MANDATE_CONTACT` | dashboard | Contact shown on Terms and Privacy |

## Deploy

Each app is its own Vercel project with its Root Directory set to `apps/web` or `apps/dashboard`. The daily
`/api/oracle` cron is in `apps/dashboard/vercel.json`. There are two ways to put them on the web:

- **One domain (keeps today's URLs).** The dashboard project owns the domain. Set `WEB_ORIGIN` on it to the web
  project's address and leave the two `NEXT_PUBLIC_*_URL` variables unset. `/` then shows the landing, and
  sign-in, the session cookie, shared index links and Privy's allowed origin are untouched.
- **Two domains.** Give each project its own domain and set `NEXT_PUBLIC_DASHBOARD_URL` on web and
  `NEXT_PUBLIC_WEB_URL` on the dashboard. The session cookie belongs to the dashboard's host, so the landing
  can't tell who is signed in and no longer forwards them to the app.

## How it is built

- **Web apps:** two Next.js 16 apps (App Router, Cache Components), React 19, Tailwind 4. One API route, `/api/desk`,
  handles sign-in, publishing and demo trades; `/api/oracle` keeps testnet prices current.
- **Rules engine:** `apps/dashboard/src/lib/engine.ts`, pure functions for parsing a prompt, building a basket, and checking and
  applying a trim. The vault ports the same rules to Solidity.
- **Reading a description:** `/api/interpret` asks a language model (Claude Haiku through Vercel AI Gateway) which
  listed stocks fit and why. Percentages the person typed always win, and without a model the keyword parser in
  the rules engine does the job.
- **Contracts:** `contracts/src`, Solidity 0.8.28 with OpenZeppelin, compiled with the `solc` package and tested
  on an in-process EVM (no node needed).
- **Storage:** SQLite, synced to one private Vercel Blob in production.

A code map, the demo script and known gaps are in [`HANDOFF.md`](HANDOFF.md).

## Roadmap

1. Retire the demo ledger once the wallet-at-sign-in path has been used in the wild.
2. A licensed price-history source in place of the public chart data.
3. Mainnet: real tokenized stocks, a production price feed and a trading venue, after an audit.

Stockmix is a testnet demo and nothing here is investment advice. Buying and publishing are blocked for visitors
in the United States (by the country Vercel reports for the request), which the competition rules also require.
