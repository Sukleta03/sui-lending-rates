/** NAVI mainnet lending storage: holds the table of reserves. */
export const NAVI_STORAGE_ID = '0xbb4e2f4b6205c2e2a2db47aeb4f830796ec7c005f88537ee775986639bc442fe';

/**
 * Packages that first defined NAVI's `storage::Storage` and `incentive_v3::Incentive`. Every
 * NAVI market (the main one and NAVI Prime's isolated markets) is one storage with its own
 * incentive object; both record the market's number, which pairs them.
 */
export const NAVI_LENDING_PACKAGE = '0xd899cf7d2b5db716bd2cf55599fb0d5ee38a3061e7b6bb6eebf73fa5bc4c81ca';
export const NAVI_INCENTIVE_PACKAGE = '0x81c408448d0d57b3e371ea94de1d40bf852784d3e225de1e74acab3e8395c18f';

/** NAVI price oracle: holds the table of prices, keyed by each reserve's `oracle_id`. */
export const NAVI_PRICE_ORACLE_ID = '0x1568865ed9a0b5ec414220e8f79b3d04c77acc82358f6e5ae4635687392ffbef';

/** NAVI incentive v3: reward rules per asset and the borrow fee. */
export const NAVI_INCENTIVE_V3_ID = '0x62982dad27fb10bb314b3384d5de8d2ac2d72ab2dbeae5d801dbdb9efa816c80';

/** NAVI stores rates, indexes and factors as integers scaled by 1e27. */
export const RAY = 10n ** 27n;

/** NAVI keeps every balance in 9 decimals, whatever the coin's own decimals are. */
export const NAVI_BALANCE_DECIMALS = 9;

/** The name of the main market; NAVI's Prime markets are `PRIME_<n>`. */
export const NAVI_MAIN_MARKET_LABEL = 'MAIN';

/** NAVI's `config::OracleConfig`: per oracle id, which provider is primary and each provider's feed id. */
export const NAVI_ORACLE_CONFIG_ID = '0x1afe1cb83634f581606cc73c4487ddd8cc39a944b951283af23f7d69d5589478';

/**
 * Pyth price feeds that are a staking token's redemption rate (`Crypto.VSUI/SUI.RR`,
 * `Crypto.HASUI/SUI.RR`): the only multipliers of a composite price that may be left out of its source.
 */
export const NAVI_REDEMPTION_RATE_FEEDS = [
  '77a89fd7818905d056d1ba2a841868ad932fd32260a98a2205c5db28e02ea736',
  'f0903005f0a70677e064293a9350e96b7039752fe9c29ec79e522fb84a479b70',
];
