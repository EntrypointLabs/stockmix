"use client";

import {
  createPublicClient, createWalletClient, custom, encodeFunctionData, erc20Abi, formatUnits, http, keccak256, parseUnits, toHex, zeroAddress,
  type Address, type EIP1193Provider, type Hex, type WalletClient,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { mandateCardsAbi, mandateFactoryAbi, mandatePoolsAbi, mandateVaultAbi, mockUSDCAbi } from "@mandate/contracts/abi";
import { CARD_DESIGNS, type CardDesign, type CardDetail } from "./cards";
import type { Index } from "./index-model";
import { chain, deployment as config, rpcUrl } from "./network";
import { ServerError } from "./server-error";
import { PERMIT2, UNIVERSAL_ROUTER, permit2Abi, permitTypedData, sellCall } from "./uniswap";

/*
 * Wallet connection and balances on the app's network, and Stockmix's own contracts there. Contract addresses come
 * from contracts/deployments, which contracts/scripts/deploy.mjs writes. Where that file has no factory, as on Base
 * mainnet, everything that needs one reports "not deployed".
 */

/** Factories deployed since the permit change record their `publisher`; older ones take `create` without a permit. */
export const factoryNeedsPermit = Boolean(config.publisher);

/** `create` as the pre-permit factory still on Base Sepolia declares it, until deploy.mjs is run again. */
const legacyCreateAbi = [{
  type: "function", name: "create", stateMutability: "nonpayable",
  inputs: mandateFactoryAbi.find((item) => item.type === "function" && item.name === "create")!.inputs.slice(0, 6),
  outputs: [{ name: "vault", type: "address", internalType: "contract MandateVault" }],
}] as const;

export type PublishPermit = { deadline: string; signature: `0x${string}` };

export { chain };
export const onchainReady = Boolean(config.factory && config.usdc);
/** True when wallets can hold and send USDC here, with or without our contracts. */
export const usdcReady = Boolean(config.usdc);
export const explorer = (address: string) => `${chain.blockExplorers.default.url}/address/${address}`;

const publicClient = createPublicClient({
  chain, transport: http(rpcUrl),
});

declare global {
  interface Window { ethereum?: EIP1193Provider }
}

export class ChainError extends Error {}

export function hasWallet() {
  return typeof window !== "undefined" && Boolean(window.ethereum);
}

/**
 * Connects a wallet on the app's network. With `embedded` (the wallet Privy keeps for a signed-in user) nothing is
 * asked of the user; otherwise the browser wallet is asked for an account and switched to the right network.
 */
export async function connectWallet(embedded?: { provider: EIP1193Provider; address: Address }): Promise<{ wallet: WalletClient; address: Address }> {
  if (embedded) {
    return { wallet: createWalletClient({ account: embedded.address, chain, transport: custom(embedded.provider) }), address: embedded.address };
  }
  if (!window.ethereum) throw new ChainError("Sign in to buy, or install a browser wallet such as Coinbase Wallet or MetaMask.");
  const wallet = createWalletClient({ chain, transport: custom(window.ethereum) });
  const [address] = await wallet.requestAddresses();
  if (!address) throw new ChainError("No wallet account was shared.");
  try {
    await wallet.switchChain({ id: chain.id });
  } catch {
    await wallet.addChain({ chain });
    await wallet.switchChain({ id: chain.id });
  }
  return { wallet: createWalletClient({ account: address, chain, transport: custom(window.ethereum) }), address };
}

/** Below this much ETH a wallet can't reliably pay for a transaction. */
export const MIN_GAS = 0.00002;

/** USDC on the app's network. On Base Sepolia it is our own test USDC, which has a faucet. */
export const usdcAddress = config.usdc;
/** CAIP-2 id of the network funds arrive on. */
export const CHAIN_ID = `eip155:${chain.id}` as const;

/** The wallet's USDC balance. */
export async function usdcBalance(address: Address) {
  if (!config.usdc) return 0;
  const raw = await publicClient.readContract({ address: config.usdc, abi: mockUSDCAbi, functionName: "balanceOf", args: [address] });
  return Number(formatUnits(raw as bigint, 6));
}

/** The wallet's ETH, which pays for transactions. */
export async function gasBalance(address: Address) {
  return Number(formatUnits(await publicClient.getBalance({ address }), 18));
}

/** Lets `spender` take `amount` of `token` from the wallet, unless it already may. Only ever the exact amount. */
export async function allow(address: Address, token: Address, spender: Address, amount: bigint, total: bigint, send: (tx: { to: Address; data: Hex }) => Promise<Hex>) {
  const allowed = () => publicClient.readContract({ address: token, abi: erc20Abi, functionName: "allowance", args: [address, spender] });
  if (await allowed() >= amount) return;
  const hash = await send({ to: token, data: encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [spender, total] }) });
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  if (receipt.status !== "success") throw new ChainError("Your wallet couldn’t approve the trade. Try again.");
  // Another node may answer the next call a block behind, and the swap would fail without the approval.
  for (let tries = 0; tries < 10 && await allowed() < amount; tries++) await new Promise((resolve) => setTimeout(resolve, 500));
}

/** Vault shares held by any of `wallets` across the given indexes, valued at each vault's share price. */
export async function readHoldings(indexIds: string[], wallets: Address[]) {
  if (!onchainReady || !wallets.length) return [];
  const holdings = await Promise.all(indexIds.map(async (indexId) => {
    const vault = await vaultFor(indexId);
    if (!vault) return null;
    const contract = { address: vault, abi: mandateVaultAbi } as const;
    const [price, ...balances] = await Promise.all([
      publicClient.readContract({ ...contract, functionName: "sharePrice" }),
      ...wallets.map((wallet) => publicClient.readContract({ ...contract, functionName: "balanceOf", args: [wallet] })),
    ]);
    const shares = balances.reduce((total, balance) => total + usd18(balance), 0);
    return shares > 0 ? { indexId, vault, shares, value: shares * usd18(price) } : null;
  }));
  return holdings.filter((holding) => holding !== null);
}

export async function vaultFor(indexId: string): Promise<Address | null> {
  if (!onchainReady) return null;
  const vault = await publicClient.readContract({
    address: config.factory!, abi: mandateFactoryAbi, functionName: "vaultOf", args: [keccak256(toHex(indexId))],
  });
  return /^0x0{40}$/i.test(vault) ? null : vault;
}

export type VaultState = {
  address: Address;
  creator: Address;
  sharePrice: number;
  /** The creator's fee on each purchase, as a fraction (0.005 is 0.5%). The creator's own purchases pay none. */
  fee: number;
  nav: number;
  supply: number;
  shares: number;
  usdc: number;
  allowance: bigint;
  /** Whether the index has a Uniswap pool, so its shares can be sold for USDC. */
  pool: boolean;
  trim: { needed: boolean; allowed: boolean; turnover: number };
};

const usd18 = (value: bigint) => Number(formatUnits(value, 18));

export async function readVault(address: Address, account?: Address): Promise<VaultState> {
  const vault = { address, abi: mandateVaultAbi } as const;
  const usdc = { address: config.usdc!, abi: mockUSDCAbi } as const;
  const [creator, sharePrice, feeBps, [nav], supply, [, turnover, needed, allowed], pool] = await Promise.all([
    publicClient.readContract({ ...vault, functionName: "creator" }),
    publicClient.readContract({ ...vault, functionName: "sharePrice" }),
    publicClient.readContract({ ...vault, functionName: "feeBps" }),
    publicClient.readContract({ ...vault, functionName: "nav" }),
    publicClient.readContract({ ...vault, functionName: "totalSupply" }),
    publicClient.readContract({ ...vault, functionName: "proposal" }),
    config.pools ? publicClient.readContract({ address: config.pools, abi: mandatePoolsAbi, functionName: "isOpen", args: [address] }) : false,
  ]);
  const [shares, cash, allowance] = account ? await Promise.all([
    publicClient.readContract({ ...vault, functionName: "balanceOf", args: [account] }),
    publicClient.readContract({ ...usdc, functionName: "balanceOf", args: [account] }),
    publicClient.readContract({ ...usdc, functionName: "allowance", args: [account, address] }),
  ]) : [BigInt(0), BigInt(0), BigInt(0)];
  return {
    address, creator, sharePrice: usd18(sharePrice), fee: Number(feeBps) / 10_000, nav: usd18(nav), supply: usd18(supply), shares: usd18(shares),
    usdc: Number(formatUnits(cash, 6)), allowance, pool, trim: { needed, allowed, turnover: Number(turnover) / 10_000 },
  };
}

async function confirm(hash: `0x${string}`) {
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  if (receipt.status !== "success") throw new ChainError("The transaction reverted.");
}

/** Mints test USDC to the connected wallet (testnet faucet). */
export async function faucet(wallet: WalletClient, amount = 1_000) {
  await confirm(await wallet.writeContract({
    account: wallet.account!, chain, address: config.usdc!, abi: mockUSDCAbi, functionName: "faucet", args: [parseUnits(String(amount), 6)],
  }));
}

/**
 * Broadcasts a transfer of `cents` of USDC from the connected wallet to `to` and returns its hash without waiting
 * for it to be mined, so the caller can keep the hash before anything else can fail. Follow with `confirmPayment`.
 */
export function sendUsdc(wallet: WalletClient, to: Address, cents: number) {
  return wallet.writeContract({
    account: wallet.account!, chain, address: config.usdc!, abi: mockUSDCAbi, functionName: "transfer", args: [to, parseUnits((cents / 100).toFixed(2), 6)],
  });
}

export class RevertedError extends ChainError {}

/** Waits for a broadcast payment to be mined; throws `RevertedError` if it failed on-chain and moved no money. */
export async function confirmPayment(hash: `0x${string}`) {
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  if (receipt.status !== "success") throw new RevertedError("The payment didn’t go through. Try again.");
}

/** Buys `amount` USDC of the index: approves if needed, then deposits with a guard of 1% below the shares expected after the fee. */
export async function buy(wallet: WalletClient, state: VaultState, amount: number) {
  const value = parseUnits(amount.toFixed(6), 6);
  if (state.allowance < value) {
    await confirm(await wallet.writeContract({
      account: wallet.account!, chain, address: config.usdc!, abi: mockUSDCAbi, functionName: "approve", args: [state.address, value],
    }));
  }
  const expected = amount / state.sharePrice * (1 - state.fee);
  const minShares = parseUnits((expected * 0.99).toFixed(18), 18);
  await confirm(await wallet.writeContract({
    account: wallet.account!, chain, address: state.address, abi: mandateVaultAbi, functionName: "deposit", args: [value, minShares],
  }));
}

/** The wallet's shares to trade for an entered amount: the exact balance when it covers all of them. */
async function sharesToTrade(wallet: WalletClient, state: VaultState, shares: number) {
  return shares >= state.shares
    ? publicClient.readContract({ address: state.address, abi: mandateVaultAbi, functionName: "balanceOf", args: [wallet.account!.address] })
    : parseUnits(shares.toFixed(18), 18);
}

/** Redeems shares in kind: the wallet receives its slice of every stock token and of the cash. */
export async function redeem(wallet: WalletClient, state: VaultState, shares: number) {
  const amount = await sharesToTrade(wallet, state, shares);
  await confirm(await wallet.writeContract({
    account: wallet.account!, chain, address: state.address, abi: mandateVaultAbi, functionName: "redeem", args: [amount],
  }));
}

/** Stockmix's Uniswap hook, once deploy-pools.mjs has recorded it. */
export const uniswapHook = config.pools ?? null;
export const uniswapReady = onchainReady && Boolean(uniswapHook);

/** Opens the index's Uniswap pool. It needs no liquidity: the vault fills every trade. */
export async function openPool(wallet: WalletClient, indexId: string) {
  await confirm(await wallet.writeContract({
    account: wallet.account!, chain, address: config.pools!, abi: mandatePoolsAbi, functionName: "open", args: [indexId],
  }));
}

/**
 * Sells shares for USDC in the index's Uniswap pool, through Uniswap's own router. The wallet approves exactly the
 * amount sold, and the sale is refused if it would return less than 99% of the quote.
 */
export async function sell(wallet: WalletClient, state: VaultState, shares: number) {
  const account = wallet.account!;
  const amount = await sharesToTrade(wallet, state, shares);
  const pools = { address: config.pools!, abi: mandatePoolsAbi } as const;
  const token = { address: state.address, abi: mandateVaultAbi } as const;
  const key = await publicClient.readContract({ ...pools, functionName: "keyOf", args: [state.address] });
  const zeroForOne = key.currency0.toLowerCase() === state.address.toLowerCase();
  const [quote, allowance, [, , nonce]] = await Promise.all([
    publicClient.readContract({ ...pools, functionName: "getIndicativeQuote", args: [key, zeroForOne, -amount, "0x"] }),
    publicClient.readContract({ ...token, functionName: "allowance", args: [account.address, PERMIT2] }),
    publicClient.readContract({ address: PERMIT2, abi: permit2Abi, functionName: "allowance", args: [account.address, state.address, UNIVERSAL_ROUTER] }),
  ]);
  if (allowance < amount) await confirm(await wallet.writeContract({ ...token, account, chain, functionName: "approve", args: [PERMIT2, amount] }));

  const deadline = Math.floor(Date.now() / 1000) + 20 * 60;
  const permit = { token: state.address, amount, expiration: deadline, nonce };
  const signature = await wallet.signTypedData({ account, ...permitTypedData(chain.id, permit) });
  await confirm(await wallet.writeContract({
    account, chain,
    ...sellCall({ key, zeroForOne, amount, minOut: quote * BigInt(99) / BigInt(100), usdc: config.usdc!, permit, signature }),
  }));
}

export async function rebalance(wallet: WalletClient, state: VaultState) {
  await confirm(await wallet.writeContract({
    account: wallet.account!, chain, address: state.address, abi: mandateVaultAbi, functionName: "rebalance",
  }));
}

/** Stocks in this index that have no test token, so it can't be published on-chain. */
export function missingTokens(index: Index) {
  return index.positions.map((p) => p.symbol).filter((symbol) => !config.stocks[symbol]);
}

/** `MandateVault.MAX_FEE_BPS`: the vault takes the fee from each deposit, at most 5%, the same cap as the app. */
export const VAULT_MAX_FEE_BPS = 500;

/**
 * The index's locked rules in the vault's units: weights and limits in basis points.
 *
 * The fee is the same kind of fee on-chain as in the app: `feeBps` of each purchase, paid to the creator (in
 * index shares). The one difference is that the vault's rate is fixed when the vault is created, so later edits
 * in Creator Studio don't reach an existing vault.
 */
export function vaultRules(index: Index, stocks: Record<string, Address> = config.stocks) {
  const bps = (x: number) => Math.round(x * 10_000);
  const m = index.mandate;
  const maxWeightBps = bps(m.maxWeight);
  return {
    tokens: index.positions.map((p) => stocks[p.symbol]),
    // Round targets down so they never exceed the cap or sum past 100%.
    targetBps: index.positions.map((p) => Math.min(maxWeightBps, Math.floor(p.target * 10_000 + 1e-6))),
    rules: {
      maxWeightBps, toleranceBps: bps(m.tolerance), cashFloorBps: bps(m.cashFloor),
      maxAutoTradeBps: m.autoTrim ? Math.max(1, bps(m.maxAutoTrade)) : bps(m.maxAutoTrade),
      feeBps: Math.min(VAULT_MAX_FEE_BPS, Math.max(0, Math.round(m.feeBps))), autoTrim: m.autoTrim,
    },
  };
}

/**
 * Deploys a vault for this index through the factory. The connected wallet becomes its creator. `permit` is the
 * server's signature allowing this wallet to publish this index ID (required by permit-checking factories).
 */
export async function publishOnchain(wallet: WalletClient, index: Index, permit: PublishPermit | null) {
  const missing = missingTokens(index);
  if (missing.length) throw new ChainError(`No test token yet for ${missing.join(", ")}.`);
  const { tokens, targetBps, rules } = vaultRules(index);
  const symbol = index.name.replace(/[^A-Za-z]/g, "").slice(0, 6).toUpperCase() || "MDX";
  const args = [index.id, `Stockmix: ${index.name}`, symbol, tokens, targetBps, rules] as const;
  if (!factoryNeedsPermit) {
    await confirm(await wallet.writeContract({
      account: wallet.account!, chain, address: config.factory!, abi: legacyCreateAbi, functionName: "create", args,
    }));
    return;
  }
  if (!permit) throw new ChainError("Stockmix couldn’t authorise this publication. Try again.");
  await confirm(await wallet.writeContract({
    account: wallet.account!, chain, address: config.factory!, abi: mandateFactoryAbi, functionName: "create",
    args: [...args, { deadline: BigInt(permit.deadline), signature: permit.signature }],
  }));
}

/** True once deploy-cards.mjs has recorded the MandateCards contract, so cards can be paid from a wallet. */
export const chainCardsReady = onchainReady && Boolean(config.cards);

export type ChainCardInput = {
  indexId: string; vault: VaultState; cents: number; link: Address; design: CardDesign; details: CardDetail[];
  only: { email: string } | { wallet: Address } | null;
};

/** Buys index shares with the wallet's USDC and leaves them in a card that only `link`'s key can open. */
export async function createChainCard(wallet: WalletClient, input: ChainCardInput) {
  const cards = config.cards!;
  const usdc = { address: config.usdc!, abi: mockUSDCAbi } as const;
  const account = wallet.account!;
  const value = BigInt(input.cents) * BigInt(10_000);
  const allowance = await publicClient.readContract({ ...usdc, functionName: "allowance", args: [account.address, cards] });
  if (allowance < value) await confirm(await wallet.writeContract({ ...usdc, account, chain, functionName: "approve", args: [cards, value] }));
  const only = input.only;
  const expected = input.cents / 100 / input.vault.sharePrice * (1 - input.vault.fee);
  await confirm(await wallet.writeContract({
    account, chain, address: cards, abi: mandateCardsAbi, functionName: "create",
    args: [{
      indexId: input.indexId, usdcIn: value, minShares: parseUnits((expected * 0.99).toFixed(18), 18), link: input.link,
      onlyFor: only && "wallet" in only ? only.wallet : zeroAddress,
      guard: only && "email" in only ? config.publisher! : zeroAddress,
      design: CARD_DESIGNS.indexOf(input.design), details: input.details.map((detail) => ({ name: detail.trait_type, value: detail.value })),
    }],
  }));
}

export async function takeBackChainCard(wallet: WalletClient, link: Address) {
  await confirm(await wallet.writeContract({
    account: wallet.account!, chain, address: config.cards!, abi: mandateCardsAbi, functionName: "takeBack", args: [link],
  }));
}

/** Signs the card over to `recipient` with the key from its link. Only that wallet can use the signature. */
export async function signCardClaim(key: Hex, recipient: Address) {
  const link = privateKeyToAccount(key);
  return link.signTypedData({
    domain: { name: "MandateCards", version: "1", chainId: chain.id, verifyingContract: config.cards! },
    types: { Claim: [{ name: "link", type: "address" }, { name: "recipient", type: "address" }] },
    primaryType: "Claim", message: { link: link.address, recipient },
  });
}

export function describeError(error: unknown) {
  if (error instanceof ChainError || error instanceof ServerError) return error.message;
  const message = error instanceof Error ? error.message : String(error);
  if (/user rejected|denied/i.test(message)) return "You cancelled the request in your wallet.";
  if (/NeedsCreatorApproval/.test(message)) return "This trim needs the creator’s approval.";
  if (/InvalidPermit|PermitExpired/.test(message)) return "Stockmix’s permission to publish expired or didn’t match. Try again.";
  if (/AlreadyPublished/.test(message)) return "A vault already exists for this index.";
  if (/NothingToTrim/.test(message)) return "Every holding is within its cap. Nothing to trim.";
  if (/NotSender/.test(message)) return "Take this card back from the wallet that paid for it.";
  if (/NotReady/.test(message)) return "This card has already been claimed or taken back.";
  if (/AlreadyOpen/.test(message)) return "This index already has a Uniswap pool.";
  if (/TooFewShares|V4TooLittleReceived|slippage/i.test(message)) return "The price moved. Try again.";
  if (/insufficient funds/i.test(message)) return `Your wallet needs a little ETH on ${chain.name} for network fees.`;
  return "The transaction didn’t go through. Try again.";
}
