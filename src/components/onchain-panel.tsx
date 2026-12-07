"use client";

import { useCallback, useEffect, useState } from "react";
import type { Address, WalletClient } from "viem";
import {
  ChainError, MIN_GAS, buy, connectWallet, factoryNeedsPermit, gasBalance, type PublishPermit, describeError, explorer, faucet, hasWallet, missingTokens, onchainReady, publishOnchain,
  readVault, rebalance, redeem, vaultFor, type VaultState,
} from "@/lib/chain";
import { usd } from "@/lib/format";
import type { Index } from "@/lib/index-model";
import { useStore } from "@/lib/store";
import { SignInLink } from "./account-form";
import { useEmbeddedWallet } from "./embedded-wallet";
import { Tray } from "./ui";

/**
 * The index's vault on Base Sepolia, where one exists. Buying here deposits test USDC into the vault and
 * mints real (testnet) index shares; redeeming pays out the underlying test stock tokens. Renders nothing until
 * contracts/deployments/84532.json has a factory.
 */
export function OnchainPanel({ index, mine }: { index: Index; mine: boolean }) {
  const [vault, setVault] = useState<Address | null | undefined>(undefined);
  const [state, setState] = useState<VaultState | null>(null);
  const [wallet, setWallet] = useState<{ client: WalletClient; address: Address } | null>(null);
  const [amount, setAmount] = useState("100");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const account = useStore((s) => s.account);
  const linked = useStore((s) => s.wallets);
  const restricted = useStore((s) => s.restricted);
  const transact = useStore((s) => s.transact);
  // A signed-in user's Privy wallet needs no extension; a browser wallet is the alternative.
  const embedded = useEmbeddedWallet();
  const useEmbedded = Boolean(embedded?.signedIn && account);
  const canConnect = useEmbedded || hasWallet();

  const load = useCallback(async (address?: Address) => {
    const found = await vaultFor(index.id);
    return { found, state: found ? await readVault(found, address) : null };
  }, [index.id]);

  const refresh = async (address = wallet?.address) => {
    const next = await load(address);
    setVault(next.found);
    setState(next.state);
  };

  useEffect(() => {
    if (!onchainReady) return;
    let live = true;
    load(wallet?.address).then(
      (next) => { if (live) { setVault(next.found); setState(next.state); } },
      () => { if (live) setError("Couldn’t reach Base Sepolia."); },
    );
    return () => { live = false; };
  }, [load, wallet?.address]);

  // Ask the server to bring the testnet oracle up to live prices; re-read the vault if any price moved.
  useEffect(() => {
    if (!onchainReady) return;
    let live = true;
    fetch("/api/oracle").then((response) => response.json()).then(async (result: { status?: string }) => {
      if (!live || result.status !== "updated") return;
      const next = await load();
      if (live) { setVault(next.found); setState((current) => next.state && current ? { ...next.state, shares: current.shares, usdc: current.usdc, allowance: current.allowance } : next.state); }
    }).catch(() => {});
    return () => { live = false; };
  }, [load]);

  if (!onchainReady || vault === undefined) return null;

  async function run(label: string, action: (client: WalletClient) => Promise<void>) {
    if (busy) return;
    setBusy(label);
    setError("");
    try {
      let connected = wallet;
      if (!connected) {
        const { wallet: client, address } = await connectWallet(useEmbedded ? await embedded!.connect() : undefined);
        connected = { client, address };
        setWallet(connected);
      }
      if (useEmbedded && label !== "connect") await ensureGas(connected.client, connected.address);
      await action(connected.client);
      await refresh(connected.address);
    } catch (cause) {
      setError(describeError(cause));
    } finally {
      setBusy("");
    }
  }

  /** A Privy wallet starts empty, so the server tops it up with testnet gas once it is linked to the account. */
  async function ensureGas(client: WalletClient, address: Address) {
    if (await gasBalance(address) >= MIN_GAS) return;
    if (!linked.includes(address.toLowerCase() as Address)) await guard(() => linkWallet(client, address));
    await guard(() => transact({ action: "gas", address: address.toLowerCase() }));
  }

  /** Proves the wallet is yours (a free signature), then lets the server read your vault shares and unlock the basket. */
  const unlock = (client: WalletClient, address: Address) => guard(() => linkAndUnlock(client, address));

  /** Links `address` to the signed-in account with a free signature; `indexId` also asks to unlock that basket. */
  async function linkWallet(client: WalletClient, address: Address, indexId?: string) {
    const { message } = await transact<{ message?: string }>({ action: "wallet-challenge", address: address.toLowerCase() });
    if (!message) throw new ChainError("Couldn’t start linking. Try again.");
    const signature = await client.signMessage({ account: address, message });
    return transact<{ unlocked?: boolean; check?: string }>({
      action: "wallet-link", address: address.toLowerCase(), signature, ...(indexId ? { indexId } : {}),
    });
  }

  async function linkAndUnlock(client: WalletClient, address: Address) {
    const result = linked.includes(address.toLowerCase() as Address)
      ? await transact<{ unlocked?: boolean; check?: string }>({ action: "vault-access", indexId: index.id })
      : await linkWallet(client, address, index.id);
    if (result.check === "unverified") {
      throw new ChainError("This vault wasn’t published from a wallet the creator has linked, so it can’t unlock the basket.");
    }
    if (!result.unlocked) throw new ChainError("This wallet holds no shares in this vault yet.");
  }

  /** Buyers' shares only count once the vault's creator wallet is linked to the index's owner, so link it first. */
  async function publish(client: WalletClient) {
    const [address] = await client.getAddresses();
    if (!address) throw new ChainError("No wallet account was shared.");
    if (!linked.includes(address.toLowerCase() as Address)) await guard(() => linkWallet(client, address));
    const permit = factoryNeedsPermit
      ? (await guard(() => transact<{ permit?: PublishPermit }>({ action: "vault-permit", indexId: index.id, address: address.toLowerCase() }))).permit ?? null
      : null;
    await publishOnchain(client, index, permit);
  }

  async function guard<T>(action: () => Promise<T>) {
    try {
      return await action();
    } catch (cause) {
      if (cause instanceof Error && !(cause instanceof ChainError) && !/user rejected|denied/i.test(cause.message)) throw new ChainError(cause.message);
      throw cause;
    }
  }

  const missing = missingTokens(index);
  const isCreator = !!state && !!wallet && state.creator.toLowerCase() === wallet.address.toLowerCase();
  const value = Number(amount);

  return (
    <div className={vault ? "order-first" : undefined}>
    <Tray label={vault ? "Buy on-chain" : "On-chain vault"} aside="Base Sepolia testnet">
      <div className="space-y-3 px-4 py-4 text-[14px] sm:px-5">
        {!vault ? (
          mine ? (
            <>
              <p className="text-ink-2">Publish this index as a vault on Base Sepolia. Its holdings and rules are locked in the contract, and any holder can redeem at any time.</p>
              {missing.length ? <p className="text-ink-3">No test token yet for {missing.join(", ")}.</p> : (
                <button type="button" className="auth-primary" disabled={!!busy || !canConnect}
                  onClick={() => void run("publish", publish)}>
                  {busy === "publish" ? "Publishing…" : "Publish on Base Sepolia"}
                </button>
              )}
              {!canConnect && <p className="text-ink-3">Sign in again to publish from your Mandate wallet, or install a browser wallet.</p>}
            </>
          ) : <p className="text-ink-3">This index isn’t on-chain yet. Trades here use demo balances.</p>
        ) : state && (
          <>
            <dl className="num grid grid-cols-2 gap-y-2">
              <dt className="text-ink-3">Share price</dt><dd className="text-right font-medium">{state.supply > 0 && state.nav < 0.01 ? "—" : usd(state.sharePrice)}</dd>
              <dt className="text-ink-3">Vault value</dt><dd className="text-right font-medium">{usd(state.nav)}</dd>
              <dt className="text-ink-3">Creator fee</dt><dd className="text-right font-medium">{state.fee ? `${(state.fee * 100).toLocaleString("en-US", { maximumFractionDigits: 2 })}% per buy` : "None"}</dd>
              {wallet && <>
                <dt className="text-ink-3">Your shares</dt><dd className="text-right font-medium">{state.shares.toFixed(4)} ({usd(state.shares * state.sharePrice)})</dd>
                <dt className="text-ink-3">Test USDC</dt><dd className="text-right font-medium">{usd(state.usdc)}</dd>
              </>}
            </dl>
            {restricted && !wallet ? (
              <p className="text-ink-3">Buying isn’t available in the United States.</p>
            ) : !wallet ? (
              canConnect ? (
                <button type="button" className="auth-primary" disabled={!!busy}
                  onClick={() => void run("connect", async () => {})}>
                  {busy ? "Opening…" : useEmbedded ? "Buy with your Mandate wallet" : "Connect wallet"}
                </button>
              ) : (
                embedded === undefined ? (
                  <button type="button" className="auth-primary" disabled>Install a browser wallet</button>
                ) : account && embedded === null ? <p className="text-ink-3">Opening your wallet…</p> : (
                  <>
                    <SignInLink register={!account} next={`/i/${index.id}`} className="auth-primary block text-center">{account ? "Sign in again to use your Mandate wallet" : "Sign in to buy"}</SignInLink>
                    <p className="text-[13px] text-ink-3">Signing in gives you a wallet. Nothing to install, and gas on the testnet is on us.</p>
                  </>
                )
              )
            ) : (
              <>
                {state.usdc < 1 && (
                  <button type="button" className="auth-social" disabled={!!busy} onClick={() => void run("faucet", (client) => faucet(client))}>
                    {busy === "faucet" ? "Minting…" : "Get 1,000 test USDC"}
                  </button>
                )}
                <label className="auth-field">Buy with test USDC
                  <input inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value.replace(/[^\d.]/g, ""))} />
                </label>
                <button type="button" className="auth-primary" disabled={!!busy || !!restricted || !(value > 0) || value > state.usdc}
                  onClick={() => void run("buy", (client) => buy(client, state, value))}>
                  {busy === "buy" ? "Buying…" : `Buy ${value > 0 ? usd(value) : ""}`}
                </button>
                {state.shares > 0 && (
                  <button type="button" className="auth-secondary" disabled={!!busy} onClick={() => void run("redeem", (client) => redeem(client, state, state.shares))}>
                    {busy === "redeem" ? "Redeeming…" : "Redeem all for the underlying tokens"}
                  </button>
                )}
                {mine && isCreator && !linked.includes(wallet.address.toLowerCase() as Address) && (
                  <div className="rounded-xl bg-tray p-3">
                    <p className="font-medium">Link this wallet so vault buyers can unlock your basket.</p>
                    <p className="mt-1 text-ink-2">Buyers’ shares only count once we know this vault is yours. It’s a free signature, not a transaction.</p>
                    <button type="button" className="auth-secondary" disabled={!!busy}
                      onClick={() => void run("link", (client) => guard(() => linkWallet(client, wallet.address)).then(() => undefined))}>
                      {busy === "link" ? "Linking…" : "Link this wallet"}
                    </button>
                  </div>
                )}
                {index.locked && state.shares > 0 && (
                  <div className="rounded-xl bg-tray p-3">
                    <p className="font-medium">Your vault shares unlock the full basket.</p>
                    {account ? (
                      <>
                        <p className="mt-1 text-ink-2">
                          {linked.includes(wallet.address.toLowerCase() as Address)
                            ? "This wallet is linked to your account."
                            : `Sign a message to link this wallet to @${account.handle}. It’s free and sends no transaction.`}
                        </p>
                        <button type="button" className="auth-secondary" disabled={!!busy}
                          onClick={() => void run("unlock", (client) => unlock(client, wallet.address))}>
                          {busy === "unlock" ? "Unlocking…" : linked.includes(wallet.address.toLowerCase() as Address) ? "Unlock the basket" : "Link wallet and unlock"}
                        </button>
                      </>
                    ) : (
                      <SignInLink next={`/i/${index.id}`} className="mt-1 block underline underline-offset-4">Sign in to link this wallet</SignInLink>
                    )}
                  </div>
                )}
              </>
            )}
            {state.trim.needed && (
              <div className="rounded-xl bg-note p-3">
                <p>A holding is over its cap. Trimming sells {(state.trim.turnover * 100).toFixed(1)}% of the vault back to cash.</p>
                {(state.trim.allowed || isCreator || !wallet) && (
                  <button type="button" className="auth-secondary" disabled={!!busy || (!state.trim.allowed && !isCreator && !!wallet)}
                    onClick={() => void run("trim", (client) => rebalance(client, state))}>
                    {busy === "trim" ? "Trimming…" : state.trim.allowed ? "Run the trim" : "Approve the trim (creator)"}
                  </button>
                )}
              </div>
            )}
            <a href={explorer(state.address)} target="_blank" rel="noreferrer" className="block text-[13px] text-ink-3 underline underline-offset-4">View the vault contract</a>
          </>
        )}
        {error && <p role="alert" className="text-down">{error}</p>}
      </div>
    </Tray>
    </div>
  );
}
