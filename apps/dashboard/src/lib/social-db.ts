import { randomUUID } from "node:crypto";
import type { z } from "zod";
import { atomic, db, DeskError, type UserRow } from "./desk-db";
import { SHARE_WINDOW_MS, type Feed, type FeedPost, type feedQuery, type Person } from "./social";

const PAGE = 20;

function accountByHandle(handle: string) {
  const row = db().prepare("SELECT id FROM accounts WHERE handle = ?").get(handle);
  return row ? String(row.id) : null;
}

export function setFollow(user: UserRow, handle: string, follow: boolean, now = Date.now()) {
  const target = accountByHandle(handle);
  if (!target) throw new DeskError("That person isn’t on Stockmix any more.", 404);
  if (target === user.id) throw new DeskError("You can’t follow yourself.");
  if (follow) db().prepare("INSERT OR IGNORE INTO follows VALUES (?, ?, ?)").run(user.id, target, now);
  else db().prepare("DELETE FROM follows WHERE follower_id = ? AND followed_id = ?").run(user.id, target);
}

/** Marks everything up to `at` as seen, which clears the alert on the Feed tab. */
export function markFeedSeen(user: UserRow, at: number, now = Date.now()) {
  db().prepare("INSERT INTO feed_seen VALUES (?, ?) ON CONFLICT(account_id) DO UPDATE SET at = max(at, excluded.at)")
    .run(user.id, Math.min(at, now));
}

/** Shares one of the account's own recent trades. Sharing it again changes the note. */
export function sharePost(user: UserRow, orderId: string, note: string, now = Date.now()) {
  atomic(() => {
    const order = db().prepare(`SELECT o.*, EXISTS(SELECT 1 FROM card_claims c WHERE c.order_id = o.id) AS gift
      FROM orders o WHERE o.id = ? AND o.account_id = ?`).get(orderId, user.id);
    if (!order) throw new DeskError("That order isn’t on your account.", 404);
    if (order.gift) throw new DeskError("Only trades you made can be shared.");
    if (now - Number(order.at) > SHARE_WINDOW_MS) throw new DeskError("You can share a trade for a day after you make it.", 409);
    db().prepare(`INSERT INTO posts VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(order_id) DO UPDATE SET note = excluded.note`)
      .run(randomUUID(), user.id, String(order.index_id), orderId, String(order.side), note, Number(order.price), now);
  });
}

export function removePost(user: UserRow, id: string) {
  atomic(() => {
    const removed = db().prepare("DELETE FROM posts WHERE id = ? AND account_id = ?").run(id, user.id);
    if (!removed.changes) throw new DeskError("That post isn’t yours to remove.", 404);
    db().prepare("DELETE FROM copies WHERE post_id = ?").run(id);
  });
}

/** Credits a post with a buy made through it. The buy stands on its own if the post is gone or doesn't match. */
export function recordCopy(user: UserRow, orderId: string, postId: string) {
  db().prepare(`
    INSERT OR IGNORE INTO copies SELECT o.id, e.id FROM orders o JOIN feed_events e ON e.index_id = o.index_id
    WHERE o.id = ?1 AND o.account_id = ?2 AND o.side = 'buy' AND e.id = ?3 AND e.kind <> 'sell' AND e.account_id <> ?2
  `).run(orderId, user.id, postId);
}

const FOLLOWERS = "(SELECT COUNT(*) FROM follows f WHERE f.followed_id = a.id)";

const asPerson = (row: Record<string, unknown>): Person => ({
  handle: String(row.handle), avatar: row.avatar ? String(row.avatar) : null, followers: Number(row.followers),
});

export function readFeed(user: UserRow | null, query: z.infer<typeof feedQuery>): Feed {
  const connection = db();
  const me = user?.id ?? "";
  const target = query.handle ? accountByHandle(query.handle) : null;
  const [, at = "", id = ""] = query.before?.match(/^(\d+)_(.+)$/) ?? [];
  const rows = query.handle && !target ? [] : connection.prepare(`
    SELECT e.*, a.handle, p.avatar,
      (SELECT COUNT(DISTINCT o.account_id) FROM copies c JOIN orders o ON o.id = c.order_id WHERE c.post_id = e.id) AS copies,
      f.at IS NOT NULL AND e.at > max(f.at, COALESCE((SELECT at FROM feed_seen WHERE account_id = ?1), 0)) AS fresh
    FROM feed_events e JOIN accounts a ON a.id = e.account_id
    LEFT JOIN profiles p ON p.account_id = a.id
    LEFT JOIN follows f ON f.follower_id = ?1 AND f.followed_id = e.account_id
    WHERE (e.at < ?2 OR (e.at = ?2 AND e.id > ?7)) AND (?3 = '' OR e.account_id = ?3) AND (?4 = 0 OR f.at IS NOT NULL) AND (?6 = 0 OR e.kind <> 'publish')
    ORDER BY e.at DESC, e.id LIMIT ?5
  `).all(me, at ? Number(at) : Number.MAX_SAFE_INTEGER, target ?? "", query.scope === "following" ? 1 : 0, PAGE + 1, query.only ? 1 : 0, id);
  const page = rows.slice(0, PAGE);
  const first = !query.before;

  const posts = page.map((row): FeedPost => ({
    id: String(row.id), kind: row.kind === "publish" ? "publish" : row.kind === "sell" ? "sell" : "buy",
    handle: String(row.handle), indexId: String(row.index_id), note: String(row.note ?? ""),
    price: Number(row.price), at: Number(row.at), copies: Number(row.copies), fresh: Boolean(row.fresh),
  }));
  const person = target && connection.prepare(`
    SELECT a.handle, p.avatar, ${FOLLOWERS} AS followers FROM accounts a LEFT JOIN profiles p ON p.account_id = a.id WHERE a.id = ?
  `).get(target);
  const suggestions = !first || query.handle ? [] : connection.prepare(`
    SELECT a.handle, p.avatar, ${FOLLOWERS} AS followers,
      (SELECT COUNT(*) FROM indexes i WHERE i.owner_id = a.id) AS indexes
    FROM accounts a LEFT JOIN profiles p ON p.account_id = a.id
    WHERE a.id <> ?1 AND a.id IN (SELECT account_id FROM feed_events)
      AND a.id NOT IN (SELECT followed_id FROM follows WHERE follower_id = ?1)
    ORDER BY followers DESC, indexes DESC, a.handle LIMIT 5
  `).all(me).map((row) => ({ ...asPerson(row), indexes: Number(row.indexes) }));

  return {
    posts, suggestions, person: person ? asPerson(person) : null,
    photos: Object.fromEntries(page.filter((row) => row.avatar).map((row) => [String(row.handle), String(row.avatar)])),
    next: rows.length > PAGE ? `${posts[posts.length - 1].at}_${posts[posts.length - 1].id}` : null,
  };
}
