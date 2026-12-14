import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => { process.env.MANDATE_DEMO_DB = ":memory:"; });

import { getAccount, placeOrder, publication, publishIndex, readDesk, renameAccount, signIn } from "./desk-db";
import { feedQuery, SHARE_WINDOW_MS } from "./social";
import { markFeedSeen, readFeed, recordCopy, removePost, setFollow, sharePost } from "./social-db";
import snapshot from "./stocks.snapshot.json";
import type { Stock } from "./universe";

const stocks = snapshot as Stock[];
type User = ReturnType<typeof account>;
let count = 0;

function account() {
  const handle = `user_${++count}`;
  return getAccount(signIn({ email: `${handle}@example.com`, password: "password123", handle }))!;
}

function publish(creator: User, description?: string) {
  return publishIndex(creator, publication.parse({
    name: `Basket ${randomUUID().slice(0, 8)}`, prompt: "My private thinking", themes: [], description,
    basket: { cash: 0.5, flags: [], holdings: [{ symbol: "NVDA", weight: 0.25, why: "x", shapedBy: "x" }, { symbol: "TSLA", weight: 0.25, why: "x", shapedBy: "x" }] },
    mandate: { maxWeight: 0.25, cashFloor: 0.05, autoTrim: true, maxAutoTrade: 0.1, feeBps: 0 },
  }), stocks);
}

function buy(user: User, indexId: string, now = Date.now()) {
  const id = randomUUID();
  const index = readDesk(user, stocks).indexes.find((item) => item.id === indexId)!;
  const quote = index.locked?.nav ?? 100;
  return placeOrder(user, { orderId: id, indexId, side: "buy", cents: 2500, quote }, stocks, now);
}

const feed = (user: User | null, query: Record<string, unknown> = {}) => readFeed(user, feedQuery.parse(query));
const by = (user: User) => feed(user, { handle: user.handle }).posts;

let creator: User;
let trader: User;
let reader: User;
beforeEach(() => { creator = account(); trader = account(); reader = account(); });

describe("the feed", () => {
  it("shows a new index, without the creator's private prompt", () => {
    const index = publish(creator, "Chips and cars");
    const [post] = by(creator);
    expect(post).toMatchObject({ kind: "publish", indexId: index.id, note: "Chips and cars", price: 100 });
    publish(trader);
    expect(JSON.stringify(feed(null))).not.toContain("My private thinking");
  });

  it("can leave out new indexes, so they don't push older trades off a page", () => {
    sharePost(trader, buy(trader, publish(creator).id).id, "First");
    for (let i = 0; i < 25; i++) publish(trader);
    expect(feed(null, { handle: trader.handle, only: "trades" })).toMatchObject({ posts: [{ note: "First" }], next: null });
  });

  it("shows a trade only after its owner shares it, and never the amount", () => {
    const order = buy(trader, publish(creator).id);
    expect(by(trader)).toEqual([]);
    sharePost(trader, order.id, "Chips are cheap");
    const [post] = by(trader);
    expect(post).toMatchObject({ kind: "buy", note: "Chips are cheap" });
    expect(Object.keys(post).sort()).toEqual(["at", "copies", "fresh", "handle", "id", "indexId", "kind", "note", "price"]);
  });

  it("refuses other people's orders and old ones", () => {
    const index = publish(creator);
    const order = buy(trader, index.id);
    expect(() => sharePost(reader, order.id, "Mine")).toThrow("isn’t on your account");
    expect(() => sharePost(trader, order.id, "Late", order.at + SHARE_WINDOW_MS + 1)).toThrow("for a day");
  });

  it("edits the note when a trade is shared twice, and lets only the author remove it", () => {
    const order = buy(trader, publish(creator).id);
    sharePost(trader, order.id, "First");
    sharePost(trader, order.id, "Second");
    expect(by(trader).map((post) => post.note)).toEqual(["Second"]);
    const [{ id }] = by(trader);
    expect(() => removePost(reader, id)).toThrow("isn’t yours");
    removePost(trader, id);
    expect(by(trader)).toEqual([]);
  });

  it("pages without repeating a post", () => {
    const index = publish(creator);
    const start = Date.now();
    for (let i = 0; i < 25; i++) sharePost(trader, buy(trader, index.id, start + i).id, String(i), start + i);
    const first = feed(null, { handle: trader.handle });
    const second = feed(null, { handle: trader.handle, before: first.next });
    expect(first.posts).toHaveLength(20);
    expect(new Set([...first.posts, ...second.posts].map((post) => post.note)).size).toBe(25);
    expect(second.next).toBeNull();
  });

  it("keeps every post when several share a moment across pages", () => {
    const index = publish(creator);
    const now = Date.now();
    for (let i = 0; i < 25; i++) sharePost(trader, buy(trader, index.id, now).id, String(i), now);
    const first = feed(null, { handle: trader.handle });
    const second = feed(null, { handle: trader.handle, before: first.next });
    expect([first.posts.length, second.posts.length]).toEqual([20, 5]);
    expect(new Set([...first.posts, ...second.posts].map((post) => post.note)).size).toBe(25);
  });
});

describe("following", () => {
  it("alerts on posts made after the follow, until they are seen", () => {
    const old = Date.now();
    publish(creator);
    setFollow(reader, creator.handle, true, old + 1000);
    expect(readDesk(reader, stocks)).toMatchObject({ following: [creator.handle], feedUnseen: 0 });

    const order = buy(creator, publish(trader).id);
    sharePost(creator, order.id, "New", old + 2000);
    expect(readDesk(reader, stocks).feedUnseen).toBe(1);
    expect(feed(reader, { scope: "following" }).posts.map((post) => post.fresh)).toEqual([true, false]);

    markFeedSeen(reader, old + 2000, old + 3000);
    expect(readDesk(reader, stocks).feedUnseen).toBe(0);
    setFollow(reader, creator.handle, false);
    expect(feed(reader, { scope: "following" }).posts).toEqual([]);
  });

  it("survives a username change, and can't be aimed at yourself", () => {
    setFollow(reader, creator.handle, true);
    renameAccount(creator, `renamed_${count}`);
    expect(readDesk(reader, stocks).following).toEqual([`renamed_${count}`]);
    expect(() => setFollow(reader, reader.handle, true)).toThrow("yourself");
    expect(() => setFollow(reader, "nobody_here", true)).toThrow("any more");
  });
});

describe("copying", () => {
  it("counts each person once, and never the author", () => {
    const index = publish(creator);
    const other = publish(creator);
    const post = `index-${index.id}`;
    recordCopy(reader, buy(reader, index.id).id, post);
    recordCopy(reader, buy(reader, index.id).id, post);
    recordCopy(creator, buy(creator, index.id).id, post);
    recordCopy(trader, buy(trader, other.id).id, post);
    expect(by(creator).find((item) => item.id === post)?.copies).toBe(1);
  });
});
