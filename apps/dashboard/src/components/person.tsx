"use client";

import Link from "next/link";
import { useState } from "react";
import { useStore } from "@/lib/store";
import { SignInLink } from "./auth-shell";
import { avatarColor } from "./nav";

/** Someone's photo, or their initial on a colour of its own. */
export function Face({ handle, photo, size = 40 }: { handle: string; photo?: string | null; size?: number }) {
  return (
    <span aria-hidden className="grid shrink-0 place-items-center overflow-hidden rounded-full font-semibold uppercase text-white"
      style={{ width: size, height: size, fontSize: size * 0.42, background: photo ? undefined : avatarColor(handle) }}>
      {photo
        // eslint-disable-next-line @next/next/no-img-element -- a small data URL the user uploaded
        ? <img src={photo} alt="" className="h-full w-full object-cover" />
        : handle.replace(/^member_/, "").slice(0, 1)}
    </span>
  );
}

export function PersonLink({ handle, className = "" }: { handle: string; className?: string }) {
  return <Link href={`/u/${encodeURIComponent(handle)}`} className={`font-semibold hover:underline ${className}`}>@{handle}</Link>;
}

/** `quiet` is the small text version beside a name, which goes away once you follow them. */
export function FollowButton({ handle, next, quiet = false, onChange }: {
  handle: string; next: string; quiet?: boolean; onChange?: (following: boolean) => void;
}) {
  const ready = useStore((s) => s.ready);
  const account = useStore((s) => s.account);
  const following = useStore((s) => s.following.includes(handle));
  const transact = useStore((s) => s.transact);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const look = quiet
    ? "relative text-[13px] font-semibold text-brand after:absolute after:-inset-3 hover:underline disabled:opacity-60"
    : `inline-flex min-h-9 shrink-0 items-center justify-center rounded-full px-4 text-[13px] font-semibold transition-colors disabled:opacity-60 ${
      following ? "border border-line text-ink-2 hover:bg-tray" : "bg-ink text-paper hover:opacity-85"}`;

  if (!ready || account?.handle === handle || (quiet && following)) return null;
  if (!account) return <SignInLink next={next} className={look}>Follow</SignInLink>;
  return (
    <button type="button" disabled={busy} aria-pressed={following} aria-label={`${following ? "Following" : "Follow"} @${handle}`} className={look}
      onClick={async () => {
        setBusy(true); setFailed(false);
        try {
          await transact({ action: "follow", handle, follow: !following });
          onChange?.(!following);
        } catch { setFailed(true); }
        finally { setBusy(false); }
      }}>
      {failed ? "Try again" : following ? "Following" : "Follow"}
    </button>
  );
}
