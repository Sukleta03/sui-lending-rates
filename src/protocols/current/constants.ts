/**
 * Package that first defined Current's lending types. Upgrades keep it in every type name, so
 * the markets are found by `<package>::market::Market` without a list of their ids.
 */
export const CURRENT_PACKAGE = '0xfe1d8929d13b00aaecd7642dec1c6d41cab82882a1b139efa46bf61dfd6380bf';

/**
 * Package that first defined the oracle Current's markets price coins with (`x_oracle::XOracle`).
 * The chain holds one object of that type.
 */
export const CURRENT_ORACLE_PACKAGE = '0x144c57d6014488bc71c0902bddff482af090d13e2c61333ed903fe088220a92c';

/**
 * The main market. The reader finds every market by type; this one only names the app for its
 * profile (whose admin keys are found from its type's package).
 */
export const CURRENT_MAIN_MARKET_ID = '0x41f3d76aee8b20e53f7d0d395fdc09e241e683c7bc5d0f69674b545ee42549df';

/**
 * Package of Current's governance contract (`governance::DragonBallCollector`, one object). It
 * holds the admin caps of the lending, oracle and leverage packages: every admin change is
 * proposed there and carried out at least a day later, so its transactions are the admin log.
 */
export const CURRENT_GOVERNANCE_PACKAGE = '0x6838d28171e2cd1bc8184b1a3c0f0a141eca60bed2ff927673dc3e0a94b6fbe8';

/**
 * Package that first defined Current's one-click leverage ("Multiply", `leverage_app::LeverageApp`,
 * one object). Its `markets` table lists the e-mode groups anyone may open a position in.
 */
export const CURRENT_LEVERAGE_PACKAGE = '0x042a1a418bf977d5306aa783288eebbc2e3ca9200b533fba7feda521e60d199e';

/** Oracle prices are base-token units times 10^9. */
export const CURRENT_PRICE_DECIMALS = 9;

/** The oracle's base token 0 is the US dollar. */
export const CURRENT_USD_BASE_TOKEN = 0;

/** Base token 1 is SUI: staking tokens are priced in it and valued at SUI's dollar price. */
export const CURRENT_SUI_BASE_TOKEN = 1;

/**
 * Pyth Pro feed ids that are a staking token's redemption rate in SUI (`Crypto.HASUI/SUI.RR`,
 * `AFSUI`, `VSUI`, `STSUI`): a coin priced in SUI by one of these moves with SUI's own feed.
 */
export const CURRENT_REDEMPTION_RATE_FEEDS = ['pyth-pro:3244', 'pyth-pro:3245', 'pyth-pro:2349', 'pyth-pro:736'];

/** The e-mode group every position starts in: its terms are each coin's own terms. */
export const CURRENT_DEFAULT_GROUP = 0;

/** The main market's short name: the marker type it is generic over. */
export const CURRENT_MAIN_MARKET_LABEL = 'MainMarket';
