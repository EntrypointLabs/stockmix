/**
 * Remixing: a creator starts a new index from someone else's. A gated basket shows only its teaser holdings
 * (see `teaserCount`), so remixing one first takes a single unlock payment, sent in USDC from the remixer's wallet
 * to the source creator's linked wallet. Stockmix's wallet receives it for a sample, or while the creator has no
 * wallet linked. An unlock is kept per account per index.
 */
export const REMIX_UNLOCK_CENTS = 500;

/** The index a remix started from, shown as its attribution. */
export type RemixSource = { id: string; name: string; creator: string };
