"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import type { Address } from "viem";
import { generatePrivateKey, privateKeyToAddress } from "viem/accounts";
import { saveCardKey } from "@/lib/card-key";
import { CARD_CENTS, CARD_DESIGNS, cardFace, MAX_CARD_COPIES, MAX_CARD_DETAILS, MAX_CARD_INDEXES, parseRecipient, type CardDesign, type CardDetail, type GiftCardView, type NewCard } from "@/lib/cards";
import { chainCardsReady, ChainError, createChainCard, describeError, readVault, usdcBalance, vaultFor, type VaultState } from "@/lib/chain";
import { usd } from "@/lib/format";
import { creatorFeeCents } from "@/lib/index-model";
import { useMarket } from "@/lib/market";
import { ServerError } from "@/lib/server-error";
import { useStore } from "@/lib/store";
import type { Stock } from "@/lib/universe";
import { SignInLink } from "./auth-shell";
import { CopyCardLink, SaveCardButton, useCardQr } from "./card-link";
import { DESIGNS, GiftCard, money, type CardContent } from "./gift-card";
import { CardBuilderSkeleton } from "./skeletons";
import { StepBar, Steps } from "./steps";
import { useLinkedWallet } from "./use-linked-wallet";
import { EmptyIcons, EmptyState, IndexMark, PRIMARY_PILL } from "./ui";

const STEPS = ["Fill it", "Make it theirs", "Send it"];
const AMOUNTS = ["10", "25", "50"];
const FIELD = "h-12 w-full rounded-xl border border-line bg-paper px-3.5 text-[15px] outline-none placeholder:text-ink-3 focus:border-brand";
const NEXT = "h-11 rounded-full bg-brand px-6 text-[15px] font-semibold text-white transition-colors hover:bg-brand-deep disabled:bg-tray disabled:text-ink-3";

/** Whether the server looked at the card and turned it down, so it doesn't exist. Any other failure leaves that unknown. */
const refused = (error: unknown) => error instanceof ServerError && [400, 404, 409].includes(error.status ?? 0);

export function CardBuilder({ stocks, startWith }: { stocks: Stock[]; startWith: string | null }) {
  const { ready, account, restricted, indexes, usdc, error: deskError } = useStore();
  const transact = useStore((s) => s.transact);
  const { stats, pricesFor } = useMarket(stocks);
  const [step, setStep] = useState(0);
  const [inside, setInside] = useState<string[]>(startWith ? [startWith] : []);
  const [amount, setAmount] = useState("25");
  const [design, setDesign] = useState<CardDesign>("signal");
  const [to, setTo] = useState("");
  const [from, setFrom] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [details, setDetails] = useState<CardDetail[]>([]);
  const [copies, setCopies] = useState(1);
  const [personal, setPersonal] = useState(false);
  const [person, setPerson] = useState("");
  const [payWith, setPayWith] = useState<"cash" | "wallet" | null>(null);
  /** A payment whose answer never arrived, so the card may or may not exist. */
  const [unsure, setUnsure] = useState<NewCard | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState<GiftCardView | null>(null);
  const wallet = useLinkedWallet();
  const onchain = useCardVault(inside, wallet.available, wallet.address);

  if (!ready) return <CardBuilderSkeleton />;
  if (!account) return <EmptyState icon={EmptyIcons.gift} title="Sign in to send a card" body="Put an index on a card, add a message, and share it with a link."
    action={<SignInLink next={startWith ? `/cards/new?index=${startWith}` : "/cards/new"} className={PRIMARY_PILL}>Sign in</SignInLink>} className="pt-20" />;
  if (restricted) return <EmptyState icon={EmptyIcons.gift} title="Not available in your region" body="Cards can’t be sent or claimed in the United States." className="pt-20" />;
  if (sent) return <SentCard card={sent} />;

  const chosen = inside.flatMap((id) => indexes.find((index) => index.id === id) ?? []);
  const cents = /^\d+(\.\d{1,2})?$/.test(amount) ? Math.round(Number(amount) * 100) : 0;
  const validAmount = cents >= CARD_CENTS.min && cents <= CARD_CENTS.max;
  const feeCents = Math.max(0, ...chosen.map((index) => index.ownerId && index.ownerId !== account.id ? creatorFeeCents(cents, index.mandate.feeBps) : 0));
  const people = personal ? 1 : copies;
  const only = personal ? parseRecipient(person) : null;
  const canPayOnchain = Boolean(onchain) && people === 1;
  const fromWallet = canPayOnchain && (payWith ?? (onchain!.usdc !== null && onchain!.usdc * 100 >= cents ? "wallet" : "cash")) === "wallet";
  const total = fromWallet ? cents : (cents + feeCents) * people;
  const short = fromWallet ? onchain!.usdc !== null && cents > onchain!.usdc * 100 : total > Math.round(usdc * 100);
  const sender = from ?? account.name ?? (account.handle.startsWith("member_") ? "" : `@${account.handle}`);
  const filledDetails = details.map((d) => ({ trait_type: d.trait_type.trim(), value: d.value.trim() })).filter((d) => d.trait_type && d.value);
  const card: CardContent = {
    faces: chosen.map((index) => cardFace(index, stocks, pricesFor(index))), cents: validAmount ? cents : 0,
    design, to: to.trim(), from: sender.trim(), message: message.trim(), details: filledDetails,
  };
  const filled = chosen.length > 0 && validAmount;
  const sorted = [...indexes].sort((a, b) => Number(b.id === startWith) - Number(a.id === startWith));

  const go = (next: number) => { setError(""); setStep(next); };
  const toggle = (id: string) => setInside((now) => now.includes(id) ? now.filter((x) => x !== id) : now.length < MAX_CARD_INDEXES ? [...now, id] : now);
  const editDetail = (at: number, change: Partial<CardDetail>) => setDetails((now) => now.map((detail, i) => i === at ? { ...detail, ...change } : detail));

  function finish(made: GiftCardView) {
    setSent(made);
    window.scrollTo(0, 0);
  }

  const create = async (card: NewCard) => (await transact<{ card: GiftCardView }>({ action: "card-create", card })).card;

  /**
   * Finds out what became of an unanswered payment by sending it again unchanged, which never pays twice. Returns that
   * card if it's the one to show. If the sender has since changed it, it is taken back so a new one can be made.
   */
  async function settle(payment: NewCard, unchanged: boolean) {
    const made = await create(payment).catch((cause) => { if (refused(cause)) return null; throw cause; });
    if (made && !made.closed) {
      if (unchanged || made.remaining < made.copies) return made;
      await transact({ action: "card-take-back", code: made.code });
    }
    setUnsure(null);
    return null;
  }

  async function send() {
    setBusy(true); setError("");
    const wanted: NewCard = {
      requestId: crypto.randomUUID(), indexIds: inside, cents, copies: people, design, to: card.to, from: card.from, message: card.message,
      details: filledDetails, feeCents, only: personal ? person.trim() : null, link: null,
    };
    try {
      const earlier = unsure && await settle(unsure, !fromWallet && JSON.stringify({ ...wanted, requestId: "" }) === JSON.stringify({ ...unsure, requestId: "" }));
      if (earlier) { finish(earlier); return; }
      if (!fromWallet) {
        try { finish(await create(wanted)); }
        catch (cause) { if (!refused(cause)) setUnsure(wanted); throw cause; }
        return;
      }
      const key = generatePrivateKey();
      const link = privateKeyToAddress(key);
      const { client, address } = await wallet.open({ gas: true });
      if (await usdcBalance(address) * 100 < cents) throw new ChainError("Your wallet doesn’t have enough USDC for this card.");
      const draft = await create({ ...wanted, link });
      // The key exists nowhere else, so a card paid for without it could never be opened.
      if (!saveCardKey(draft.code, key)) throw new ChainError("This browser can’t save the card’s link, so nothing was paid. Leave private browsing or free up space, then try again.");
      await createChainCard(client, { indexId: inside[0], vault: onchain!.vault, cents, link, design, details: filledDetails, only });
      finish((await transact<{ card: GiftCardView }>({ action: "card-sync", code: draft.code })).card);
    } catch (cause) {
      setError(describeError(cause));
    } finally { setBusy(false); }
  }

  return (
    <Split preview={<GiftCard card={card} side={step === 1 && message ? "back" : "front"} />}>
      <Steps labels={STEPS} current={step} reachable={(i) => i < step || filled} onSelect={go} />

      {step === 0 && (
        <section className="mt-6" aria-labelledby="fill-title">
          <h2 id="fill-title" className="text-[22px] font-semibold tracking-[-0.02em]">How much, and of what?</h2>
          <div className="mt-4 grid grid-cols-4 gap-2" role="group" aria-label="Amount">
            {AMOUNTS.map((value) => (
              <button key={value} type="button" aria-pressed={amount === value} onClick={() => setAmount(value)}
                className={`num h-12 rounded-full text-[15px] font-semibold transition-colors ${amount === value ? "bg-ink text-paper" : "bg-tray hover:bg-tray-hover"}`}>${value}</button>
            ))}
            <label className={`num flex h-12 items-center rounded-full border px-4 text-[15px] font-semibold ${amount && !validAmount ? "border-down" : "border-line focus-within:border-brand"}`}>
              {!AMOUNTS.includes(amount) && amount && "$"}
              <input inputMode="decimal" aria-label="Other amount in dollars" aria-invalid={!validAmount || undefined} value={AMOUNTS.includes(amount) ? "" : amount} placeholder="Other" maxLength={7}
                onChange={(event) => setAmount(event.target.value.replace(/[^\d.]/g, ""))} className="w-full min-w-0 bg-transparent outline-none placeholder:text-ink-2" />
            </label>
          </div>
          {amount && !validAmount && <p role="alert" className="mt-2 text-[13px] text-down">Choose between {money(CARD_CENTS.min)} and {money(CARD_CENTS.max)}.</p>}

          <p className="mt-7 text-[14px] text-ink-2">{chosen.length > 1
            ? `Mystery card: each person gets one of these ${chosen.length} at random, always worth the same.`
            : "Pick one index, or several to make it a mystery card."}</p>
          <ul className="mt-2 divide-y divide-line border-y border-line">
            {sorted.map((index) => {
              const on = inside.includes(index.id);
              return (
                <li key={index.id}>
                  <label className="flex min-h-14 cursor-pointer items-center gap-3 px-1 py-2.5 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-brand">
                    <input type="checkbox" checked={on} onChange={() => toggle(index.id)} disabled={!on && inside.length >= MAX_CARD_INDEXES} className="sr-only" />
                    <IndexMark weights={stats(index).weights} hue={index.hue} size={32} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[15px] font-semibold">{index.name}</span>
                      <span className="block truncate text-[13px] text-ink-3">{index.locked?.holdings ?? index.positions.length} stocks by @{index.creator}</span>
                    </span>
                    <span aria-hidden className={`grid h-6 w-6 shrink-0 place-items-center rounded-full border-2 ${on ? "border-brand bg-brand text-white" : "border-line"}`}>
                      {on && <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round"><path d="m5 12 5 5 9-10" /></svg>}
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {step === 1 && (
        <section className="mt-6 grid gap-6" aria-labelledby="theirs-title">
          <h2 id="theirs-title" className="text-[22px] font-semibold tracking-[-0.02em]">Add your message</h2>
          <label className="grid gap-2 text-[14px] font-medium">
            <span className="flex justify-between">Message <span className="num font-normal text-ink-3">{message.length} / 140</span></span>
            <textarea value={message} maxLength={140} rows={3} onChange={(event) => setMessage(event.target.value)} placeholder="You did it. Here’s to what’s next."
              className="resize-none rounded-xl border border-line bg-paper px-3.5 py-3 text-[15px] outline-none placeholder:text-ink-3 focus:border-brand" />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="grid gap-2 text-[14px] font-medium">For<input value={to} maxLength={30} onChange={(event) => setTo(event.target.value)} placeholder="Their name" className={FIELD} /></label>
            <label className="grid gap-2 text-[14px] font-medium">From<input value={sender} maxLength={30} onChange={(event) => setFrom(event.target.value)} placeholder="Your name" className={FIELD} /></label>
          </div>
          <fieldset>
            <legend className="mb-2 text-[14px] font-medium">Design</legend>
            <div className="grid grid-cols-6 gap-2">
              {CARD_DESIGNS.map((id) => (
                <button key={id} type="button" aria-pressed={design === id} aria-label={DESIGNS[id].label} onClick={() => setDesign(id)}
                  className={`rounded-[10px] border-2 p-[3px] transition-colors ${design === id ? "border-ink" : "border-transparent hover:border-line"}`}>
                  <GiftCard card={{ ...card, design: id }} flat hidden />
                </button>
              ))}
            </div>
          </fieldset>
          <fieldset>
            <legend className="text-[14px] font-medium">Details</legend>
            <p className="mt-0.5 text-[13px] text-ink-3">Facts that stay on the card, like an occasion, a class year or a seat number.</p>
            {details.map((detail, i) => (
              <div key={i} className="mt-2 grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)_44px] gap-2">
                <input aria-label={`Detail ${i + 1} name`} value={detail.trait_type} maxLength={20} placeholder="Occasion" onChange={(event) => editDetail(i, { trait_type: event.target.value })} className={FIELD} />
                <input aria-label={`Detail ${i + 1} value`} value={detail.value} maxLength={30} placeholder="Graduation" onChange={(event) => editDetail(i, { value: event.target.value })} className={FIELD} />
                <button type="button" aria-label={`Remove detail ${i + 1}`} onClick={() => setDetails((now) => now.filter((_, at) => at !== i))} className="grid place-items-center rounded-xl text-ink-3 hover:bg-tray hover:text-ink">
                  <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden><path d="m4 4 8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
                </button>
              </div>
            ))}
            {details.length < MAX_CARD_DETAILS && (
              <button type="button" onClick={() => setDetails((now) => [...now, { trait_type: "", value: "" }])} className="mt-2 min-h-11 text-[14px] font-semibold text-brand hover:text-brand-deep">Add a detail</button>
            )}
          </fieldset>
        </section>
      )}

      {step === 2 && (
        <section className="mt-6" aria-labelledby="send-title">
          <h2 id="send-title" className="text-[22px] font-semibold tracking-[-0.02em]">Who can claim it?</h2>
          <div className="mt-4 grid grid-cols-2 gap-1 rounded-full bg-tray p-1" role="group" aria-label="Who can claim it">
            {[{ label: "Anyone with the link", on: !personal }, { label: "One person", on: personal }].map(({ label, on }, i) => (
              <button key={label} type="button" aria-pressed={on} onClick={() => setPersonal(i === 1)}
                className={`h-11 rounded-full text-[14px] font-semibold transition-colors ${on ? "bg-paper shadow-sm" : "text-ink-2 hover:text-ink"}`}>{label}</button>
            ))}
          </div>
          {personal ? (
            <label className="mt-5 grid gap-2 text-[14px] font-medium">Their email or wallet address
              <input value={person} maxLength={200} autoCapitalize="none" autoCorrect="off" spellCheck={false} aria-invalid={Boolean(person && !only) || undefined} aria-describedby="person-help"
                onChange={(event) => setPerson(event.target.value)} placeholder="name@example.com or 0x…" className={FIELD} />
              <span id="person-help" className="text-[13px] font-normal text-ink-3">{person && !only ? "Enter a full email address, or a wallet address starting with 0x." : "The link only works for them, even if someone else finds it first."}</span>
            </label>
          ) : (
            <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
              <p className="max-w-[30ch] text-[14px] text-ink-2">{copies > 1 ? `The first ${copies} people to open the link get one each.` : "Whoever opens the link first gets it."}</p>
              <div className="flex items-center gap-2">
                <Stepper label="Fewer cards" disabled={copies <= 1} onClick={() => setCopies((n) => Math.max(1, n - 1))}>−</Stepper>
                <input inputMode="numeric" aria-label="Number of cards" value={copies || ""} maxLength={3}
                  onChange={(event) => setCopies(Math.min(MAX_CARD_COPIES, Number(event.target.value.replace(/\D/g, ""))))} onBlur={() => setCopies((n) => Math.max(1, n))}
                  className="num h-12 w-16 rounded-xl border border-line bg-paper text-center text-[20px] font-semibold outline-none focus:border-brand" />
                <Stepper label="More cards" disabled={copies >= MAX_CARD_COPIES} onClick={() => setCopies((n) => Math.min(MAX_CARD_COPIES, n + 1))}>+</Stepper>
              </div>
            </div>
          )}
          {canPayOnchain && (
            <fieldset className="mt-7">
              <legend className="mb-2 text-[14px] font-medium">Pay with</legend>
              <div className="divide-y divide-line border-y border-line">
                <PayWith checked={!fromWallet} onChange={() => setPayWith("cash")} title="Buying power" note="They get the index in their Stockmix portfolio" balance={usd(usdc)} />
                <PayWith checked={fromWallet} onChange={() => setPayWith("wallet")} title="My wallet" note="The card holds index shares on Base" balance={onchain!.usdc === null ? "USDC" : usd(onchain!.usdc)} />
              </div>
            </fieldset>
          )}
          <dl className={`num divide-y divide-line border-line text-[15px] ${canPayOnchain ? "mt-2 border-b" : "mt-7 border-y"}`}>
            {(feeCents > 0 || people > 1) && !fromWallet && <Line k={people > 1 ? `${people} cards of ${money(cents)}` : "Card"} v={usd(cents * people / 100)} />}
            {feeCents > 0 && !fromWallet && <Line k="Creator fee" v={usd(feeCents * people / 100)} />}
            <Line k="Total" v={usd(total / 100)} strong />
          </dl>
          <p className="mt-3 text-[13px] text-ink-3">{fromWallet
            ? `${onchain!.vault.fee ? `The creator’s ${+(onchain!.vault.fee * 100).toFixed(2)}% fee comes out of the card. ` : ""}You can take it back until it’s claimed.`
            : `${canPayOnchain ? "" : `Paid from your ${usd(usdc)} buying power. `}Take back any unclaimed card whenever you like.`}</p>
          {short && <p role="alert" className="mt-3 text-[14px] text-down">{fromWallet ? <>Your wallet doesn’t have enough USDC. <Link href="/transfer" className="font-semibold underline underline-offset-2">Add funds</Link></> : "This costs more than your buying power. Lower the amount or the number of cards."}</p>}
        </section>
      )}

      {(error || deskError) && <p role="alert" className="mt-4 text-[14px] text-down">{error || deskError}</p>}
      <StepBar onBack={step ? () => go(step - 1) : undefined}>
        {step < 2
          ? <button type="button" disabled={!filled} onClick={() => go(step + 1)} className={NEXT}>Continue</button>
          : <button type="button" disabled={busy || short || !copies || (personal && !only)} onClick={() => void send()} className={NEXT}>{busy ? "Making your card…" : `Pay ${usd(total / 100)}`}</button>}
      </StepBar>
    </Split>
  );
}

/** The vault behind a one-index card, when it can be paid for from a wallet. `usdc` is null until the wallet is open. */
function useCardVault(inside: string[], available: boolean, address: Address | null) {
  const [found, setFound] = useState<{ id: string; vault: VaultState; usdc: number | null } | null>(null);
  const id = chainCardsReady && available && inside.length === 1 ? inside[0] : null;
  useEffect(() => {
    if (!id) return;
    let live = true;
    (async () => {
      const vault = await vaultFor(id);
      if (!vault) return;
      const [state, usdc] = await Promise.all([readVault(vault), address ? usdcBalance(address) : null]);
      if (live) setFound({ id, vault: state, usdc });
    })().catch(() => {});
    return () => { live = false; };
  }, [id, address]);
  return found?.id === id ? found : null;
}

function PayWith({ checked, onChange, title, note, balance }: { checked: boolean; onChange: () => void; title: string; note: string; balance: string }) {
  return (
    <label className="flex min-h-14 cursor-pointer items-center gap-3 px-1 py-2.5 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-brand">
      <input type="radio" name="pay-with" checked={checked} onChange={onChange} className="sr-only" />
      <span aria-hidden className={`grid h-5 w-5 shrink-0 place-items-center rounded-full border-2 ${checked ? "border-brand" : "border-line"}`}>{checked && <span className="h-2.5 w-2.5 rounded-full bg-brand" />}</span>
      <span className="min-w-0 flex-1"><span className="block text-[15px] font-semibold">{title}</span><span className="block text-[13px] text-ink-3">{note}</span></span>
      <span className="num text-[15px]">{balance}</span>
    </label>
  );
}

function SentCard({ card }: { card: GiftCardView }) {
  const qr = useCardQr(card);
  const [back, setBack] = useState(true);
  return (
    <Split large preview={<button type="button" onClick={() => setBack((now) => !now)} aria-label="Turn the card over" className="block w-full"><GiftCard card={card} side={back ? "back" : "front"} qr={qr} /></button>}>
      <div className="lg:pt-16">
        <h2 className="text-[30px] font-semibold leading-tight tracking-[-0.03em]">{card.copies > 1 ? `${card.copies} cards, one link` : `${card.to || "Their"}${card.to ? "’s" : ""} card is ready`}</h2>
        <p className="mt-2 max-w-[44ch] text-[15px] text-ink-2">{card.only
          ? `Only ${card.only.label} can claim it, whoever else sees the link.${card.link ? "" : " It’s also waiting under Cards when they sign in."}`
          : card.copies > 1 ? "Anyone with the link can claim one, until they run out." : "Whoever opens the link first can claim it, so send it only to them."}</p>
        <div className="mt-6 grid gap-2.5 sm:max-w-[360px]">
          <CopyCardLink card={card} className="h-12 rounded-full bg-brand text-[15px] font-semibold text-white hover:bg-brand-deep" />
          <SaveCardButton card={card} qr={qr} className="h-12 rounded-full bg-tray text-[15px] font-semibold hover:bg-tray-hover disabled:text-ink-3" />
        </div>
        <Link href="/cards?tab=sent" className="mt-5 inline-flex min-h-11 items-center text-[14px] font-semibold text-ink-2 underline underline-offset-4 hover:text-ink">See your sent cards</Link>
      </div>
    </Split>
  );
}

/** The card on one side and what you can do to it on the other; on phones the card stays small above the form. */
function Split({ preview, large = false, children }: { preview: ReactNode; large?: boolean; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] lg:min-h-[calc(100svh-60px)] lg:grid-cols-[minmax(0,1fr)_minmax(0,560px)]">
      <div className="grid place-items-center overflow-clip bg-tray px-6 py-4 lg:py-10">
        <div className={`${large ? "w-[210px]" : "w-[116px]"} sm:w-[220px] lg:sticky lg:top-[100px] lg:w-[min(360px,80%)]`} style={{ filter: "drop-shadow(0 18px 30px rgb(0 0 0 / 0.2))" }}>{preview}</div>
      </div>
      <div className="px-4 pb-4 pt-5 sm:px-8 lg:border-l lg:border-line">{children}</div>
    </div>
  );
}

function Stepper({ label, disabled, onClick, children }: { label: string; disabled: boolean; onClick: () => void; children: string }) {
  return <button type="button" aria-label={label} disabled={disabled} onClick={onClick} className="grid h-12 w-12 place-items-center rounded-full bg-tray text-[20px] font-medium hover:bg-tray-hover disabled:text-ink-3">{children}</button>;
}

function Line({ k, v, strong }: { k: string; v: string; strong?: boolean }) {
  return <div className={`flex justify-between gap-4 py-3 ${strong ? "font-semibold" : ""}`}><dt className={strong ? "" : "text-ink-2"}>{k}</dt><dd>{v}</dd></div>;
}
