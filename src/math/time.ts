export const DAY_MS = 24 * 60 * 60 * 1000;

/** Yearly rates count a year of 365 days, as the protocols do. */
export const SECONDS_PER_YEAR = 365 * 24 * 60 * 60;
export const MS_PER_YEAR = 365 * DAY_MS;

/** A price older than this is not used for dollar totals or for valuing rewards. */
export const MAX_PRICE_AGE_MS = DAY_MS;
/**
 * Oldest the price of a coin that grows slowly in its base (a staking token in SUI, a yield dollar)
 * may be: a few percent a year change it by less than 0.2% in a week.
 */
export const MAX_SLOW_PRICE_AGE_MS = 7 * DAY_MS;
