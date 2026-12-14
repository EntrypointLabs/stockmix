import { z } from "zod";

export const NOTE_LENGTH = 240;
/** A trade can be shared only while it is recent, so nobody posts an old winner as if it were new. */
export const SHARE_WINDOW_MS = 86_400_000;

export const handleSchema = z.string().trim().toLowerCase().regex(/^[a-z0-9_]{3,30}$/);
export const noteSchema = z.string().trim().max(NOTE_LENGTH);
export const feedQuery = z.object({
  scope: z.enum(["all", "following"]).default("all"),
  handle: handleSchema.optional(),
  /** Leaves out newly published indexes. */
  only: z.literal("trades").optional(),
  before: z.string().regex(/^\d{1,15}_[\w-]{1,160}$/).optional(),
});

export type FeedPost = {
  id: string;
  kind: "publish" | "buy" | "sell";
  handle: string;
  indexId: string;
  note: string;
  /** Price per unit when this happened, for showing the change since. */
  price: number;
  at: number;
  /** How many other accounts bought through this post. */
  copies: number;
  /** Posted by someone the reader follows since they last looked. */
  fresh: boolean;
};

export type Person = { handle: string; avatar: string | null; followers: number };

export type Feed = {
  posts: FeedPost[];
  /** Photos of the people in `posts`, by username. */
  photos: Record<string, string>;
  /** Pass as `before` to read the next page; null on the last one. */
  next: string | null;
  suggestions: (Person & { indexes: number })[];
  /** The person asked for by `handle`. */
  person: Person | null;
};
