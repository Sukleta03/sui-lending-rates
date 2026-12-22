# NAVI

Reader: `src/protocols/navi/`. Tests: `test/navi.test.ts`. NAVI's isolated markets are in
[navi-prime.md](navi-prime.md), its vaults in [navi-curator.md](navi-curator.md).

NAVI's own site and API are not used.

## What is read

- The oracle table (`PriceOracle`), once per pass for all markets.
- The main storage and every isolated market's storage, with each market's `incentive_v3`
  object: reserves, rate curves, caps, risk parameters, reward rules, borrow fees, e-mode pairs
  and the number of accounts.

## Numbers

- Rates, indexes and factors are stored scaled by 1e27. Every balance is kept in 9 decimals,
  whatever the coin's own decimals are.
- The curve is the base rate, a gentle slope up to the optimal utilization and a steep one after
  it. The base rates computed from the curve parameters reproduce the rates the protocol stores
  (`current_borrow_rate`, `current_supply_rate`) to about eight decimal places.
- Reward APRs matched DefiLlama's independent numbers for SUI, vSUI, haSUI, DEEP, WAL and USDSUI
  within 0.05 points (2026-12-09).
- NAVI caps debt as a share of the pool's supply, so the borrow cap moves with deposits.
- Fees held by the protocol are not read: the units of the treasury balance are not verified.

## Prices

The price table holds `value`, `decimal` and `timestamp` per oracle id. A price older than 24
hours is not trusted and values no rewards, neither of the reward coin nor of the reserve that
pays them.

Some liquid staking tokens are set up with `oracle::set_composite`: their price is their own feed
times a redemption-rate feed, over 10 to the rate's decimals, as fresh as the older of the two.
The pairs sit in a table attached to the oracle under `COMPOSITE_KEY`. A token whose rate entry
is missing is left unpriced, because the contract aborts on it.

## Borrow fee

The borrow fee is in basis points of the amount borrowed (`borrow_fee_rate` 30 = 0.3%),
confirmed on real borrows: 2,507.5 USDC borrowed, 2,500 received. An asset may have its own fee,
in a table attached to the incentive object under `ASSET_BORROW_FEES_KEY`, which replaces the
general one. When that table cannot be read, the general fee is used, which can only overstate the
cost. NAVI also sets fees for single accounts; those are not read, since they say nothing about a
newcomer.

## Liquidation

The liquidator's bonus is stored as both the bonus and the borrower's penalty: how NAVI splits it
between the liquidator and its treasury is not read. One liquidation takes at most the stored
share of the collateral (`liquidation_ratio`).

## E-mode

Pairs of assets with better terms for one against the other are read from the storage object
(`EMODE_KEY`) and kept as `pair_mode` rows. Each pair lists two assets, each usable as
collateral, as debt or both; the collateral side carries the LTV and threshold.

## Rewards

Rules have no end date. They pay at the stored rate until NAVI changes it, so only the past of a
line counts ([../rewards.md](../rewards.md)).

NAVI pays bonuses on the deposit less the loan of the same coin
(`incentive_v3::get_effective_balance`, read in the bytecode of its package and checked to the
unit against the rewards of three accounts on 2026-12-22). A loop of one coin against itself
would earn the bonus on the visitor's own money only and always pay less than the plain deposit,
so the site builds no such loop. NAVI divides a bonus by the whole pool, so the bonus rates
themselves are as shown.

**Quiet rules.** A rewards object may be replaced, or its programs end, without its state
saying so. If no paying rule of an incentive object has been settled for more than three days,
the market's rewards are not counted and a problem line says so. Only rules that pay are part
of the check: a lone rule with rate 0 on an untouched asset is left alone. The remaining risk is
that a quiet market whose paying rules nobody touches for three days loses its rewards on the
site for that time.
