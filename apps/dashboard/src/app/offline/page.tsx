import type { Metadata } from "next";
import { Mark } from "@/components/nav";
import { RetryButton } from "@/components/pwa";

export const metadata: Metadata = { title: "Offline | Stockmix" };

/** Shown by the service worker when a page can't load because the device has no connection. It is served
 *  at whatever URL failed, so it covers the app shell rather than showing a header it can't fill in. */
export default function Offline() {
  return (
    <section className="fixed inset-0 z-[60] grid place-items-center bg-paper px-6 pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)] text-center text-ink">
      <div className="grid max-w-[320px] justify-items-center gap-3">
        <span className="grid h-16 w-16 place-items-center rounded-[18px] bg-brand text-white"><Mark size={34} /></span>
        <h1 className="mt-2 text-[22px] font-semibold tracking-[-0.02em]">You’re offline</h1>
        <p className="text-[15px] leading-relaxed text-ink-3">Stockmix needs a connection to show live prices and your balance. Check your signal or Wi-Fi.</p>
        <RetryButton />
      </div>
    </section>
  );
}
