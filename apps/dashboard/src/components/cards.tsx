"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { GiftCardView } from "@/lib/cards";
import { describeError, takeBackChainCard } from "@/lib/chain";
import { useStore } from "@/lib/store";
import { SignInLink } from "./auth-shell";
import { CopyCardLink } from "./card-link";
import { GiftCard, money } from "./gift-card";
import { CardsSkeleton } from "./skeletons";
import { useLinkedWallet } from "./use-linked-wallet";
import { EmptyIcons, EmptyState, PRIMARY_PILL, Tabs } from "./ui";

type Tab = "received" | "sent";
type Cards = Record<Tab | "waiting", GiftCardView[]>;

export function Cards({ startTab }: { startTab: Tab }) {
  const { ready, account } = useStore();
  const transact = useStore((s) => s.transact);
  const [tab, setTab] = useState<Tab>(startTab);
  const [cards, setCards] = useState<Cards | null>(null);
  const [error, setError] = useState("");
  const accountId = account?.id;

  useEffect(() => {
    if (!accountId) return;
    let live = true;
    transact<{ cards: Cards }>({ action: "cards" }).then(
      (result) => { if (live) setCards(result.cards); },
      (cause: Error) => { if (live) setError(cause.message); },
    );
    return () => { live = false; };
  }, [accountId, transact]);

  if (ready && !account) return <EmptyState icon={EmptyIcons.gift} title="Sign in to see your cards" body="Cards people send you, and the ones you send, are kept here."
    action={<SignInLink next="/cards" className={PRIMARY_PILL}>Sign in</SignInLink>} className="pt-20" />;
  if (error) return <p role="alert" className="px-5 pt-6 text-down">{error}</p>;
  if (!cards) return <CardsSkeleton />;

  const empty = cards[tab].length === 0 && (tab === "sent" || cards.waiting.length === 0);
  return (
    <>
      <div className="flex items-end justify-between gap-4 border-b border-line px-4 pt-4 sm:px-5">
        <Tabs tabs={[{ value: "received", label: "Received" }, { value: "sent", label: "Sent" }]} value={tab} onChange={setTab} label="Cards" className="border-b-0" />
        {!empty && <Link href="/cards/new" className={`${PRIMARY_PILL} mb-2.5 shrink-0`}>Send a card</Link>}
      </div>
      {empty ? (
        <EmptyState icon={EmptyIcons.gift} className="pt-20" title={tab === "received" ? "No cards yet" : "You haven’t sent a card"}
          body={tab === "received" ? "Cards you open are kept here, message and all." : "Put an index on a card, write a message, and share it with a link."}
          action={<Link href="/cards/new" className={PRIMARY_PILL}>Send a card</Link>} />
      ) : tab === "received" ? (
        <ul className="grid grid-cols-2 gap-x-4 gap-y-8 px-4 py-6 sm:grid-cols-[repeat(auto-fill,minmax(210px,1fr))] sm:gap-x-6 sm:px-8 sm:py-8">
          {cards.waiting.map((card) => <li key={card.code}><Waiting card={card} /></li>)}
          {cards.received.map((card) => <li key={card.code}><Received card={card} /></li>)}
        </ul>
      ) : (
        <ul className="divide-y divide-line">
          {cards.sent.map((card) => (
            <li key={card.code}>
              <Sent card={card} update={(next) => setCards((now) => now && { ...now, sent: now.sent.map((other) => other.code === next.code ? next : other) })} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/** A card sent to this person's email or wallet, which they can open without the link. */
function Waiting({ card }: { card: GiftCardView }) {
  return (
    <Link href={`/c/${card.code}`} className="group block">
      <GiftCard card={card} />
      <span className="mt-2 flex min-h-11 flex-wrap items-center justify-between gap-x-3 text-[14px]">
        <span className="truncate text-ink-2">From @{card.sender}</span>
        <span className="font-semibold text-brand group-hover:underline">Open it</span>
      </span>
    </Link>
  );
}

function Received({ card }: { card: GiftCardView }) {
  const [back, setBack] = useState(false);
  const face = card.faces.find((option) => option.id === card.claim?.indexId);
  return (
    <>
      <button type="button" onClick={() => setBack((now) => !now)} aria-label={back ? `Message: ${card.message || "none"}. Turn back to the front` : "Turn over to read the message"} className="block w-full rounded-2xl">
        <GiftCard card={{ ...card, faces: face ? [face] : card.faces }} side={back ? "back" : "front"} />
      </button>
      <div className="mt-2 flex min-h-11 flex-wrap items-center justify-between gap-x-3 text-[14px]">
        <span className="truncate text-ink-2">From @{card.sender}</span>
        {face && <Link href={`/i/${face.id}`} className="font-semibold hover:underline">View index</Link>}
      </div>
    </>
  );
}

function Sent({ card, update }: { card: GiftCardView; update: (card: GiftCardView) => void }) {
  const transact = useStore((s) => s.transact);
  const wallet = useLinkedWallet();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const live = !card.closed && card.remaining > 0;
  const claimed = card.copies - card.remaining;
  const status = card.closed ? "Taken back" : card.copies === 1 ? (claimed ? "Claimed" : "Not claimed yet") : `${claimed} of ${card.copies} claimed`;

  async function takeBack() {
    setBusy(true); setError("");
    try {
      if (card.link) {
        const { client } = await wallet.open({ gas: true });
        await takeBackChainCard(client, card.link);
      }
      update((await transact<{ card: GiftCardView }>({ action: card.link ? "card-sync" : "card-take-back", code: card.code })).card);
      setConfirming(false);
    } catch (cause) { setError(describeError(cause)); }
    finally { setBusy(false); }
  }

  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-3 px-4 py-4 sm:px-5">
      <Link href={`/c/${card.code}`} className="group flex min-w-0 basis-full items-center gap-4 sm:flex-1 sm:basis-0">
        <span className={`w-[52px] shrink-0 ${live ? "" : "opacity-50"}`}><GiftCard card={card} flat hidden /></span>
        <span className="min-w-0">
          <span className="block truncate text-[15px] font-semibold group-hover:underline">{money(card.cents)} of {card.faces.length > 1 ? "a mystery index" : card.faces[0]?.name}</span>
          <span className="num block truncate text-[13px] text-ink-3">{status}{(card.only || card.to) && `, for ${card.only?.label ?? card.to}`}</span>
        </span>
      </Link>
      {error && <p role="alert" className="text-[13px] text-down">{error}</p>}
      {live && (confirming ? (
        <div className="flex w-full items-center justify-end gap-2 sm:w-auto">
          <p className="mr-auto text-[13px] leading-tight text-ink-2">The link will stop working.{card.link && " The shares go to your wallet."}</p>
          <button type="button" onClick={() => setConfirming(false)} disabled={busy} className={SMALL}>Keep it</button>
          <button type="button" onClick={() => void takeBack()} disabled={busy} className="h-10 shrink-0 whitespace-nowrap rounded-full bg-brand px-4 text-[13px] font-semibold text-white hover:bg-brand-deep disabled:opacity-60">{busy ? "Taking back…" : card.link ? "Take back shares" : `Take back ${money(card.cents * card.remaining)}`}</button>
        </div>
      ) : (
        <div className="flex gap-2 pl-[68px] sm:pl-0">
          <button type="button" onClick={() => setConfirming(true)} className="order-last h-10 rounded-full px-3 text-[13px] font-semibold text-ink-2 hover:bg-tray sm:order-first">Take back</button>
          <CopyCardLink card={card} className={SMALL} />
        </div>
      ))}
    </div>
  );
}

const SMALL = "h-10 shrink-0 whitespace-nowrap rounded-full bg-tray px-4 text-[13px] font-semibold hover:bg-tray-hover";
