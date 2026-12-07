import Link from "next/link";
import type { ReactNode } from "react";

export const LEGAL_UPDATED = "3 December 2026";

/** Where people send questions or deletion requests. Set NEXT_PUBLIC_MANDATE_CONTACT to an email or URL. */
export function Contact() {
  const contact = process.env.NEXT_PUBLIC_MANDATE_CONTACT?.trim();
  if (!contact) return <>the Stockmix team through the contact listed on our Stocks Maxxing Season submission</>;
  const href = contact.includes("@") && !contact.startsWith("http") ? `mailto:${contact}` : contact;
  return <a href={href} className="underline underline-offset-4">{contact.replace(/^mailto:/, "")}</a>;
}

export function LegalPage({ title, intro, children }: { title: string; intro: string; children: ReactNode }) {
  return (
    <article className="legal mx-auto max-w-3xl pt-10 sm:pt-12">
      <p className="text-[13px] text-ink-3">Last updated {LEGAL_UPDATED}</p>
      <h1 className="mt-2 text-[34px] font-semibold leading-tight tracking-[-0.03em] sm:text-[40px]">{title}</h1>
      <p className="mt-4 text-[17px] leading-relaxed text-ink-2">{intro}</p>
      <div className="legal-body mt-8">{children}</div>
      <p className="mt-10 text-[14px] text-ink-3">
        See also the <Link href="/terms" className="underline underline-offset-4">Terms</Link> and the{" "}
        <Link href="/privacy" className="underline underline-offset-4">Privacy notice</Link>.
      </p>
    </article>
  );
}
