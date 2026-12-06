"use client";

import Link from "next/link";
import { LinkedWallets } from "./linked-wallets";
import type { InputHTMLAttributes, ReactNode } from "react";
import { Mark } from "./nav";

/** Where Close goes: back to the index that asked for sign-in, otherwise Explore. */
export const exitFor = (next: string) => (next.startsWith("/i/") ? next.replace(/#.*$/, "") : "/explore");

export function AuthShell({ next, onBack, busy = false, step, children }: {
  next: string;
  onBack: () => void;
  busy?: boolean;
  /** Shows the two-step indicator when set. */
  step?: 1 | 2;
  children: ReactNode;
}) {
  return (
    <section className="auth-surface">
      <header className="auth-bar">
        <button type="button" className="auth-icon" disabled={busy} aria-label="Back" onClick={onBack}>
          <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden>
            <path d="M16 10H4.5m0 0L9.5 5m-5 5 5 5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
        <Link href="/" className="auth-brand"><Mark />Mandate</Link>
        <Link href={exitFor(next)} className="auth-icon" aria-label="Close sign-in">
          <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden>
            <path d="m5 5 10 10M15 5 5 15" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
          </svg>
        </Link>
      </header>
      {step && (
        <div className="auth-progress" role="progressbar" aria-label="Sign-up progress" aria-valuemin={1} aria-valuemax={2}
          aria-valuenow={step} aria-valuetext={`Step ${step} of 2`}>
          <i /><i data-reached={step === 2} />
        </div>
      )}
      <div className="auth-focus">{children}</div>
    </section>
  );
}

export function AuthField({ label, hint, code, ...attributes }: InputHTMLAttributes<HTMLInputElement> & {
  label: string; hint?: string; code?: boolean;
}) {
  return (
    <label className={`auth-field${code ? " auth-code" : ""}`}>
      {label}
      <input {...attributes} />
      {hint && <small>{hint}</small>}
    </label>
  );
}

export function AuthError({ children }: { children?: string }) {
  return <div role="alert" aria-live="assertive">{children && <p className="auth-error">{children}</p>}</div>;
}

export function SignedIn({ handle, email, next, busy, onSignOut }: {
  handle: string; email?: string | null; next: string; busy: boolean; onSignOut: () => void;
}) {
  return (
    <>
      <h1>Your account</h1>
      <p className="auth-subtitle">You’re signed in.</p>
      <div className="auth-account">
        <b aria-hidden>{handle.slice(0, 1)}</b>
        <span>@{handle}{email && <small>{email}</small>}</span>
      </div>
      <LinkedWallets />
      <Link href={next} className="auth-primary">Continue</Link>
      <button type="button" disabled={busy} className="auth-secondary auth-switch" onClick={onSignOut}>Sign out</button>
    </>
  );
}

/** Consent line shown wherever an account can be created. */
export function AuthLegal() {
  return (
    <p className="auth-legal">
      By continuing you agree to the <Link href="/terms">Terms</Link> and acknowledge the <Link href="/privacy">Privacy notice</Link>.
    </p>
  );
}
