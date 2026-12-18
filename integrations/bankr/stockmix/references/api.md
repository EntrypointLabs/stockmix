# Stockmix agent API reference

Base URL: `https://mandate-ecru.vercel.app/api/agent/v1`. No key. JSON in, JSON out. The same description is served as plain text at `https://mandate-ecru.vercel.app/llms.txt`.

Limits per client per minute: 60 `GET`, 10 `POST`. A 429 carries `Retry-After` in seconds. Errors are `{"error": {"code", "message"}}`.

## GET /indexes

Query: `q` (optional, up to 60 characters; matches name, creator or theme), `limit` (optional, 1 to 100, default 50).

```json
{
  "indexes": [
    {
      "id": "robots-at-work",
      "name": "Robots at Work",
      "creator": "mandate",
      "description": "Robotics index of 5 stocks, up to 25% per company, with at least 5% in cash.",
      "themes": ["Robotics"],
      "feeBps": 0,
      "feePercent": "0%",
      "sharePriceUsd": 90.84,
      "holdings": 5,
      "holders": 0,
      "basketVisible": false,
      "url": "https://mandate-ecru.vercel.app/i/robots-at-work",
      "api": "https://mandate-ecru.vercel.app/api/agent/v1/indexes/robots-at-work"
    }
  ],
  "count": 6
}
```

`count` is the number of matches before `limit` is applied.

## GET /indexes/{id}

Returns `{"index": {...}}` with the listing fields plus:

| Field | Type | Meaning |
|---|---|---|
| `createdAt` | ISO 8601 | When it was published |
| `rules.maxWeightPercent` | number | The most any one company may be |
| `rules.cashFloorPercent` | number | The least kept in cash |
| `rules.autoTrim` | boolean | Whether a holding over the cap is trimmed without the creator's approval |
| `rules.feeChange` | object, optional | `{feeBps, from}`: a fee rise the creator has announced |
| `basket.visible` | boolean | `false` when the full basket is shared only with holders and past buyers |
| `basket.shown` | array | `{symbol, name, weightPercent, why?}`. All holdings when visible; the largest one or two otherwise |
| `basket.hidden` | number | Holdings not shown |
| `basket.cashPercent` | number | Share of the index held in cash |
| `onchain.status` | string | `published`, `none` or `unavailable` |
| `onchain.network` | object | `{chainId, name, testnet, bankrSupported}` |
| `onchain.vault` | address | Present when `published`. The vault is also the index share token (ERC-20, 18 decimals) |
| `onchain.sharePriceUsd` | decimal string | The vault's share price. It can differ from the app's `sharePriceUsd` |
| `onchain.feeBps` | number | The vault's fee, fixed when it was created |

## POST /build

Body: `{"description": string}`, 3 to 1200 characters.

Returns `{"proposal": {...}}`:

| Field | Meaning |
|---|---|
| `readBy` | `model` when a language model read the description, `keywords` when the keyword parser did |
| `themes`, `exclusions` | What the description was read as asking for and ruling out |
| `rules` | `{maxWeightPercent, cashPercent}` |
| `basket.holdings` | `{symbol, name, weightPercent, why, shapedBy}` |
| `basket.cashPercent` | Share kept in cash |
| `notices` | `{kind, title, detail}`. Kinds: `unavailable` (not a tokenized stock), `no-price` (no live price, left out), `excluded` (ruled out by the description), `cap-unmet` (too few stocks to respect the cap), `no-theme` (nothing recognised) |
| `publish.url` | Where a person signs in and publishes the proposal |

## POST /buy/prepare

Body:

| Field | Type | Meaning |
|---|---|---|
| `indexId` | string | From `/indexes` |
| `amountUsdc` | number or decimal string | 1 to 1,000,000, up to six decimals |
| `slippageBps` | integer, optional | 1 to 1000. Default 100 |

Response:

| Field | Meaning |
|---|---|
| `index` | `{id, name, url}` |
| `network` | `{chainId, name, testnet, bankrSupported}`: where the vault is |
| `execution.bankrCanExecute` | `false` when Bankr cannot send to that network; `execution.reason` then explains |
| `vault`, `usdc` | The contracts the transactions call |
| `quote.amountUsdc`, `quote.usdcIn` | The amount, and the same in USDC's six-decimal units |
| `quote.sharePriceUsd` | The vault's share price the quote used |
| `quote.feeBps` | The creator's fee taken from the shares minted |
| `quote.expectedShares` | Shares expected after the fee |
| `quote.minShares`, `quote.minSharesRaw` | `expectedShares` less `slippageBps`, as a decimal and in 18-decimal units. This is the `minShares` argument of `deposit` |
| `transactions` | Two items, in order: `approve(vault, usdcIn)` on USDC, then `deposit(usdcIn, minShares)` on the vault. Each is `{to, chainId, value, data, description}` with `value` `"0"` |
| `quotedAt` | ISO 8601. Prepare again after a few minutes |

Errors: 400 `invalid_request`, 404 `not_found`, 409 `no_vault`, 429 `rate_limited`, 451 `region_restricted`, 503 `chain_unavailable`.

## Vault functions

For checking what the calldata does:

```solidity
function deposit(uint256 usdcIn, uint256 minShares) external returns (uint256 shares);
function redeem(uint256 shares) external returns (uint256[] memory amounts, uint256 usdcOut);
function sharePrice() external view returns (uint256); // 18-decimal USD
function feeBps() external view returns (uint256);
```

`redeem` burns shares and sends the caller the same fraction of every holding and of the cash. It works at any time for any holder.
