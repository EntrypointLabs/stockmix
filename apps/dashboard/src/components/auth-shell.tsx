"use client";

import Link from "next/link";
import { LinkedWallets } from "./linked-wallets";
import type { InputHTMLAttributes, ReactNode } from "react";
import { Mark } from "./nav";
import { webUrl } from "@mandate/config";

export function SignInLink({ next, children = "Sign in to continue", className = "" }: {
  next: string; children?: ReactNode; className?: string;
}) {
  return <Link href={`/account?next=${encodeURIComponent(next)}`} className={className}>{children}</Link>;
}

/** Where Close goes: back to the index that asked for sign-in, otherwise Explore. */
export const exitFor = (next: string) => (next.startsWith("/i/") ? next.replace(/#.*$/, "") : "/explore");

export function AuthShell({ next, onBack, busy = false, children }: {
  next: string;
  /** Omit on the first step, where Back would only repeat Close. */
  onBack?: () => void;
  busy?: boolean;
  children: ReactNode;
}) {
  return (
    <section className="auth-surface">
      <AuthArt />
      <div className="auth-main">
      <header className="auth-bar">
        <button type="button" className="auth-icon" disabled={busy} aria-label="Back" onClick={onBack} style={onBack ? undefined : { visibility: "hidden" }} tabIndex={onBack ? undefined : -1} aria-hidden={onBack ? undefined : true}>
          <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden>
            <path d="M16 10H4.5m0 0L9.5 5m-5 5 5 5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
        <a href={webUrl()} className="auth-brand"><Mark />Mandate</a>
        <Link href={exitFor(next)} className="auth-icon" aria-label="Close sign-in">
          <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden>
            <path d="m5 5 10 10M15 5 5 15" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
          </svg>
        </Link>
      </header>
      <div className="auth-focus">{children}</div>
      </div>
    </section>
  );
}

/** Full-height brand panel beside the form on wide screens; hidden on phones. */
function AuthArt() {
  return (
    <aside className="auth-art" aria-hidden>
      <a href={webUrl()} className="auth-art-brand" tabIndex={-1}>
        <svg width="22" height="22" viewBox="0 0 20 20">
          <circle cx="5.2" cy="5.2" r="4.2" fill="currentColor" />
          <circle cx="14.8" cy="5.2" r="4.2" fill="currentColor" />
          <circle cx="5.2" cy="14.8" r="4.2" fill="currentColor" />
          <circle cx="14.8" cy="14.8" r="4.2" fill="currentColor" opacity="0.45" />
        </svg>
        Mandate
      </a>
      <div className="auth-art-visual">
        <svg viewBox="0 0 480 300" preserveAspectRatio="xMidYMid meet">
          <defs>
            <linearGradient id="auth-art-fill" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor="#fff" stopOpacity="0.28" />
              <stop offset="1" stopColor="#fff" stopOpacity="0" />
            </linearGradient>
          </defs>
          {[60, 120, 180, 240].map((y) => <line key={y} x1="0" x2="480" y1={y} y2={y} stroke="#fff" strokeOpacity="0.12" />)}
          <path d="M0 236 L40 222 L80 230 L120 198 L160 206 L200 170 L240 178 L280 140 L320 150 L360 104 L400 116 L440 70 L480 52 L480 300 L0 300 Z"
            fill="url(#auth-art-fill)" />
          <path d="M0 236 L40 222 L80 230 L120 198 L160 206 L200 170 L240 178 L280 140 L320 150 L360 104 L400 116 L440 70 L480 52"
            fill="none" stroke="#fff" strokeWidth="3" strokeLinejoin="round" strokeLinecap="round" />
          <circle cx="480" cy="52" r="6" fill="#fff" />
        </svg>
        <div className="auth-art-chips">
          <span>Robots at Work</span>
          <span>Chip Makers</span>
          <span>Compute Stack</span>
        </div>
      </div>
      <div className="auth-art-copy">
        <h2>Invest in the ideas you believe in.</h2>
        <p>Build, share and back thematic indexes, all in one place.</p>
      </div>
    </aside>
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
