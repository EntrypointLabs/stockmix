"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, type ChangeEvent, type FormEvent, type ReactNode } from "react";
import { useMarket } from "@/lib/market";
import { squarePhoto } from "@/lib/photo";
import { chain } from "@/lib/network";
import { useStore } from "@/lib/store";
import type { Stock } from "@/lib/universe";
import { SignInLink } from "./auth-shell";
import { useEmbeddedWallet } from "./embedded-wallet";
import { LinkedWallets } from "./linked-wallets";
import { InstallRow } from "./pwa";
import { avatarColor } from "./nav";
import { profileSubject, ShareButton, ShareDialog } from "./share-card";
import { ProfileSkeleton } from "./skeletons";
import { EmptyIcons, EmptyState, PRIMARY_PILL } from "./ui";

/** Account details after Coinbase's Profile page: an avatar header, then label and value rows that each edit in place. */
export function Profile({ stocks }: { stocks: Stock[] }) {
  const { ready, account, transact, orders, creator, wallets, indexes, held } = useStore();
  const { stats } = useMarket(stocks);
  const [sharing, setSharing] = useState(false);
  const wallet = useEmbeddedWallet();
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [handle, setHandle] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const photoInput = useRef<HTMLInputElement>(null);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoNote, setPhotoNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [tab, setTab] = useState<SettingsTab>("profile");

  /** Saves a new photo (cropped square, 160px) or removes it with null. */
  async function savePhoto(avatar: string | null | Promise<string>) {
    setPhotoBusy(true); setPhotoNote(null);
    try {
      await transact({ action: "profile", avatar: await avatar });
      setPhotoNote({ ok: true, text: avatar === null ? "Photo removed." : "Photo updated." });
    } catch {
      setPhotoNote({ ok: false, text: "Couldn’t use that photo. Try a JPG or PNG." });
    } finally { setPhotoBusy(false); }
  }
  const pickPhoto = (event: ChangeEvent<HTMLInputElement>) => {
    const chosen = event.target.files?.[0];
    event.target.value = "";
    if (chosen) void savePhoto(squarePhoto(chosen));
  };
  const choosePhoto = () => photoInput.current?.click();

  if (!ready) return <ProfileSkeleton />;
  if (!account) return <EmptyState icon={EmptyIcons.lock} title="Sign in to see your profile" body="Pick a username, manage your wallet and sign out from here."
    action={<SignInLink next="/profile" className={PRIMARY_PILL}>Sign in</SignInLink>} className="pt-20" />;

  const generated = account.handle.startsWith("member_");
  const startEdit = () => { setHandle(generated ? "" : account.handle); setError(""); setSaved(false); setEditing(true); };

  async function save(event: FormEvent) {
    event.preventDefault();
    const next = handle.trim().toLowerCase();
    if (!/^[a-z0-9_]{3,20}$/.test(next)) { setError("Use 3 to 20 lowercase letters, numbers or underscores."); return; }
    setBusy(true); setError("");
    try {
      await transact({ action: "rename", handle: next });
      setEditing(false); setSaved(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Couldn’t save your username. Try again.");
    } finally { setBusy(false); }
  }

  async function signOut() {
    setBusy(true);
    try {
      await wallet?.logout().catch(() => {});
      await transact({ action: "logout" });
      router.replace("/explore");
    } finally { setBusy(false); }
  }

  const published = creator.length;
  // Return on everything held, at today's prices.
  const holdings = indexes.filter((index) => held[index.id]?.tokens).map((index) => ({ value: held[index.id].tokens * stats(index).nav, cost: held[index.id].cost }));
  const value = holdings.reduce((total, h) => total + h.value, 0);
  const cost = holdings.reduce((total, h) => total + h.cost, 0);
  const holderCount = creator.reduce((total, item) => total + item.holders.length, 0);
  const trades = orders.length;

  return (
    <div className="mx-auto grid w-full max-w-[1000px] grid-cols-[minmax(0,1fr)] gap-5 lg:grid-cols-[220px_minmax(0,1fr)] lg:gap-8">
      <SettingsMenu tab={tab} onChange={setTab} />
      <div className="grid min-w-0 content-start gap-5">
      {sharing && <ShareDialog onClose={() => setSharing(false)} subject={profileSubject(account.handle,
        cost > 0 ? { change: value / cost - 1, pnl: value - cost } : null,
        [["Indexes", String(published)], ["Holders", holderCount.toLocaleString()], ["Trades", String(orders.length)]])} />}
      {tab === "profile" && (
        <>
      {generated && !editing && (
        <div className="flex items-center justify-between gap-4 rounded-2xl bg-tray px-5 py-4">
          <p className="text-[14px] font-medium text-ink">Pick a username. Right now people see <b>@{account.handle}</b>.</p>
          <button type="button" onClick={startEdit} className="shrink-0 rounded-full bg-brand px-4 py-2 text-[13px] font-semibold text-white hover:bg-brand-deep">Choose username</button>
        </div>
      )}

      <section className="rounded-2xl border border-line bg-panel">
        <div className="flex items-center gap-4 p-6">
          <button type="button" onClick={choosePhoto} disabled={photoBusy} aria-label={account.avatar ? "Change profile photo" : "Add profile photo"}
            className="relative grid h-16 w-16 shrink-0 place-items-center rounded-full text-[26px] font-bold uppercase text-white disabled:opacity-60"
            style={{ background: account.avatar ? undefined : avatarColor(account.handle) }}>
            {/* eslint-disable-next-line @next/next/no-img-element -- the user's own small data URL */}
            {account.avatar ? <img src={account.avatar} alt="" className="h-full w-full rounded-full object-cover" /> : account.handle.replace(/^member_/, "").slice(0, 1)}
            <span aria-hidden className="absolute -bottom-0.5 -right-0.5 grid h-6 w-6 place-items-center rounded-full border-2 border-panel bg-ink text-panel">
              <CameraIcon />
            </span>
          </button>
          <input ref={photoInput} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" tabIndex={-1} aria-hidden onChange={pickPhoto} />
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-[20px] font-bold tracking-[-0.02em] sm:text-[24px]">@{account.handle}</h1>
            <p className="truncate text-[14px] text-ink-3">{account.email || "Signed in with Google, Apple or email code"}</p>
          </div>
          <ShareButton onClick={() => setSharing(true)} />
        </div>
        <dl className="grid grid-cols-3 border-t border-line text-center">
          <Stat label="Trades" value={trades} />
          <Stat label="Indexes published" value={published} />
          <Stat label="Wallets" value={wallets.length + (wallet?.address ? 1 : 0)} />
        </dl>
      </section>

      <Section title="Account">
        <Row label="Username" value={editing ? undefined : `@${account.handle}`} action={editing ? undefined : <EditButton onClick={startEdit} />}>
          {editing && (
            <form onSubmit={save} className="mt-2 grid gap-2">
              <div className="flex items-center rounded-xl border border-line bg-paper focus-within:border-brand">
                <span className="pl-3 text-ink-3">@</span>
                <input autoFocus aria-label="New username" value={handle} maxLength={20} onChange={(e) => setHandle(e.target.value.toLowerCase())}
                  placeholder="yourname" className="h-11 w-full bg-transparent px-1 text-[15px] outline-none" />
              </div>
              <p className="text-[13px] text-ink-3">3 to 20 lowercase letters, numbers or underscores. Your published indexes show the new name.</p>
              {error && <p role="alert" className="text-[13px] font-medium text-down">{error}</p>}
              <div className="flex gap-2">
                <button type="submit" disabled={busy} className="h-10 rounded-full bg-brand px-5 text-[13px] font-semibold text-white hover:bg-brand-deep disabled:bg-tray disabled:text-ink-3">{busy ? "Saving…" : "Save"}</button>
                <button type="button" onClick={() => setEditing(false)} className="h-10 rounded-full px-4 text-[13px] font-semibold text-ink-2 hover:bg-tray">Cancel</button>
              </div>
            </form>
          )}
          {saved && !editing && <p role="status" className="mt-1 text-[13px] font-medium text-up">Username saved.</p>}
        </Row>
        <Row label="Profile photo" value={account.avatar ? undefined : "Shown on your profile, posts and share cards."} action={
          <button type="button" onClick={choosePhoto} disabled={photoBusy}
            className="grid h-10 shrink-0 place-items-center rounded-full bg-tray px-4 text-[13px] font-semibold hover:bg-tray-hover disabled:text-ink-3">
            {photoBusy ? "Saving…" : account.avatar ? "Change" : "Add photo"}
          </button>
        }>
          {account.avatar && <button type="button" onClick={() => void savePhoto(null)} disabled={photoBusy}
            className="text-[14px] font-medium text-ink-3 underline underline-offset-2 hover:text-ink disabled:no-underline">Remove photo</button>}
          {photoNote && <p role={photoNote.ok ? "status" : "alert"} className={`mt-1 text-[13px] font-medium ${photoNote.ok ? "text-up" : "text-down"}`}>{photoNote.text}</p>}
        </Row>
        <Row label="Email" value={account.email || "Managed by your sign-in"} />
      </Section>
        </>
      )}

      {tab === "wallets" && (
        <>
          <Section title="Stockmix wallet">
            <Row label="Address" value={wallet?.address ? `${wallet.address.slice(0, 6)}…${wallet.address.slice(-4)} · ${chain.name}` : "Created when you first add funds"}
              action={<Link href="/transfer" className="grid h-10 shrink-0 place-items-center rounded-full bg-tray px-4 text-[13px] font-semibold hover:bg-tray-hover">Deposit</Link>} />
          </Section>
          <LinkedWallets />
        </>
      )}

      {tab === "security" && (
        <Section title="Security">
          <Row label="Sign-in" value="Your email or social account, protected by Privy." />
          <Row label="This browser" value="Sign out of Stockmix on this browser." action={
            <button type="button" onClick={() => void signOut()} disabled={busy} className="grid h-10 shrink-0 place-items-center rounded-full bg-tray px-4 text-[13px] font-semibold hover:bg-tray-hover disabled:text-ink-3">Sign out</button>
          } />
        </Section>
      )}

      {tab === "app" && (
        <Section title="App">
          <InstallRow />
        </Section>
      )}
      </div>
    </div>
  );
}

type SettingsTab = "profile" | "wallets" | "security" | "app";
const SETTINGS_TABS: { id: SettingsTab; label: string }[] = [
  { id: "profile", label: "Profile" },
  { id: "wallets", label: "Wallets" },
  { id: "security", label: "Security" },
  { id: "app", label: "App" },
];

/** The settings menu: a left list on desktop, scrolling pills on phones, like Coinbase's settings. */
function SettingsMenu({ tab, onChange }: { tab: SettingsTab; onChange: (tab: SettingsTab) => void }) {
  return (
    <nav aria-label="Settings" className="-mx-4 flex gap-1 overflow-x-auto px-4 sm:-mx-5 sm:px-5 lg:mx-0 lg:flex-col lg:overflow-visible lg:px-0">
      {SETTINGS_TABS.map((item) => {
        const on = item.id === tab;
        return (
          <button key={item.id} type="button" onClick={() => onChange(item.id)} aria-current={on ? "page" : undefined}
            className={`shrink-0 rounded-full px-4 py-2 text-left text-[14px] font-semibold transition-colors lg:rounded-xl lg:py-2.5 ${on ? "bg-tray text-brand" : "text-ink-2 hover:bg-tray/60 hover:text-ink"}`}>
            {item.label}
          </button>
        );
      })}
    </nav>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-line bg-panel">
      <h2 className="px-6 pb-1 pt-5 text-[17px] font-semibold">{title}</h2>
      <div className="divide-y divide-line">{children}</div>
    </section>
  );
}

function Row({ label, value, action, children }: { label: string; value?: string; action?: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 px-6 py-4">
      <div className="min-w-0 flex-1">
        <p className="text-[14px] font-semibold">{label}</p>
        {value && <p className="truncate text-[14px] text-ink-3">{value}</p>}
        {children}
      </div>
      {action}
    </div>
  );
}

function EditButton({ onClick }: { onClick: () => void }) {
  return <button type="button" onClick={onClick} className="grid h-10 shrink-0 place-items-center rounded-full bg-tray px-4 text-[13px] font-semibold hover:bg-tray-hover">Edit</button>;
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="border-line px-3 py-4 [&:not(:last-child)]:border-r">
      <dt className="text-[12px] text-ink-3">{label}</dt>
      <dd className="num text-[20px] font-semibold">{value}</dd>
    </div>
  );
}

function CameraIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" />
    </svg>
  );
}
