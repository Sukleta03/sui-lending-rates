/** Scallop's single lending market (shared object). */
export const SCALLOP_MARKET_ID = '0xa757975255146dc9686aa823b7838b507f315d704f428cbadad2f4ea061939d9';

/** Scallop's oracle: a table of the last price each coin was used at. */
export const SCALLOP_X_ORACLE_ID = '0x93d5bf0936b71eb27255941e532fac33b5a5c7759e377b4923af0a1359ad494f';

/** Scale of Move `FixedPoint32` values: the stored integer is the number times 2^32. */
export const FP32_SCALE = 2 ** 32;

/** Oracle prices are USD times 10^9. */
export const SCALLOP_PRICE_DECIMALS = 9;

/**
 * Package of the spools: supply-side reward programs for market coins (deposit receipts) staked
 * in them, each paired with the rewards pool it pays from. Both are found by their type
 * (`spool::Spool`, `rewards_pool::RewardsPool<Reward>`), so a spool added later is seen without
 * a change here. The id is the package that first defined the types, which upgrades keep.
 */
export const SCALLOP_SPOOL_PACKAGE = '0xe87f1b2d498106a2c61421cec75b7b5c5e348512b0dc263949a0e7a3c256571a';

/**
 * Borrow incentive program: one pool per debt coin, each paying one or more reward coins to
 * obligations locked in the program. From `scallop-io/borrow-incentive-interface`
 * publish-result.mainnet.json.
 */
export const SCALLOP_INCENTIVE_POOLS_ID = '0x6547e143d406b5ccd5f46aae482497de279cc1a68c406f701df70a05f9212ab4';
export const SCALLOP_INCENTIVE_CONFIG_ID = '0xdf5d04b4691cc67e82fd4db8394d89ff44823a9de29716c924f74bb4f11cc1f7';

/** Borrow-incentive base weights are parts of 10^12 (10^12 = 100%). */
export const SCALLOP_INCENTIVE_WEIGHT_SCALE = 1_000_000_000_000;

/**
 * Package of Scallop's sCoins: plain coins minted one for one against a market coin (the deposit
 * receipt). Rewards are often paid in them. Each has a `s_coin_converter::SCoinTreasury<SCoin, Coin>`
 * whose type names its coin, so the pairs are read from the chain. One sCoin is worth one market
 * coin.
 */
export const SCALLOP_SCOIN_PACKAGE = '0x80ca577876dec91ae6d22090e56c39bc60dce9086ab0729930c6900bc4162b4c';

/** The name of Scallop's single market. */
export const SCALLOP_MAIN_MARKET_LABEL = 'MAIN';

/**
 * Share of a position's debt value one liquidation may repay, a constant of
 * `liquidation_evaluator::max_repay_amount` (debts worth 10 dollars or less are repaid whole).
 */
export const SCALLOP_CLOSE_FACTOR = 0.2;

/** Scallop's `pyth_registry::PythRegistry`: each coin's Pyth price object. */
export const SCALLOP_PYTH_REGISTRY_ID = '0xdf5a879c4a572c7a143839c019ca114eaaf696426b6c95a052b865c06f12e279';

/** Package of the price rule that takes a coin's Pyth price as it is (`rule::set_price_as_primary`). */
export const SCALLOP_PYTH_RULE_PACKAGE = '0x71fddacc6ecf164bd8f6c081092beeef20945c5da2c74e0b9f3e1d3c7003fadd';
