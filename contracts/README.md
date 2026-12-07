# Stockmix contracts

One vault per published index, deployed by a factory, on Base Sepolia.

```bash
pnpm contracts:build          # compile with the solc npm package -> contracts/out, contracts/abi
pnpm test                     # includes contracts/test (in-process EVM, no node or RPC needed)
PRIVATE_KEY=0x... [PUBLISHER_KEY=0x...] node contracts/scripts/deploy.mjs   # Base Sepolia; writes deployments/84532.json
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
- Use Chainlink feeds with a staleness check instead of `MockOracle`.
- Get an audit. These contracts are for a testnet demo.
