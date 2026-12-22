/**
 * Packages that first defined Fluid's types on Sui. Upgrades keep them in every type name, so
 * the objects are found by type without a list of their ids:
 * - the liquidity layer, which holds every coin (`reserve::TokenReserve<T>`) and its `Registry`;
 * - vaults, one per collateral and debt pair (`vault_market::VaultMarket<C, D>`);
 * - lending, the fTokens that supply a coin to the liquidity layer (`lending_state::LendingState<T>`).
 */
export const FLUID_LIQUIDITY_PACKAGE = '0x03dbce0f4cbd6325ca81414cc63a82f35e32bb941610b9120fab0997bc70daa3';
export const FLUID_VAULT_PACKAGE = '0x937156ee38d5c0a9e061dedd549867aeee88c478fad7f3213b66ca4f95906743';
export const FLUID_LENDING_PACKAGE = '0xc63078660d7e3ed001e565b8bd7e2e6eb7313ef809051165cda901621e1db842';
/**
 * Package of Fluid's Sui timelock. Its shared objects (`auth::Auth` with the roles,
 * `cap_store::CapStore` with the packages' caps and upgrade rights, and two `timelock::Timelock`:
 * 6 hours for rates and limits, 12 for other admin actions) take every admin change, so their
 * transactions are the admin log.
 */
export const FLUID_GOVERNANCE_PACKAGE = '0xd72edfd47230c20beae269b3d62104e7b0ffc9be1a452f6439205b8da08bb02a';

/** Rates, fees, utilization and risk shares are in hundredths of a percent (10_000 = 100%). */
export const FLUID_RATE_SCALE = 10_000;

/** Exchange prices turn stored amounts into coin units: `amount * price / 10^12`. */
export const FLUID_EXCHANGE_PRICE_SCALE = 10n ** 12n;

/** Vault risk shares are in tenths of a percent (730 = 73%). */
export const FLUID_RISK_SCALE = 1_000;

/** RedStone prices are US dollars times 10^8. */
export const FLUID_PRICE_DECIMALS = 8;

/** Fluid has one market per coin layer; it is shown under the app itself by this name. */
export const FLUID_MAIN_MARKET_LABEL = 'Liquidity';
