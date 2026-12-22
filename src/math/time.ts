export const DAY_MS = 24 * 60 * 60 * 1000;

/** Yearly rates count a year of 365 days, as the protocols do. */
export const SECONDS_PER_YEAR = 365 * 24 * 60 * 60;
export const MS_PER_YEAR = 365 * DAY_MS;

/** A price older than this is not used for dollar totals or for valuing rewards. */
export const MAX_PRICE_AGE_MS = DAY_MS;
