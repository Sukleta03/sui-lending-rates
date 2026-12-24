/** Limits the site holds pools and rates to. No imports: the pages use them in the browser too. */

/** A pool smaller than this is not worth sending a visitor to. */
export const MIN_SUPPLIED_USD = 250_000;
/** A pool with less room than this is full for practical purposes. */
export const MIN_ROOM_USD = 1_000;
/** A part of a vault's money smaller than this share of it is not listed. */
export const MIN_LISTED_SHARE = 0.0005;
/**
 * Own money, in dollars, the loops are listed at: every list, headline and figure of a loop is
 * worked out for this much unless it names another amount.
 */
export const LISTED_LOOP_USD = 1_000;
/** A loop's size stops where closing it costs this much more of own money than closing a small one. */
export const MAX_EXIT_COST = 0.01;
/** Swaps without a quote right now are counted at a typical cost: 0.05% of the dollars swapped. */
export const UNQUOTED_SWAP_COST = 0.0005;
/** A position is never opened closer than this to the most the app lets one borrow. */
export const SHARE_OF_OPEN_LTV = 0.98;
/** The smallest yearly rate the site prints as non-zero: anything less reads as 0.00%. */
export const SMALLEST_SHOWN_APR = 0.00005;
