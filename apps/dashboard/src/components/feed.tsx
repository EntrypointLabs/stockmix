"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useMarket } from "@/lib/market";
import type { Feed as FeedData } from "@/lib/social";
import { useStore } from "@/lib/store";
import type { Stock } from "@/lib/universe";
import { useFeed } from "@/lib/use-feed";
import { useNow } from "@/lib/use-now";
import { PostCard, PostDetail, PostListItem, type FeedRow } from "./feed-post";
import { Face, FollowButton, PersonLink } from "./person";
import { FEED_GRID, FeedSkeleton, PostsSkeleton } from "./skeletons";
import { EmptyIcons, EmptyState, GREY_PILL, PRIMARY_PILL, Tabs } from "./ui";

type Tab = "following" | "all";

export function Feed({ stocks, startTab }: { stocks: Stock[]; startTab?: Tab }) {
  const ready = useStore((s) => s.ready);
  const follows = useStore((s) => s.following.length > 0);
  const transact = useStore((s) => s.transact);
  const market = useMarket(stocks);
  const now = useNow();
  const [picked, setPicked] = useState<Tab | undefined>(startTab);
  const [chosen, setChosen] = useState("");
  // The opening tab is settled once, so following someone here doesn't pull the list out from under the reader.
  const [opening, setOpening] = useState<Tab>();
  if (ready && !opening) setOpening(follows ? "following" : "all");
  const tab = picked ?? opening;
  const { feed, failed, loadingMore, reload, refresh, loadMore, drop } = useFeed(tab ? `scope=${tab}` : null);
  const rows = useFeedRows(feed);
  const selected = rows.find(({ post }) => post.id === chosen) ?? rows[0];

  const newest = tab === "following" && feed?.posts.some((post) => post.fresh) ? feed.posts[0].at : null;
  useEffect(() => {
    if (newest) void transact({ action: "feed-seen", at: newest }).catch(() => {});
  }, [newest, transact]);

  if (!ready || !tab) return <FeedSkeleton />;
  return (
    <div className={rows.length || !feed ? FEED_GRID : ""}>
      <section aria-label="Feed" className="min-w-0 border-line lg:border-r">
        <Tabs tabs={[{ value: "following", label: "Following" }, { value: "all", label: "Everyone" }]} value={tab} onChange={setPicked} label="Feed"
          className="px-4 pt-3 lg:sticky lg:top-[60px] lg:z-10 lg:bg-paper" />
        {failed && !feed ? (
          <EmptyState icon={EmptyIcons.users} title="The feed didn’t load" body="Check your connection, then try again."
            action={<button type="button" onClick={reload} className={GREY_PILL}>Try again</button>} className="py-16" />
        ) : !feed ? <PostsSkeleton /> : !rows.length ? (
          tab === "all" ? (
            <EmptyState icon={EmptyIcons.users} title="Be the first to post" className="py-16"
              body="Buy an index, then share why. Your post shows up here for everyone."
              action={<Link href="/explore" className={PRIMARY_PILL}>Browse markets</Link>} />
          ) : (
            <div className="mx-auto max-w-[480px]">
              <EmptyState icon={EmptyIcons.users} title={follows ? "Nothing from them yet" : "Follow people to fill this feed"} className="pt-16"
                body="Their new indexes and shared trades show up here."
                action={feed.suggestions.length ? undefined : <button type="button" onClick={() => setPicked("all")} className={PRIMARY_PILL}>See everyone</button>} />
              <People people={feed.suggestions} onFollow={reload} />
            </div>
          )
        ) : (
          <>
            <ol className="divide-y divide-line">
              {rows.map((row) => (
                <li key={row.post.id}>
                  <PostCard row={row} market={market} now={now} onRemoved={() => drop(row.post.id)} onCopied={refresh} className="mx-auto max-w-[600px] px-4 py-5 lg:hidden" />
                  <div className="hidden lg:block">
                    <PostListItem row={row} market={market} now={now} selected={row === selected} onSelect={() => setChosen(row.post.id)} />
                  </div>
                </li>
              ))}
            </ol>
            {loadingMore && <div className="border-t border-line"><PostsSkeleton rows={3} /></div>}
            {feed.next && (
              <div className="flex justify-center border-t border-line py-6">
                <button type="button" disabled={loadingMore} onClick={loadMore} className={`${GREY_PILL} disabled:opacity-50`}>Show more</button>
              </div>
            )}
          </>
        )}
      </section>
      {selected && (
        <aside aria-label="Selected post" className="hidden lg:sticky lg:top-[60px] lg:block lg:h-[calc(100dvh-60px)] lg:overflow-y-auto">
          <PostDetail row={selected} others={rows.filter((row) => row !== selected && row.post.indexId === selected.post.indexId)}
            market={market} now={now} onRemoved={() => drop(selected.post.id)} onCopied={refresh} />
        </aside>
      )}
    </div>
  );
}

/** Joins posts to their indexes, leaving out any the reader's desk doesn't have. */
export function useFeedRows(feed: FeedData | null): FeedRow[] {
  const indexes = useStore((s) => s.indexes);
  return (feed?.posts ?? []).flatMap((post) => {
    const index = indexes.find((item) => item.id === post.indexId);
    return index ? [{ post, index, photo: feed?.photos[post.handle] }] : [];
  });
}

function People({ people, onFollow }: { people: FeedData["suggestions"]; onFollow: () => void }) {
  if (!people.length) return null;
  return (
    <ul aria-label="People to follow" className="grid gap-4 px-4 pb-10">
      {people.map((person) => (
        <li key={person.handle} className="flex items-center gap-3">
          <Face handle={person.handle} photo={person.avatar} size={40} />
          <div className="min-w-0 flex-1">
            <PersonLink handle={person.handle} className="block truncate text-[15px]" />
            <p className="num text-[13px] text-ink-3">{person.indexes
              ? `${person.indexes} ${person.indexes === 1 ? "index" : "indexes"}`
              : person.followers ? `${person.followers.toLocaleString()} ${person.followers === 1 ? "follower" : "followers"}` : "Shares trades"}</p>
          </div>
          <FollowButton handle={person.handle} next="/feed" onChange={onFollow} />
        </li>
      ))}
    </ul>
  );
}
