"use client";

import Image from "next/image";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import type { Address, WalletClient } from "viem";
import { CHAIN_ID, ChainError, MIN_GAS, connectWallet, describeError, faucet, gasBalance, usdcAddress, usdcReady, usdcBalance } from "@/lib/chain";
import { usd } from "@/lib/format";
import { chain, LIVE } from "@/lib/network";
import { USDC_MINT } from "@/lib/solana/config";
import { useStore } from "@/lib/store";
import QRCode from "qrcode";
import { SignInLink } from "./auth-shell";
import { PrivyBadge } from "./privy-badge";
import { WalletSkeleton } from "./skeletons";
import { useEmbeddedWallet } from "./embedded-wallet";

/** Networks a Stockmix wallet can be funded on. */
const NETWORKS = [
  { id: "base", name: chain.name, logo: "/brand/base-square.svg", live: true },
  { id: "solana", name: "Solana", logo: "/brand/solana-mark.svg", live: true },
] as const;

const short = (address: string) => `${address.slice(0, 6)}…${address.slice(-4)}`;

/**
 * Funds the signed-in user's Privy wallet: pick a network, see the USDC balance and deposit address, then add funds
 * through Privy's sheet (card, exchange or another wallet) or, on the test network, mint test USDC. No outside wallet to connect.
 */
export function FundWallet({ next = "/transfer", compact = false, initial = "base" }: {
  next?: string; compact?: boolean; initial?: (typeof NETWORKS)[number]["id"];
}) {
  const wallet = useEmbeddedWallet();
  const account = useStore((s) => s.account);
  const ready = useStore((s) => s.ready);
  const linked = useStore((s) => s.wallets);
  const transact = useStore((s) => s.transact);
  const [network, setNetwork] = useState<(typeof NETWORKS)[number]["id"]>(initial);
  const [read, setRead] = useState<{ owner: string; usdc: number } | null>(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const [qr, setQr] = useState<{ address: string; svg: string } | null>(null);
  const solana = network === "solana";
  const address = (solana ? wallet?.solana.address : wallet?.address) ?? null;
  const balance = read && read.owner === address ? read.usdc : null;
  const code = qr && qr.address === address ? qr.svg : "";
  const chainName = NETWORKS.find((item) => item.id === network)!.name;
  const signedIn = Boolean(wallet?.signedIn && account);

  const refresh = useCallback(async (target: string) => {
    if (solana) {
      const response = await fetch(`/api/solana/wallet?owner=${target}`).catch(() => null);
      if (!response?.ok) { setError("Couldn’t reach Solana."); return; }
      setRead({ owner: target, usdc: (await response.json() as { usdc: number }).usdc });
      return;
    }
    if (!usdcReady) return;
    try { setRead({ owner: target, usdc: await usdcBalance(target as Address) }); } catch { setError(`Couldn’t reach ${chain.name}.`); }
  }, [solana]);

  // A new user may not have a wallet yet: open (and create) it so there is an address to show.
  useEffect(() => {
    if (!signedIn || address || !wallet) return;
    void (solana ? wallet.solana.open() : wallet.connect()).catch(() => {});
  }, [signedIn, address, wallet, solana]);

  // The standard receive QR: the bare address, which every wallet and exchange app can scan.
  useEffect(() => {
    if (!address) return;
    let live = true;
    QRCode.toString(address, { type: "svg", margin: 0, errorCorrectionLevel: "H", color: { dark: "#0a0b0d", light: "#ffffff" } })
      .then((svg) => { if (live) setQr({ address, svg }); }, () => {});
    return () => { live = false; };
  }, [address]);

  useEffect(() => {
    if (!address) return;
    let live = true;
    const poll = () => { if (live) void refresh(address); };
    poll();
    // Card and exchange deposits land a little later, so keep the balance fresh while the page is open.
    const timer = setInterval(poll, 15_000);
    return () => { live = false; clearInterval(timer); };
  }, [address, refresh]);

  const frame = (node: ReactNode) => compact ? node : <div className="p-5 sm:p-6">{node}</div>;

  if (!ready) return frame(<WalletSkeleton />);
  if (wallet === undefined) return frame(<p className="text-ink-3">Wallet funding isn’t set up on this site yet.</p>);
  if (!account) return frame(
    <div className="space-y-3">
      <p className="text-ink-2">Sign in to get your Stockmix wallet and add funds to it.</p>
      <SignInLink next={next} className="inline-flex rounded-full bg-brand px-5 py-2.5 text-sm font-semibold text-white">Sign in</SignInLink>
    </div>
  );
  if (wallet === null || !wallet.ready) return frame(<WalletSkeleton />);
  if (!wallet.signedIn) return frame(
    <div className="space-y-3">
      <p className="text-ink-2">Sign in again to open your Stockmix wallet.</p>
      <SignInLink next={next} className="inline-flex rounded-full bg-brand px-5 py-2.5 text-sm font-semibold text-white">Sign in again</SignInLink>
    </div>
  );

  const live = NETWORKS.find((item) => item.id === network)!.live;

  async function addFunds() {
    const asset = solana ? USDC_MINT : usdcAddress;
    if (busy || !asset) return;
    setBusy("add"); setError("");
    try {
      await wallet!.addFunds(solana ? "solana:mainnet" : CHAIN_ID, asset);
      if (address) await refresh(address);
    } catch (cause) {
      setError(cause instanceof Error && /closed|cancel/i.test(cause.message) ? "" : describeError(cause));
    } finally { setBusy(""); }
  }

  /** Mints test USDC. The server covers the testnet gas once the wallet is linked to the account (a free signature). */
  async function testUsdc() {
    if (busy) return;
    setBusy("faucet"); setError("");
    try {
      const { wallet: client, address: target } = await connectWallet(await wallet!.connect());
      await ensureGas(client, target);
      await faucet(client);
      await refresh(target);
    } catch (cause) {
      setError(describeError(cause));
    } finally { setBusy(""); }
  }

  async function ensureGas(client: WalletClient, target: Address) {
    if (await gasBalance(target) >= MIN_GAS) return;
    const lower = target.toLowerCase() as Address;
    if (!linked.includes(lower)) {
      const { message } = await transact<{ message?: string }>({ action: "wallet-challenge", address: lower });
      if (!message) throw new ChainError("Couldn’t set up your wallet. Try again.");
      const signature = await client.signMessage({ account: target, message });
      await transact({ action: "wallet-link", address: lower, signature });
    }
    await transact({ action: "gas", address: lower });
  }

  async function copy() {
    if (!address) return;
    await navigator.clipboard.writeText(address).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  const networkPicker = (
    <div>
      <p className="mb-2 text-[13px] font-medium text-ink-3">Network</p>
      <div role="radiogroup" aria-label="Network" className="grid gap-2 sm:grid-cols-2">
        {NETWORKS.map((item) => {
          const active = item.id === network;
          return (
            <button key={item.id} type="button" role="radio" aria-checked={active} disabled={!item.live}
              onClick={() => setNetwork(item.id)}
              className={`flex items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left text-[14px] font-medium transition-colors ${
                active ? "border-brand bg-brand-wash text-ink" : "border-line text-ink-2"} disabled:cursor-not-allowed disabled:opacity-60`}>
              <Image src={item.logo} alt="" width={22} height={22} className="h-[22px] w-[22px] shrink-0 rounded-md" />
              <span className="min-w-0 flex-1 truncate">{item.name}</span>
              {!item.live && <span className="rounded-full bg-tray px-2 py-0.5 text-[11px] font-semibold text-ink-3">Soon</span>}
            </button>
          );
        })}
      </div>
    </div>
  );

  const balanceCard = (
    <div className={`flex items-center gap-3 ${compact ? "rounded-2xl bg-tray px-4 py-3.5" : ""}`}>
      <Image src="/brand/usdc.svg" alt="USDC" width={compact ? 36 : 44} height={compact ? 36 : 44} className={compact ? "h-9 w-9 shrink-0" : "h-11 w-11 shrink-0"} />
      <div className="min-w-0 flex-1">
        <p className="text-[13px] text-ink-3">USDC in your wallet</p>
        <p className={`num font-semibold leading-tight ${compact ? "text-[22px]" : "text-[32px] tracking-[-0.01em]"}`}>{balance === null ? "—" : usd(balance)}</p>
      </div>
    </div>
  );

  if (compact) return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      {networkPicker}
      {balanceCard}
      {live && (
        <div className="grid gap-2">
          <button type="button" className="auth-primary" disabled={!!busy || !(solana || usdcReady)} onClick={() => void addFunds()}>
            {busy === "add" ? "Opening…" : "Add funds"}
          </button>
          {!LIVE && !solana && (
            <button type="button" className="auth-text-button mx-auto text-[13px] text-ink-2" disabled={!!busy || !usdcReady} onClick={() => void testUsdc()}>
              {busy === "faucet" ? "Minting…" : "Get 1,000 test USDC"}
            </button>
          )}
        </div>
      )}
      {address && <p className="text-center text-[13px] text-ink-3">Wallet {short(address)} on {chainName}</p>}
      {error && <p role="alert" className="text-[13px] text-down">{error}</p>}
      <PrivyBadge />
    </div>
  );

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] divide-y divide-line lg:grid-cols-2 lg:divide-x lg:divide-y-0">
      <div className="grid content-start gap-5 p-5 sm:p-6">
        {balanceCard}
        {networkPicker}
        {live && (
          <button type="button" className="auth-primary" disabled={!!busy || !(solana || usdcReady)} onClick={() => void addFunds()}>
            {busy === "add" ? "Opening…" : "Add funds"}
          </button>
        )}
        {error && <p role="alert" className="text-[13px] text-down">{error}</p>}
        <PrivyBadge />
      </div>

      <div className="p-5 sm:p-6">
        <p className="mb-3 text-[13px] font-medium text-ink-3">Receive USDC</p>
        <div className="flex flex-col items-center gap-4">
          <div className="relative grid h-[184px] w-[184px] place-items-center rounded-xl border border-line bg-white p-3">
            {code ? <span className="block h-full w-full [&>svg]:h-full [&>svg]:w-full" aria-label="QR code of your deposit address" role="img" dangerouslySetInnerHTML={{ __html: code }} />
              : <span className="text-[12px] text-[#5b616e]">Creating your wallet…</span>}
            {code && <Image src="/brand/usdc.svg" alt="" width={36} height={36} className="absolute h-9 w-9 rounded-full ring-4 ring-white" />}
          </div>
          <div className="flex w-full items-center gap-2 rounded-xl bg-tray px-3 py-2.5">
            <span className="min-w-0 flex-1">
              <span className="block text-[12px] text-ink-3">Your USDC address</span>
              <code className="block truncate text-[13px]" title={address ?? undefined}>{address ?? "Creating your wallet…"}</code>
            </span>
            <button type="button" onClick={() => void copy()} disabled={!address}
              className="shrink-0 rounded-full bg-paper px-3.5 py-1.5 text-[13px] font-semibold hover:bg-tray-hover disabled:text-ink-3">
              {copied ? "Copied" : "Copy"}
            </button>
          </div>
        </div>
        <p className="mt-3 flex gap-2 text-[13px] leading-snug text-ink-3">
          <span aria-hidden className="mt-px grid h-4 w-4 shrink-0 place-items-center rounded-full bg-tray text-[10px] font-bold">!</span>
          Only send {solana ? "USDC or SOL" : "USDC"} on {chainName} to this address. Other assets or networks can be lost.
        </p>
      </div>
    </div>
  );
}
