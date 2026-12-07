import { encodeFunctionData, erc20Abi, formatUnits, parseUnits, type Address } from "viem";
import { base, baseSepolia } from "viem/chains";
import { z } from "zod";
import { mandateVaultAbi } from "@mandate/contracts/abi";
import { valueOf, type Basket, type Prefs, type Prices } from "./engine";
import { feePercent } from "./fees";
import { publicDescription } from "./gate";
import { pricesFrom, type Index } from "./index-model";
import { MAX_REQUEST_LENGTH } from "./interpret";
import { EXCLUSION_LABEL, THEME_LABEL, type Stock } from "./universe";

export const AGENT_API_VERSION = "v1";

const CHAINS = { [base.id]: base, [baseSepolia.id]: baseSepolia } as const;

/** Chains Bankr's wallet API lists (docs.bankr.bot/openapi/api.yaml, `ChainId`, read 7 December 2026). None is a test network. */
export const BANKR_CHAIN_IDS: readonly number[] = [8453, 1, 137, 130, 480, 42161, 56, 4663, 5042, 99901];

export type Network = { chainId: number; name: string; testnet: boolean; bankrSupported: boolean };

export function networkOf(chainId: number): Network {
  const chain = CHAINS[chainId as keyof typeof CHAINS];
  return {
    chainId, name: chain?.name ?? `Chain ${chainId}`, testnet: Boolean(chain?.testnet),
    bankrSupported: BANKR_CHAIN_IDS.includes(chainId),
  };
}

const round = (value: number, digits = 2) => Number(value.toFixed(digits));
const percent = (fraction: number) => round(fraction * 100);

type Link = (path: string) => string;

/** The fields every listing carries. `index` must already be the copy its reader may see (see `viewIndex`). */
export function indexSummary(index: Index, stocks: Stock[], link: Link) {
  const nav = index.locked?.nav ?? valueOf(index.positions, index.cash, pricesFrom(stocks, index.priceFactors ?? {})).nav;
  return {
    id: index.id,
    name: index.name,
    creator: index.creator,
    description: publicDescription(index),
    themes: index.themes.map((theme) => THEME_LABEL[theme]),
    feeBps: index.mandate.feeBps,
    feePercent: feePercent(index.mandate.feeBps),
    sharePriceUsd: round(nav),
    holdings: index.locked?.holdings ?? index.positions.length,
    holders: index.holders,
    basketVisible: !index.locked,
    url: link(`/i/${index.id}`),
    api: link(`/api/agent/${AGENT_API_VERSION}/indexes/${index.id}`),
  };
}

export function indexDetail(index: Index, stocks: Stock[], link: Link) {
  const prices: Prices = pricesFrom(stocks, index.priceFactors ?? {});
  const names = new Map(stocks.map((stock) => [stock.symbol, stock.name]));
  const holding = (symbol: string, weight: number) => ({
    symbol, name: names.get(symbol) ?? symbol, weightPercent: percent(weight),
    ...(index.reasons[symbol]?.why ? { why: index.reasons[symbol].why } : {}),
  });
  const { weights, cashWeight } = valueOf(index.positions, index.cash, prices);
  const basket = index.locked
    ? {
      visible: false,
      shown: index.locked.teaser.map((t) => holding(t.symbol, t.weight)),
      hidden: index.locked.holdings - index.locked.teaser.length,
      cashPercent: percent(index.locked.cashWeight),
      note: "The creator shares the full basket only with people who hold or have bought this index. The largest holdings are shown.",
    }
    : {
      visible: true,
      shown: index.positions.map((position, i) => holding(position.symbol, weights[i])).sort((a, b) => b.weightPercent - a.weightPercent),
      hidden: 0,
      cashPercent: percent(cashWeight),
    };
  return {
    ...indexSummary(index, stocks, link),
    createdAt: new Date(index.createdAt).toISOString(),
    rules: {
      maxWeightPercent: percent(index.mandate.maxWeight),
      cashFloorPercent: percent(index.mandate.cashFloor),
      autoTrim: index.mandate.autoTrim,
      ...(index.feeChange ? { feeChange: { feeBps: index.feeChange.bps, from: new Date(index.feeChange.at).toISOString() } } : {}),
    },
    basket,
  };
}

export const buildRequest = z.object({ description: z.string().trim().min(3).max(MAX_REQUEST_LENGTH) });

export function proposedBasket(description: string, prefs: Prefs, basket: Basket, stocks: Stock[], readBy: "model" | "keywords", link: Link) {
  const names = new Map(stocks.map((stock) => [stock.symbol, stock.name]));
  return {
    description,
    readBy,
    themes: prefs.themes.map((theme) => THEME_LABEL[theme]),
    exclusions: prefs.exclusions.map((exclusion) => EXCLUSION_LABEL[exclusion]),
    rules: { maxWeightPercent: percent(prefs.maxWeight), cashPercent: percent(basket.cash) },
    basket: {
      holdings: basket.holdings.map((h) => ({
        symbol: h.symbol, name: names.get(h.symbol) ?? h.symbol, weightPercent: percent(h.weight), why: h.why, shapedBy: h.shapedBy,
      })),
      cashPercent: percent(basket.cash),
    },
    notices: basket.flags.map(({ kind, title, detail }) => ({ kind, title, detail })),
    publish: {
      url: link(`/create?q=${encodeURIComponent(description)}`),
      note: "This is a proposal, not a published index. A person publishes it by opening the link, signing in to Stockmix and confirming the rules.",
    },
  };
}

export const DEFAULT_SLIPPAGE_BPS = 100;

export const buyRequest = z.object({
  indexId: z.string().regex(/^[\w-]{1,120}$/),
  /** Whole USDC, as a number or a decimal string with up to six places. */
  amountUsdc: z.union([z.number().positive().max(1_000_000).transform((n) => n.toFixed(6)), z.string().regex(/^\d{1,7}(\.\d{1,6})?$/)])
    .refine((amount) => Number(amount) >= 1 && Number(amount) <= 1_000_000, "amountUsdc must be between 1 and 1,000,000"),
  slippageBps: z.number().int().min(1).max(1_000).default(DEFAULT_SLIPPAGE_BPS),
});

export type PreparedTransaction = { to: Address; chainId: number; value: "0"; data: `0x${string}`; description: string };

const BPS = BigInt(10_000);

/**
 * The two calls that buy an index through its vault, in the order they must confirm: USDC `approve` for exactly
 * the amount, then `deposit`. `minShares` is the shares expected at `sharePrice` after the creator's fee, less
 * the slippage allowance; the vault reverts rather than mint fewer.
 */
export function prepareBuy(input: {
  chainId: number; usdc: Address; vault: Address; indexName: string;
  amountUsdc: string; sharePrice: bigint; feeBps: number; slippageBps: number;
}) {
  if (input.sharePrice <= BigInt(0)) throw new Error("The vault has no share price.");
  const usdcIn = parseUnits(input.amountUsdc, 6);
  const gross = parseUnits(input.amountUsdc, 18) * parseUnits("1", 18) / input.sharePrice;
  const expected = gross * (BPS - BigInt(input.feeBps)) / BPS;
  const minShares = expected * (BPS - BigInt(input.slippageBps)) / BPS;
  const amount = formatUnits(usdcIn, 6);
  const transactions: PreparedTransaction[] = [
    {
      to: input.usdc, chainId: input.chainId, value: "0",
      data: encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [input.vault, usdcIn] }),
      description: `Approve ${amount} USDC for the Stockmix vault of ${input.indexName}`,
    },
    {
      to: input.vault, chainId: input.chainId, value: "0",
      data: encodeFunctionData({ abi: mandateVaultAbi, functionName: "deposit", args: [usdcIn, minShares] }),
      description: `Buy ${amount} USDC of ${input.indexName} on Stockmix`,
    },
  ];
  return {
    quote: {
      amountUsdc: amount,
      usdcIn: usdcIn.toString(),
      sharePriceUsd: formatUnits(input.sharePrice, 18),
      feeBps: input.feeBps,
      slippageBps: input.slippageBps,
      expectedShares: formatUnits(expected, 18),
      minShares: formatUnits(minShares, 18),
      minSharesRaw: minShares.toString(),
    },
    transactions,
  };
}

/** Whether a Bankr agent can send the prepared transactions, said plainly so a test-network vault is never passed off as buyable. */
export function bankrExecution(network: Network) {
  if (network.bankrSupported) return { bankrCanExecute: true as const };
  return {
    bankrCanExecute: false as const,
    reason: `This vault is on ${network.name} (chain ${network.chainId})${network.testnet ? ", a test network with test USDC and test stock tokens" : ""}. ` +
      "Bankr's wallet API only sends transactions on the main networks it supports, so a Bankr agent cannot complete this purchase. " +
      "Do not submit these transactions through Bankr and do not change their chainId: the contracts do not exist on any other chain. " +
      "A wallet connected to this network can send them, or the person can buy on the index page.",
  };
}
