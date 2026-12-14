# Stockmix contracts

One vault per published index, deployed by a factory, on Base Sepolia.

```bash
pnpm contracts:build          # compile with the solc npm package -> contracts/out, contracts/abi
pnpm test                     # includes contracts/test (in-process EVM, no node or RPC needed)
PRIVATE_KEY=0x... [PUBLISHER_KEY=0x...] node contracts/scripts/deploy.mjs   # Base Sepolia; writes deployments/84532.json
PRIVATE_KEY=0x... node contracts/scripts/deploy-cards.mjs  # add only the gift card contract to that deployment
PRIVATE_KEY=0x... node contracts/scripts/deploy-pools.mjs  # add only the Uniswap hook, and open a pool for each listed vault
PRIVATE_KEY=0x... node contracts/scripts/sync-prices.mjs   # copy Coinbase prices onto the mock oracle
```

`BASE_SEPOLIA_RPC_URL` overrides the public RPC. The deploy key needs a little Base Sepolia ETH and becomes
the owner of the mock oracle.

## What the vault promises, and how

| Promise | Mechanism |
|---|---|
| The creator never has custody | No function sends assets to the creator. The fee is minted as index shares |
| Any holder can redeem at any time | `redeem` pays a pro-rata slice of every token and the USDC, in kind. No oracle, swap or pause involved |
| The basket can't change | Tokens and target weights are set in the constructor; nothing writes them again. A test asserts the only state-changing functions are `deposit`, `redeem`, `rebalance`, `accrueFee` and ERC-20 `transfer`/`approve`/`transferFrom` |
| An index ID belongs to its Stockmix creator | `create` needs an EIP-712 permit from the factory's `publisher` (Stockmix's server) for the ID, `msg.sender` and a deadline. The web server signs it only for the index's owner, from a wallet linked to their account (`MANDATE_PUBLISHER_KEY`) |
| The only trade is trimming an over-cap holding | `rebalance` sells only `value - cap` of holdings above `maxWeight + tolerance`, rounding down so nothing ends below the cap. Proceeds stay as USDC |

## What a gift card promises, and how

`MandateCards` buys index shares when a card is made and holds them until it is claimed or taken back.

| Promise | Mechanism |
|---|---|
| The card holds the index | `create` deposits USDC into a vault the factory published and keeps that card's shares apart from every other card's |
| A claim can't be redirected | The link carries a private key made for that card. A claim is its EIP-712 signature over the recipient, so one copied from the mempool pays the same person |
| A card for one wallet is useless to anyone else | `onlyFor`: shares can go to that address only. It can claim without the link |
| A card for one email is useless to anyone else | `guard`: the claim also needs Stockmix's signature, given only to the account Privy has confirmed owns that email |
| Stockmix can't take a card | It never receives the link key, and there is no owner, pause or admin function. It only pays gas for claims |
| The sender can always get an unclaimed card back | `takeBack` returns the shares to the sender and needs nobody's help |

After a claim the recipient holds ordinary vault shares, which `redeem` turns into the stock tokens inside, and an
ERC-721 whose on-chain metadata carries the sender's details and artwork drawn from the basket's weights. The NFT is a
keepsake: the shares don't follow it if it is transferred. Details are public; the app keeps names and messages off-chain.

## How an index trades on Uniswap with no liquidity

`MandatePools` is a Uniswap v4 hook, one for every index. A pool holds nothing: the index's vault fills each swap. A
buy deposits the USDC and hands over the new shares. A sell redeems the shares, sells the stocks inside through the
vault's venue and pays the USDC. The vaults needed no change for this.

| Promise | Mechanism |
|---|---|
| Nobody has to fund a pool | Adding liquidity reverts. Every swap is filled from the vault at the index's value |
| The hook keeps nothing | Each swap pays out all it takes. There is no owner, setter or pause |
| Only real indexes get a pool | `open(indexId)` looks the vault up in the factory. Creating a pool any other way reverts. Anyone may call `open` |
| The creator still earns | Buys go through `deposit`, so the creator's fee applies. Selling has no fee |
| A bad price can't drain a sale | Each stock sells for at least 99% of its oracle price, and the router enforces the seller's own minimum |
| Uniswap can't trap a holder | `redeem` on the vault never touches the pool |

Limits to know about:

- **Pay in first.** The hook needs the seller's shares to fill the sale, and the PoolManager holds none, so a router
  must settle the input before it swaps (`SETTLE`, `SWAP_EXACT_IN_SINGLE`, `TAKE_ALL`). Uniswap's Universal Router can;
  a router that swaps first fails with nothing lost. `V4Quoter` swaps first too, so quote with `getIndicativeQuote`.
- **Exact input only.** A trade sets how much goes in, not how much comes out.
- **Uniswap's own app** doesn't cover Base Sepolia, and on mainnet only routes through hooks like this once Uniswap has
  approved them.
- The pool's stored price is the share price on the day it opened. Read `getIndicativeQuote` or the vault instead.

The tests run the hook against Uniswap's published `PoolManager` and v4 router builds.

## Mapping to `apps/dashboard/src/lib/engine.ts`

| engine.ts | Vault |
|---|---|
| `Mandate.maxWeight`, `tolerance` | `maxWeightBps`, `toleranceBps` (breach above cap + tolerance, trim to cap) |
| `checkMandate(...).allowed` | `proposal().allowed`: `autoTrim` and turnover ≤ `maxAutoTradeBps` |
| `blockedBy` (needs approval) | `rebalance` reverts `NeedsCreatorApproval` unless the creator calls it |
| `capFill` (reinvest trim proceeds) | **Not ported.** Proceeds stay in cash; new deposits buy at target weights. Simpler and can't push another holding over the cap |
| `cashFloor` | `cashFloorBps`: the cash target (100% − targets) must cover it; trims only add cash |
| `feeBps` | Entry fee: `feeBps` of the shares minted on each deposit go to the creator, max 500 bps (5%), same as the app. The creator's own deposits pay none. Fixed at deployment |
| `LAUNCH_PRICE = 100` | First deposit mints at $100 a share |

Deposits buy each holding at its target weight through the venue and mint shares on the value actually
added, so swap costs fall on the depositor. `minShares` guards against price moves and donation games.
Every venue call has a 1% worst-price check against the oracle.

## Testnet stand-ins (`src/mocks/Mocks.sol`)

- `MockUSDC`: 6 decimals, public `faucet` up to 10,000 per call.
- `MockToken`: one 18-decimal token per stock (13 priced stocks, `deploy/universe.json`).
- `MockOracle`: owner-set USD prices, 18 decimals.
- `MockSwap`: swaps USDC ↔ stock at the oracle price, minting the output.

## Before mainnet

- B20 stock tokens have 8 decimals; scale per token in `valueOf` and the swap maths.
- Confirm a contract can hold B20 tokens under their transfer policy, and find a real venue.
- `MandatePools` sells every holding in one transaction, so a large sale needs that much depth in each stock.
- Use Chainlink feeds with a staleness check instead of `MockOracle`.
- Get an audit. These contracts are for a testnet demo.
