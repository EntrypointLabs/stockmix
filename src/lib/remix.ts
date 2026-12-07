/**
 * Remixing: a creator starts a new index from someone else's. A gated basket shows only its teaser holdings
 * (see `teaserCount`), so remixing one first takes a single unlock payment. The source's creator receives all of
 * it; for a Mandate sample, which has no owner, nobody is credited. An unlock is kept per account per index.
 */
export const REMIX_UNLOCK_CENTS = 500;

/** The index a remix started from, shown as its attribution. */
export type RemixSource = { id: string; name: string; creator: string };
