/**
 * DeepBook Margin: lending pools (`margin_pool::MarginPool<T>`) that lend to margin traders on
 * DeepBook's order books. Everything is found from two root objects:
 * - the margin registry, whose inner state lists every margin pool (`margin_pools`, by coin) and
 *   the terms of every DeepBook pool open to margin (`pool_registry`), and holds the Pyth feed of
 *   each coin (`ConfigKey<PythConfig>`);
 * - Pyth's state on Sui (the upgraded Pyth DeepBook reads, found by type), whose `price_info`
 *   table gives the object holding each feed's price. The older Pyth state holds stale copies.
 */
export const DEEPBOOK_MARGIN_REGISTRY_ID = '0x0e40998b359a9ccbab22a98ed21bd4346abf19158bc7980c8291908086b3a742';
/** Package that first defined the upgraded Pyth's types: its `state::State` and the key of `price_info`. */
export const PYTH_PACKAGE = '0x55300367a2d40813727ccac4ecee977a39fb9cdb46f2e6b2c354b9798f5de2c0';

/** Rates, ratios, shares and fees are fractions times 10^9. */
export const DEEPBOOK_FLOAT = 1e9;

/** The margin registry is one market; it is shown under the app itself by this name. */
export const DEEPBOOK_MAIN_MARKET_LABEL = 'Margin';
