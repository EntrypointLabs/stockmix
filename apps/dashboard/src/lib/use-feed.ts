import { useCallback, useEffect, useRef, useState } from "react";
import type { Feed } from "./social";

/** Loads a feed and its further pages. A reply to an older request is dropped once the query has changed. */
export function useFeed(query: string | null) {
  const [loaded, setLoaded] = useState<{ query: string; feed: Feed } | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [more, setMore] = useState(false);
  const request = useRef(0);
  const paged = useRef(false);

  const load = useCallback(async (target: string, after?: Feed) => {
    const id = ++request.current;
    setFailed(null); setMore(Boolean(after));
    paged.current = Boolean(after);
    try {
      const response = await fetch(`/api/feed?${target}${after?.next ? `&before=${encodeURIComponent(after.next)}` : ""}`, { cache: "no-store" });
      if (!response.ok) throw new Error();
      const page = await response.json() as Feed;
      if (id !== request.current) return;
      setLoaded({ query: target, feed: after
        ? { ...after, posts: [...after.posts, ...page.posts], photos: { ...after.photos, ...page.photos }, next: page.next }
        : page });
    } catch { if (id === request.current) setFailed(target); }
    finally { if (id === request.current) setMore(false); }
  }, []);

  useEffect(() => {
    if (query === null) return;
    const run = () => void load(query);
    const first = setTimeout(run);
    // Coming back to the tab refreshes the top of the feed, but not under someone who has read further down.
    const onFocus = () => { if (!paged.current) run(); };
    window.addEventListener("focus", onFocus);
    return () => { clearTimeout(first); window.removeEventListener("focus", onFocus); };
  }, [query, load]);

  const feed = loaded && loaded.query === query ? loaded.feed : null;
  return {
    feed, failed: failed !== null && failed === query, loadingMore: more,
    /** Re-reads the top of the feed unless further pages are open. */
    refresh: () => { if (query !== null && !paged.current) void load(query); },
    reload: () => { if (query !== null) void load(query); },
    loadMore: () => { if (query !== null && feed?.next) void load(query, feed); },
    drop: (id: string) => setLoaded((now) => now && { ...now, feed: { ...now.feed, posts: now.feed.posts.filter((post) => post.id !== id) } }),
  };
}
