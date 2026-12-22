/** Suilend mainnet registry: a table of every lending market the protocol has created. */
export const SUILEND_REGISTRY_ID = '0x64faff8d91a56c4f55debbb44767b009ee744a70bc2cc8e3bbd2718c92f85931';

/** The main market's short name, the tail of its marker type (`…::suilend::MAIN_POOL`). */
export const SUILEND_MAIN_MARKET_LABEL = 'MAIN_POOL';

/**
 * Share of a position's weighted borrowed value one liquidation may repay (`CLOSE_FACTOR_PCT`,
 * used by `obligation::liquidate`; small debts are repaid whole).
 */
export const SUILEND_CLOSE_FACTOR = 0.2;
