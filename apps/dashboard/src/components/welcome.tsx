"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { squarePhoto } from "@/lib/photo";
import { useStore } from "@/lib/store";
import { AuthError, AuthField, AuthShell } from "./auth-shell";
import { FundWallet } from "./fund-wallet";
import { avatarColor } from "./nav";
import { Skeleton } from "./ui";

const HANDLE = /^[a-z0-9_]{3,20}$/;

/**
 * First sign-in setup for a new account, after the usual two-step onboarding: your profile (photo, name, username),
 * then funding your wallet with the same Receive panel as Transfer. Finishing the profile marks setup done, so leaving
 * at the funding step never brings you back here.
 */
export function Welcome({ next }: { next: string }) {
  const router = useRouter();
  const ready = useStore((s) => s.ready);
  const account = useStore((s) => s.account);
  const [step, setStep] = useState<"profile" | "fund">("profile");
  // Set as the profile is saved: the save marks setup done, which must not send you away before the funding step.
  const [saving, setSaving] = useState(false);
  const leaving = ready && (!account || (step === "profile" && !saving && account.onboarded !== false));

  useEffect(() => {
    if (!leaving) return;
    router.replace(account ? next : `/account?next=${encodeURIComponent(next)}`);
  }, [leaving, account, next, router]);

  if (!ready || !account || leaving) return <WelcomeSkeleton />;
  return step === "profile"
    ? <ProfileStep next={next} onSaving={setSaving} onDone={() => setStep("fund")} />
    : <FundStep next={next} onBack={() => setStep("profile")} />;
}

function Steps({ at }: { at: 1 | 2 }) {
  return (
    <div className="mb-5 flex items-center gap-2" aria-label={`Step ${at} of 2`}>
      {[1, 2].map((n) => <span key={n} className={`h-1 w-8 rounded-full ${n <= at ? "bg-brand" : "bg-tray"}`} />)}
      <span className="ml-1 text-[12.5px] font-medium text-ink-3">Step {at} of 2</span>
    </div>
  );
}

function ProfileStep({ next, onSaving, onDone }: { next: string; onSaving: (saving: boolean) => void; onDone: () => void }) {
  const account = useStore((s) => s.account)!;
  const transact = useStore((s) => s.transact);
  const generated = account.handle.startsWith("member_");
  const [name, setName] = useState(account.name ?? "");
  const [handle, setHandle] = useState(generated ? "" : account.handle);
  const [photo, setPhoto] = useState<string | null>(account.avatar ?? null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const file = useRef<HTMLInputElement>(null);
  const clean = handle.trim().toLowerCase();
  const valid = HANDLE.test(clean);
  const initial = (name.trim() || clean || account.handle.replace(/^member_/, "")).slice(0, 1);

  async function choose(event: ChangeEvent<HTMLInputElement>) {
    const chosen = event.target.files?.[0];
    event.target.value = "";
    if (!chosen) return;
    setError("");
    try { setPhoto(await squarePhoto(chosen)); } catch { setError("Couldn’t use that photo. Try a JPG or PNG."); }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!valid || busy) return;
    setBusy(true); setError(""); onSaving(true);
    try {
      await transact({
        action: "profile", finish: true, name: name.trim() || undefined,
        avatar: photo !== (account.avatar ?? null) ? photo : undefined,
        handle: clean !== account.handle ? clean : undefined,
      });
      onDone();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Couldn’t save your profile. Try again.");
      onSaving(false);
    } finally { setBusy(false); }
  }

  return (
    <AuthShell next={next} busy={busy}>
      <Steps at={1} />
      <h1>Set up your profile</h1>
      <p className="auth-subtitle">This is how people see you when you share or publish an index.</p>

      <form className="auth-form" onSubmit={submit} noValidate>
        <div className="flex items-center gap-4">
          <button type="button" onClick={() => file.current?.click()} disabled={busy}
            aria-label={photo ? "Change profile photo" : "Add profile photo"}
            className="relative grid h-20 w-20 shrink-0 place-items-center rounded-full text-[30px] font-bold uppercase text-white"
            style={{ background: photo ? undefined : avatarColor(clean || account.handle) }}>
            {/* eslint-disable-next-line @next/next/no-img-element -- the user's own small data URL */}
            {photo ? <img src={photo} alt="" className="h-full w-full rounded-full object-cover" /> : initial}
            <span aria-hidden className="absolute -bottom-0.5 -right-0.5 grid h-7 w-7 place-items-center rounded-full border-2 border-paper bg-ink text-paper">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" />
              </svg>
            </span>
          </button>
          <div className="min-w-0">
            <p className="text-[15px] font-semibold">Profile photo</p>
            <p className="text-[13px] text-ink-3">Optional. A square crop of the photo you pick.</p>
            {photo && <button type="button" className="mt-1 text-[13px] font-semibold text-ink underline underline-offset-2" onClick={() => setPhoto(null)}>Remove</button>}
          </div>
          <input ref={file} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" tabIndex={-1} onChange={choose} />
        </div>

        <AuthField label="Display name" hint="Optional. Your real name or what you go by."
          value={name} maxLength={40} autoComplete="name" placeholder="Alex Morgan" onChange={(e) => setName(e.target.value)} />
        <AuthField label="Username" hint="3 to 20 letters, numbers or underscores. People find you at stockmix.app/u/username."
          value={handle} maxLength={20} autoComplete="username" autoCapitalize="none" spellCheck={false} placeholder="alexmorgan"
          aria-invalid={handle !== "" && !valid} onChange={(e) => setHandle(e.target.value.toLowerCase().replace(/\s/g, ""))} />
        <AuthError>{error}</AuthError>
        <button type="submit" className="auth-primary" disabled={!valid || busy}>{busy ? "Saving…" : "Continue"}</button>
      </form>
    </AuthShell>
  );
}

function FundStep({ next, onBack }: { next: string; onBack: () => void }) {
  const router = useRouter();
  return (
    <AuthShell next={next} onBack={onBack}>
      <Steps at={2} />
      <h1>Fund your wallet</h1>
      <p className="auth-subtitle">Add USDC to buy your first index. You can always do this later from Transfer.</p>
      <div className="mt-6"><FundWallet next={next} compact /></div>
      <div className="auth-links">
        <button type="button" className="auth-secondary" onClick={() => router.replace(next)}>I’ll do this later</button>
      </div>
    </AuthShell>
  );
}

/** Shaped like the profile step, so a slow load never shows a signed-out screen. */
export function WelcomeSkeleton() {
  return (
    <AuthShell next="/portfolio">
      <div aria-busy="true" aria-label="Loading">
        <Skeleton className="mb-5 h-3 w-32" />
        <Skeleton className="h-8 w-56" />
        <Skeleton className="mt-3 h-4 w-72 max-w-full" />
        <div className="mt-7 flex items-center gap-4"><Skeleton className="h-20 w-20 rounded-full" /><Skeleton className="h-4 w-40" /></div>
        <Skeleton className="mt-6 h-12 w-full" />
        <Skeleton className="mt-4 h-12 w-full" />
        <Skeleton className="mt-6 h-12 w-full rounded-full" />
      </div>
    </AuthShell>
  );
}
