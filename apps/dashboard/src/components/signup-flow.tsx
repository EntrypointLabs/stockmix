"use client";

import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { useStore } from "@/lib/store";
import { PrivyBadge } from "./privy-badge";
import { AuthError, AuthField, AuthLegal, AuthShell, SignedIn, exitFor } from "./auth-shell";

const PrivySignup = dynamic(() => import("./signup-privy").then((module) => module.PrivySignup), {
  loading: () => <section className="auth-surface"><p className="auth-loading" role="status">Loading secure sign-in…</p></section>,
});

export type SignupProps = { next: string };
export type AuthAdapter = {
  ready: boolean;
  finishing: boolean;
  error?: string;
  send: (email: string) => Promise<void>;
  verify: (code: string) => Promise<void>;
  oauth: (provider: "google" | "apple") => Promise<void>;
  logout: () => Promise<void>;
  retry: () => void;
};

export function Signup({ appId, ...props }: SignupProps & { appId: string }) {
  if (appId) return <PrivySignup {...props} appId={appId} />;
  return <Unavailable next={props.next} />;
}

function Unavailable({ next }: { next: string }) {
  const router = useRouter();
  return (
    <AuthShell next={next} onBack={() => router.replace(exitFor(next))}>
      <h1>Sign-in is unavailable.</h1>
      <p className="auth-subtitle">This deployment’s sign-in provider isn’t fully set up. You can still browse every index.</p>
    </AuthShell>
  );
}

/** One flow for new and returning people: Privy creates the account the first time an email or social login is used. */
export function SignupFlow({ next, auth }: SignupProps & { auth: AuthAdapter }) {
  const router = useRouter();
  const account = useStore((state) => state.account);
  const deskReady = useStore((state) => state.ready);
  const transact = useStore((state) => state.transact);
  const [step, setStep] = useState<"email" | "code">("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const disabled = !auth.ready || !deskReady || busy;

  const changeStep = (value: typeof step) => { setError(""); setNotice(""); setStep(value); };

  async function run(action: () => Promise<void>, message: string) {
    if (busy) return;
    setError("");
    setNotice("");
    setBusy(true);
    try { await action(); }
    catch { setError(message); }
    finally { setBusy(false); }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (disabled) return;
    if (step === "email") {
      void run(async () => {
        await auth.send(email.trim());
        setCode("");
        changeStep("code");
      }, "We couldn’t send a code. Check the address and try again.");
    } else {
      void run(() => auth.verify(code), "That code didn’t work. It may have expired. Check it or request a new one.");
    }
  }

  const social = (provider: "google" | "apple", label: string) =>
    void run(() => auth.oauth(provider), `${label} sign-in couldn’t start. Try again.`);
  const signedOut = !account && !auth.finishing;

  return (
    <AuthShell next={next} busy={busy}
      onBack={() => (step === "code" && signedOut ? changeStep("email") : router.replace(exitFor(next)))}>
      {auth.finishing ? (
        <>
          <h1>Opening your account.</h1>
          <p className="auth-subtitle" role="status">{auth.error ? "We couldn’t connect your sign-in to Stockmix." : "Connecting your sign-in to Stockmix…"}</p>
          {auth.error && <div className="auth-form">
            <AuthError>{auth.error}</AuthError>
            <button type="button" onClick={auth.retry} className="auth-primary">Try again</button>
          </div>}
        </>
      ) : account ? (
        <>
          <SignedIn handle={account.handle} email={account.email} next={next} busy={busy}
            onSignOut={() => void run(async () => {
              await auth.logout();
              await transact({ action: "logout" });
              router.replace("/explore");
            }, "Couldn’t sign out. Try again.")} />
          <AuthError>{error}</AuthError>
        </>
      ) : step === "code" ? (
        <>
          <h1>Check your inbox.</h1>
          <p className="auth-subtitle">Enter the 6-digit code we sent to <strong>{email}</strong>.</p>
          <form onSubmit={submit} className="auth-form">
            <AuthField code label="Verification code" autoFocus inputMode="numeric" autoComplete="one-time-code"
              pattern="[0-9]{6}" maxLength={6} required placeholder="000000" value={code} aria-invalid={Boolean(error)}
              onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
              onPaste={(event) => {
                event.preventDefault();
                setCode(event.clipboardData.getData("text").replace(/\D/g, "").slice(0, 6));
              }} />
            <AuthError>{error || auth.error}</AuthError>
            <button type="submit" className="auth-primary" disabled={disabled || code.length !== 6}>
              {busy ? "One moment…" : "Verify code"}
            </button>
          </form>
          <div className="auth-links">
            <button type="button" disabled={disabled} className="auth-secondary" onClick={() => void run(async () => {
              await auth.send(email.trim());
              setNotice("We sent a new code.");
            }, "Couldn’t resend the code. Wait a moment and try again.")}>Resend code</button>
            <button type="button" disabled={busy} className="auth-secondary" onClick={() => changeStep("email")}>Use a different email</button>
          </div>
          <p className="auth-footnote" role="status">{notice}</p>
        </>
      ) : (
        <>
          <h1>Welcome to Stockmix.</h1>
          <p className="auth-subtitle">Log in or sign up. New here? We’ll set up your account automatically.</p>
          <div className="auth-methods">
            <button type="button" className="auth-social" disabled={disabled} onClick={() => social("google", "Google")}>
              <GoogleMark />Continue with Google
            </button>
            <button type="button" className="auth-social" disabled={disabled} onClick={() => social("apple", "Apple")}>
              <AppleMark />Continue with Apple
            </button>
          </div>
          <div className="auth-divider">or</div>
          <form onSubmit={submit} className="auth-form">
            <AuthField label="Email" autoFocus type="email" autoComplete="email" maxLength={254} required value={email}
              onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" />
            <AuthError>{error || auth.error}</AuthError>
            <button type="submit" className="auth-primary" disabled={disabled || !email.trim()}>
              {busy ? "One moment…" : "Continue with email"}
            </button>
          </form>
          <AuthLegal />
          <PrivyBadge />
        </>
      )}
    </AuthShell>
  );
}

function GoogleMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden>
      <path fill="#4285F4" d="M17.64 9.2c0-.64-.06-1.25-.16-1.84H9v3.48h4.84a4.14 4.14 0 0 1-1.8 2.72v2.26h2.92c1.7-1.57 2.68-3.88 2.68-6.62Z" />
      <path fill="#34A853" d="M9 18c2.43 0 4.47-.8 5.96-2.18l-2.92-2.26c-.8.54-1.84.86-3.04.86-2.34 0-4.33-1.58-5.04-3.71H.96v2.33A9 9 0 0 0 9 18Z" />
      <path fill="#FBBC05" d="M3.96 10.71a5.41 5.41 0 0 1 0-3.42V4.96H.96a9 9 0 0 0 0 8.08l3-2.33Z" />
      <path fill="#EA4335" d="M9 3.58c1.32 0 2.5.45 3.44 1.35l2.58-2.59A9 9 0 0 0 .96 4.96l3 2.33C4.67 5.16 6.66 3.58 9 3.58Z" />
    </svg>
  );
}

function AppleMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden>
      <path fill="currentColor" d="M14.37 9.56c-.02-2.04 1.67-3.02 1.75-3.07-.95-1.39-2.43-1.58-2.96-1.6-1.26-.13-2.46.74-3.1.74-.64 0-1.63-.72-2.68-.7-1.38.02-2.65.8-3.36 2.04-1.43 2.48-.37 6.16 1.03 8.18.68.99 1.5 2.1 2.56 2.06 1.03-.04 1.42-.67 2.66-.67 1.24 0 1.59.67 2.68.65 1.11-.02 1.81-1.01 2.49-2 .78-1.15 1.1-2.26 1.12-2.32-.02-.01-2.16-.83-2.19-3.31ZM12.33 3.55c.57-.69.95-1.65.85-2.6-.82.03-1.81.54-2.4 1.23-.53.61-.99 1.59-.86 2.52.91.07 1.84-.46 2.41-1.15Z" />
    </svg>
  );
}
