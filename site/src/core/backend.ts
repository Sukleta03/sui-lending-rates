/**
 * The collector's own code that the pages share with it: the loop arithmetic, the shape of the
 * data files, history, trust scores. Nothing is copied, so pages and files cannot drift apart.
 * This is the one file that knows where the collector's code is.
 */
export * from '../../../src/site/loops.ts';
export * from '../../../src/site/pool-rates.ts';
export { closeSwapCostOf, swapCostAt, swapLimitOf, type CloseCost } from '../../../src/site/swap-costs.ts';
export * from '../../../src/site/history.ts';
export * from '../../../src/site/amount.ts';
export * from '../../../src/site/thresholds.ts';
export * from '../../../src/site/format.ts';
export * from '../../../src/site/today.ts';
export * from '../../../src/site/series.ts';
export { FREE_FULL, incidentCoveredText, incidentLossText, incidentsWithinWindow, levelOf, namedFirmsOf, pointsText, TRUST_LEVELS, TRUST_MAX, trustScoreOf, UNNAMED_FIRM, unnamedReportsText, type TrustFactor, type TrustLoss, type TrustScore } from '../../../src/site/trust.ts';
export { CHANGE_KINDS } from '../../../src/profiles/change-kinds.ts';
export { PROFILE_SOURCES } from '../../../src/profiles/sources.ts';
export type * from '../../../src/site/types.ts';
export type * from '../../../src/profiles/types.ts';
