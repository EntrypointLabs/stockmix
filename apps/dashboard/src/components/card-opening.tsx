"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from "react";
import { readCardKey } from "@/lib/card-key";
import type { GiftCardView } from "@/lib/cards";
import { ChainError, describeError, hasWallet, signCardClaim } from "@/lib/chain";
import { useStore } from "@/lib/store";
import { SignInLink } from "./auth-shell";
import { CopyCardLink, SaveCardButton, useCardQr } from "./card-link";
import { DESIGNS, GiftCard, money } from "./gift-card";
import { Mark } from "./nav";
import { Skeleton } from "./ui";
import { useLinkedWallet } from "./use-linked-wallet";
import styles from "./card-opening.module.css";

const CTA = "grid h-14 w-full place-items-center rounded-full bg-[#0a0b0d] px-6 text-[16px] font-semibold text-white transition-[transform,opacity] active:scale-[0.98] disabled:opacity-60";

/** How far along the strip a drag has to go before it tears right off. */
const TEAR_AT = 0.55;

export function CardOpening({ initial, startOpen }: { initial: GiftCardView; startOpen: boolean }) {
  const { ready, account, restricted, refresh, transact } = useStore();
  const [card, setCard] = useState(initial);
  const available = !card.closed && card.remaining > 0;
  const [open, setOpen] = useState(startOpen || Boolean(initial.claim) || initial.mine || !available);
  const [back, setBack] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const qr = useCardQr(card);
  const wallet = useLinkedWallet();

  useEffect(() => { void refresh(); }, [refresh]);
  // Keeps the key from the link before signing in navigates away from it.
  useEffect(() => { readCardKey(initial.code); }, [initial.code]);

  const design = DESIGNS[card.design];
  const won = card.claim && card.faces.find((face) => face.id === card.claim!.indexId);
  const mystery = card.faces.length > 1;
  const sender = card.from && card.from !== `@${card.sender}` ? `${card.from} (@${card.sender})` : `@${card.sender}`;

  // A wallet this account hasn't proved yet has to be connected first. The Stockmix wallet counts once Privy reports it.
  const needsWallet = card.only?.kind === "wallet" && !card.only.yours;

  async function claimRequest() {
    if (!card.link) {
      if (needsWallet) await wallet.open({ browser: true });
      return { action: "card-claim", code: card.code };
    }
    const key = readCardKey(card.code);
    if (!key) throw new ChainError("This link is incomplete. Ask the sender for the full link.");
    // The link's key signs the claim, so a wallet that's already proved only has to be named, not opened.
    const named = card.only?.wallet;
    const address = named && named !== wallet.address?.toLowerCase() ? named : (await wallet.open({ browser: needsWallet })).address;
    return { action: "card-claim", code: card.code, onchain: { recipient: address.toLowerCase(), signature: await signCardClaim(key, address) } };
  }

  async function claim() {
    setBusy(true); setError("");
    // A mystery card turns over while the pick is made, so the result is on the face that comes back round.
    if (mystery) setBack(true);
    try {
      const turned = new Promise((resolve) => setTimeout(resolve, mystery ? 700 : 0));
      const [result] = await Promise.all([claimRequest().then((request) => transact<{ card: GiftCardView }>(request)), turned]);
      setCard(result.card);
    } catch (cause) {
      setError(describeError(cause));
    } finally { setBack(false); setBusy(false); }
  }

  let title: ReactNode;
  let body: ReactNode = `From ${sender}`;
  let action: ReactNode;
  if (won) {
    title = mystery ? `You got ${won.name}` : "It’s yours";
    body = card.link ? `The card’s ${won.name} shares are in your wallet. Hold them, or redeem them for the stocks inside.` : `${money(card.cents)} of ${won.name} is in your portfolio.`;
    action = <Link href="/portfolio" className={CTA}>See my portfolio</Link>;
  } else if (!available) {
    title = card.closed ? "This card was taken back" : card.copies > 1 ? "Every card has been claimed" : "This card has been claimed";
    body = card.closed ? `${sender} stopped the link before it was claimed.` : "You can still build a basket of your own.";
    action = <Link href="/explore" className={CTA}>Browse indexes</Link>;
  } else if (!open) {
    title = `${card.from || `@${card.sender}`} sent you something`;
    body = card.from && card.from !== `@${card.sender}` ? `@${card.sender} on Stockmix` : "Tear the top to open it";
    action = <button type="button" onClick={() => setOpen(true)} className={CTA}>Open it</button>;
  } else {
    title = card.message || (mystery ? "One of these is yours" : `${money(card.cents)} of ${card.faces[0]?.name}`);
    if (mystery) body = `From ${sender}. One of ${card.faces.map((face) => face.name).join(", ")}.`;
    action = !ready ? <Skeleton className="h-14 w-full rounded-full" />
      : restricted ? <p className="text-center text-[15px]">Cards can’t be claimed in the United States.</p>
      : card.mine ? (
        <div className="grid gap-2.5">
          <CopyCardLink card={card} className={CTA} />
          <SaveCardButton card={card} qr={qr} className="h-14 rounded-full bg-black/10 text-[16px] font-semibold transition-colors hover:bg-black/15 disabled:opacity-60" />
        </div>
      )
      : account && card.only && !card.only.yours && !(needsWallet && hasWallet()) ? (
        <p className="text-center text-[15px] leading-snug">{card.only.kind === "email"
          ? `Only ${card.only.label} can claim this card. If that’s you, sign in with that email.`
          : `Only the wallet ${card.only.label} can claim this card. If it’s yours, open this link in a browser that has it.`}</p>
      )
      : account ? <button type="button" disabled={busy} onClick={() => void claim()} className={CTA}>{busy ? (mystery ? "Picking yours…" : "Claiming…") : needsWallet ? `Claim with ${card.only!.label}` : `Claim ${money(card.cents)}`}</button>
      : <SignInLink next={`/c/${card.code}?opened=1`} className={CTA}>Sign in to claim {money(card.cents)}</SignInLink>;
  }

  return (
    <div className="flex min-h-svh flex-col overflow-hidden text-[#0a0b0d]" style={{ background: design.ramp[4] }}>
      <header className="flex items-center gap-2 px-5 pt-[max(18px,env(safe-area-inset-top))] text-[17px] font-bold"><Mark size={24} /> stockmix</header>
      <div className="flex flex-1 flex-col items-center justify-center gap-8 px-5 py-8">
        <div className={`${styles.stage} ${open ? styles.opened : styles.sealed}`}>
          <button type="button" className={`${styles.card} block w-full`} disabled={!open || busy} onClick={() => setBack((now) => !now)}
            aria-label={back ? "Show the front of the card" : "Show the back of the card"}>
            <GiftCard card={won ? { ...card, faces: [won] } : card} side={back ? "back" : "front"} qr={card.mine ? qr : undefined} />
          </button>
          {available && !initial.claim && !initial.mine && !startOpen && <Pack card={card} open={open} onOpen={() => setOpen(true)} />}
        </div>
        <div className="min-h-[104px] w-full max-w-[400px] text-center" aria-live="polite">
          <h1 className={`font-semibold leading-tight tracking-[-0.03em] text-balance [overflow-wrap:anywhere] ${String(title).length > 60 ? "text-[20px]" : "text-[27px]"}`}>{title}</h1>
          <p className="mt-2 text-[15px] text-[#33363d]">{body}</p>
        </div>
        <div className="w-full max-w-[340px]">
          {action}
          {error && <p role="alert" className="mt-3 text-center text-[14px] font-medium">{error}</p>}
        </div>
      </div>
    </div>
  );
}

/** The sealed pack. Drag along the strip to tear it, or use the page's button, which does the same. */
function Pack({ card, open, onOpen }: { card: GiftCardView; open: boolean; onOpen: () => void }) {
  const { bg, ink } = DESIGNS[card.design];
  const start = useRef<number | null>(null);
  const [tear, setTear] = useState(0);
  const progress = (event: PointerEvent<HTMLElement>) =>
    Math.min(1, Math.max(0, Math.abs(event.clientX - (start.current ?? event.clientX)) / event.currentTarget.parentElement!.clientWidth));

  function move(event: PointerEvent<HTMLElement>) {
    if (start.current === null) return;
    const next = progress(event);
    if (next >= TEAR_AT) { start.current = null; onOpen(); } else setTear(next);
  }
  function release() {
    start.current = null;
    if (!open) setTear(0);
  }

  return (
    <div className={`${styles.pack} ${tear === 0 ? styles.settle : ""}`} aria-hidden style={{ "--tear": tear, color: ink } as CSSProperties}>
      <div className={styles.strip} style={{ backgroundColor: bg }}
        onPointerDown={(event) => { start.current = event.clientX; event.currentTarget.setPointerCapture(event.pointerId); }}
        onPointerMove={move} onPointerUp={release} onPointerCancel={release} />
      <div className={styles.pouch} style={{ backgroundColor: bg }}>
        <Mark />
        {card.to && <p>For {card.to}</p>}
      </div>
    </div>
  );
}
