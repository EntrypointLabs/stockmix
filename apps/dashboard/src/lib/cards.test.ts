import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => { process.env.MANDATE_DEMO_DB = ":memory:"; });

import { base64UrlToHex, hexToBase64Url } from "./base64url";
import { newCard, parseRecipient } from "./cards";
import { claimCard, createCard, listCards, markChecked, readCard, requireClaimable, saveChainCard, storedCard, takeBackCard, unconfirmedCards } from "./cards-db";
import { getAccount, linkWallet, publication, saveWalletChallenge, publishIndex, readDesk, signIn, updateIndexSettings } from "./desk-db";
import { safeNext } from "./next-path";
import snapshot from "./stocks.snapshot.json";
import type { Stock } from "./universe";

const stocks = snapshot as Stock[];
type User = ReturnType<typeof account>;
let count = 0;

function account() {
  const handle = `user_${++count}`;
  return getAccount(signIn({ email: `${handle}@example.com`, password: "password123", handle }))!;
}

const cash = (user: User) => Math.round(readDesk(user, stocks).usdc * 100);
const held = (user: User) => readDesk(user, stocks).held;

function publish(creator: User, feeBps: number) {
  return publishIndex(creator, publication.parse({
    name: `Basket ${randomUUID().slice(0, 8)}`, prompt: "Robotics", themes: ["robotics"],
    basket: { cash: 0.5, flags: [], holdings: [{ symbol: "NVDA", weight: 0.25, why: "x", shapedBy: "Cap" }, { symbol: "TSLA", weight: 0.25, why: "x", shapedBy: "Cap" }] },
    mandate: { maxWeight: 0.25, cashFloor: 0.05, autoTrim: true, maxAutoTrade: 0.1, feeBps },
  }), stocks);
}

function send(user: User, options: Record<string, unknown> = {}) {
  return createCard(user, newCard.parse({
    requestId: randomUUID(), indexIds: ["robots-at-work"], cents: 2500, copies: 1, design: "signal", feeCents: 0, ...options,
  }), stocks);
}

let sender: User;
let friend: User;
beforeEach(() => { sender = account(); friend = account(); });

describe("gift cards", () => {
  it("moves the exact amount from the sender into the claimer's index", () => {
    const card = send(sender, { message: "Congrats", details: [{ trait_type: "Occasion", value: "Graduation" }] });
    expect(cash(sender)).toBe(997_500);

    const claimed = claimCard(friend, card.code, stocks);
    expect(claimed.claim?.indexId).toBe("robots-at-work");
    expect(claimed.remaining).toBe(0);
    expect(held(friend)["robots-at-work"].cost).toBe(25);
    expect(cash(friend)).toBe(1_000_000);
    expect(readDesk(friend, stocks).orders[0]).toMatchObject({ amount: 25, fee: 0, gift: true });
    expect(listCards(friend, stocks).received[0]).toMatchObject({ message: "Congrats", details: [{ trait_type: "Occasion", value: "Graduation" }] });
  });

  it("pays for a retried request once", () => {
    const requestId = randomUUID();
    expect(send(sender, { requestId }).code).toBe(send(sender, { requestId }).code);
    expect(() => send(sender, { requestId, only: "friend@example.com" })).toThrow("other details");
    expect(() => send(sender, { requestId, cents: 1000 })).toThrow("other details");
    expect(cash(sender)).toBe(997_500);
  });

  it("gives each account one card per link, and stops when they run out", () => {
    const card = send(sender, { copies: 2 });
    claimCard(friend, card.code, stocks);
    expect(claimCard(friend, card.code, stocks).remaining).toBe(1);
    expect(held(friend)["robots-at-work"].cost).toBe(25);
    claimCard(account(), card.code, stocks);
    expect(() => claimCard(account(), card.code, stocks)).toThrow("Every card");
  });

  it("won't let the sender claim their own card", () => {
    const card = send(sender);
    expect(() => claimCard(sender, card.code, stocks)).toThrow("your own card");
  });

  it("gives every mystery card the same dollar value, from the indexes inside", () => {
    const inside = ["robots-at-work", "compute-stack", "quiet-giants"];
    const card = send(sender, { indexIds: inside, copies: 12 });
    const seen = new Set(Array.from({ length: 12 }, () => {
      const user = account();
      const { indexId } = claimCard(user, card.code, stocks).claim!;
      expect(inside).toContain(indexId);
      expect(held(user)[indexId].cost).toBe(25);
      return indexId;
    }));
    expect(seen.size).toBeGreaterThan(1);
  });

  it("returns only the unclaimed money when the sender takes a card back", () => {
    const card = send(sender, { copies: 3 });
    claimCard(friend, card.code, stocks);
    takeBackCard(sender, card.code, stocks);
    takeBackCard(sender, card.code, stocks);
    expect(cash(sender)).toBe(997_500);
    expect(() => claimCard(account(), card.code, stocks)).toThrow("took this card back");
    expect(() => takeBackCard(friend, card.code, stocks)).toThrow("Only the sender");
  });

  it("charges the sender the creator fee, and refunds it if the fee drops or the card is taken back", () => {
    const creator = account();
    const index = publish(creator, 200);
    expect(() => send(sender, { indexIds: [index.id] })).toThrow("fee changed");

    const card = send(sender, { indexIds: [index.id], copies: 3, feeCents: 50 });
    expect(cash(sender)).toBe(1_000_000 - 3 * 2550);
    claimCard(friend, card.code, stocks);
    expect(cash(creator)).toBe(1_000_050);

    updateIndexSettings(creator, index.id, { feeBps: 100 });
    claimCard(account(), card.code, stocks);
    expect(cash(creator)).toBe(1_000_075);
    takeBackCard(sender, card.code, stocks);
    expect(cash(sender)).toBe(1_000_000 - 2 * 2500 - 75);
  });

  it("refuses a card the sender can't pay for", () => {
    expect(() => send(sender, { cents: 100_000, copies: 11 })).toThrow("buying power");
    expect(cash(sender)).toBe(1_000_000);
  });

  it("shows a gated index's teaser, never its full basket", () => {
    const [face] = readCard(send(sender, { indexIds: ["broad-tech"] }).code, null, stocks).faces;
    expect(face.stocks.length).toBeLessThanOrEqual(2);
  });

  it("can be the page sign-in returns to", () => {
    expect(safeNext("/c/AbCd-fGh_jKl1234")).toBe("/c/AbCd-fGh_jKl1234");
    expect(safeNext("/cards/new?index=x")).toBe("/cards/new?index=x");
    for (const path of ["/feed", "/feed?tab=all", "/u/ada_1"]) expect(safeNext(path)).toBe(path);
    for (const path of ["//evil.example", "/u//evil.example", "/feedback"]) expect(safeNext(path)).toBe("/portfolio");
  });
});

describe("cards for one person", () => {
  const wallet = `0x${"a1".repeat(20)}`;
  const own = (user: User) => ({ emails: [user.email], wallets: [] });

  it("reads what a sender types", () => {
    expect(parseRecipient(" Ada@Example.com ")).toEqual({ email: "ada@example.com" });
    expect(parseRecipient(wallet.toUpperCase().replace("0X", "0x"))).toEqual({ wallet });
    for (const text of ["", "ada", "0x123", "@ada"]) expect(parseRecipient(text)).toBeNull();
  });

  it("lets only the named email claim, and hides the message from anyone else with the link", () => {
    const card = send(sender, { only: friend.email.toUpperCase(), message: "Private", details: [{ trait_type: "Seat", value: "12A" }] });
    expect(card.only).toEqual({ kind: "email", label: friend.email, yours: false });

    const finder = account();
    const seen = readCard(card.code, finder, stocks, own(finder));
    expect(seen).toMatchObject({ message: "", details: [], only: { yours: false } });
    expect(JSON.stringify(seen)).not.toContain(friend.email);
    expect(() => claimCard(finder, card.code, stocks, own(finder))).toThrow(/is for u•••@example.com/);
    // An email that Privy hasn't confirmed proves nothing, even on the right account.
    expect(() => claimCard(friend, card.code, stocks)).toThrow(/is for/);

    expect(listCards(friend, stocks, own(friend)).waiting).toMatchObject([{ code: card.code, message: "Private" }]);
    expect(listCards(finder, stocks, own(finder)).waiting).toEqual([]);
    expect(claimCard(friend, card.code, stocks, own(friend)).claim?.indexId).toBe("robots-at-work");
    expect(listCards(friend, stocks, own(friend)).waiting).toEqual([]);
  });

  it("lets only an account that linked the named wallet claim", () => {
    const card = send(sender, { only: wallet });
    expect(readCard(card.code, friend, stocks).only).toEqual({ kind: "wallet", label: "0xa1a1…a1a1", yours: false });
    expect(() => claimCard(friend, card.code, stocks)).toThrow(/wallet 0xa1a1…a1a1/);
    saveWalletChallenge(friend, wallet as `0x${string}`, "challenge", Date.now() + 1000);
    linkWallet(friend, wallet as `0x${string}`, "challenge", []);
    expect(readCard(card.code, friend, stocks).only).toMatchObject({ yours: true, wallet });
    expect(listCards(friend, stocks).waiting).toHaveLength(1);
    expect(claimCard(friend, card.code, stocks).claim).not.toBeNull();
  });

  it("can't be sent to one person and several at once", () => {
    expect(() => send(sender, { only: friend.email, copies: 2 })).toThrow();
  });
});

describe("cards held on Base", () => {
  let next = 0;
  it("takes turns checking payments that were never confirmed", () => {
    const codes = Array.from({ length: 6 }, () => onchain().code);
    const first = unconfirmedCards(sender);
    expect([...first].sort()).toEqual([...codes].sort());
    markChecked(first.slice(0, 5));
    expect(unconfirmedCards(sender)[0]).toBe(first[5]);
  });

  const onchain = (options: Record<string, unknown> = {}) => send(sender, { link: `0x${String(++next).padStart(40, "0")}`, ...options });

  it("take nothing from the ledger and stay hidden until the payment is confirmed", () => {
    const card = onchain();
    expect(cash(sender)).toBe(1_000_000);
    expect(() => readCard(card.code, friend, stocks)).toThrow(/doesn’t exist/);
    expect(listCards(sender, stocks).sent).toEqual([]);

    // The amount shown is what the contract says was paid, not what the browser asked for.
    saveChainCard(card.code, { state: "ready", cents: 1000, recipient: "0x0" });
    expect(readCard(card.code, friend, stocks)).toMatchObject({ cents: 1000, remaining: 1, closed: false });
    expect(listCards(sender, stocks).sent).toHaveLength(1);
  });

  it("can't be claimed or taken back through the ledger", () => {
    const card = onchain();
    saveChainCard(card.code, { state: "ready", cents: 2500, recipient: "0x0" });
    expect(() => claimCard(friend, card.code, stocks)).toThrow(/full link/);
    expect(() => takeBackCard(sender, card.code, stocks)).toThrow(/wallet that paid/);
    expect(cash(sender)).toBe(1_000_000);
    expect(held(friend)).toEqual({});
  });

  it("refuse the sender and the wrong person before anything is signed", () => {
    const card = onchain({ only: friend.email });
    saveChainCard(card.code, { state: "ready", cents: 2500, recipient: "0x0" });
    const nobody = { emails: [], wallets: [] };
    expect(() => requireClaimable(storedCard(card.code), sender, nobody)).toThrow(/your own card/);
    expect(() => requireClaimable(storedCard(card.code), friend, nobody)).toThrow(/is for/);
    expect(() => requireClaimable(storedCard(card.code), friend, { emails: [friend.email], wallets: [] })).not.toThrow();
  });

  it("show as received once claimed", () => {
    const card = onchain();
    saveChainCard(card.code, { state: "claimed", cents: 2500, recipient: "0x0" }, friend.id);
    expect(listCards(friend, stocks).received).toMatchObject([{ code: card.code, claim: { indexId: "robots-at-work" } }]);
    expect(() => requireClaimable(storedCard(card.code), account(), { emails: [], wallets: [] })).toThrow(/claimed/);
  });

  it("carry their key in a short link", () => {
    const key = `0x${"f0e1d2c3".repeat(8)}` as const;
    expect(hexToBase64Url(key)).toHaveLength(43);
    expect(base64UrlToHex(hexToBase64Url(key))).toBe(key);
    expect(base64UrlToHex("short")).toBeNull();
  });
});
