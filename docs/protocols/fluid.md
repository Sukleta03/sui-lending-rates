# Fluid

Reader: `src/protocols/fluid/`. Tests: `test/fluid.test.ts`, `test/merkl.test.ts`.

The source code of Fluid on Sui is not public. The math here is taken from the bytecode, and the
borrow and supply rates were checked against the numbers in the contract's objects.

## What is read

The liquidity layer (every coin, its rate curves, the positions of the fToken and of vaults with
their expanding limits), every vault as a pair, and prices from RedStone on chain.

## Numbers

- Stored amounts times the exchange prices (1e12) give coins. Rates, fees and risk shares are in
  hundredths of a percent; vault risk shares in tenths.
- The borrow rate is the one the contract recorded at the last update; it accrues until the next
  one. Suppliers get it times the borrowed share less the 10% fee. The curve is used for the
  "after my deposit or loan" numbers.
- Amounts are not accrued up to the current second: interest since the coin's last update is not
  added. At a 2% borrow rate an hour without an update understates debt by about 0.0002%. The
  time of the last update is in `stateUpdatedAtMs`.
- `max_utilization` (93% for USDC) is stored in the layer, but no check of it was found in the
  modules reviewed. It is not part of the free room.
- A vault may have rate offsets relative to the layer. Both are 0 today; if one becomes non-zero,
  the reader writes a problem and the number stays the layer rate.

## Room and withdrawal

- Room to borrow is the vault's debt ceiling minus its debt, and no more than the idle coins. The
  ceiling grows over time, by 25% of the debt per six hours, between a base and a maximum ($8M and
  $40M for the hBTC/USDC vault as observed on 2026-12-10).
- Withdrawals by the fToken are limited to half of its supply per six hours (hBTC in the vault:
  a quarter), modelled as an outflow limit. The free part is never more than the idle coins. The
  "decay" of recent deposits is not modelled: it does not raise what can be withdrawn now.

## Liquidation

The hBTC/USDC vault's terms are a pair: LTV 73%, threshold 79%, penalty 6% (observed
2026-12-10). All seized collateral goes to the caller, so the penalty equals the liquidator's bonus. No
whitelist check was found in the liquidation code (the entry function is in another module and was
not checked). Positions above the maximum limit are absorbed by the vault as bad debt.

## Prices

The vault takes the collateral price from its own oracle, with RedStone as the main source and Pyth
as the fallback. The reader takes the same RedStone adapter table; for a coin that is not
collateral, the feed named after the coin. How the oracle combines the two sources cannot be read
from the bytecode. The 24-hour rule applies.

## Rewards paid through Merkl

USDC lenders also get a reward in SUI through Merkl, paid off chain. The rule is visible in the
numbers: about 10% a year in total for a pool under $50M, less Fluid's own rate. On chain a
campaign is only a deposit of its budget; its rate, dates and target come from Merkl's public API.
See [../rewards.md](../rewards.md#rewards-paid-off-chain-merkl).

The reward belongs to fToken holders. If Fluid ever takes USDC as vault collateral, that
collateral does not get it, while the site would still add it.

## On the site

- A deposit that pays nothing (interest plus counted rewards under 0.005%) is not shown as a
  deposit offer: hBTC on Fluid can only be pledged as collateral, since no vault lends it. It
  stays a loop step.
- The only pair is hBTC collateral against USDC debt, two coins with different prices, so there is
  no Fluid-only loop. Fluid USDC can be the second app of a relay.

## Profile and admin

- Fluid is listed on DefiLlama across several chains; the profile takes the Sui part (size, debt,
  fees). Fees and revenue are unknown when DefiLlama's answer has no Sui part; size and debt then
  fall back to the all-chain totals. Price sources on Sui are set by hand in `facts.ts`, since DefiLlama lists those of another
  chain. Only audits of the Sui code are listed.
- Admin rights and upgrade rights sit in Fluid's timelock objects (`auth::Auth`,
  `cap_store::CapStore`, two `timelock::Timelock`): 6 hours for rates and limits, 12 hours for
  other actions. Their transactions are the admin log. `schedule_*` are proposals and are skipped;
  `execute_*` are shown. Since the upgrade rights moved into the timelock, the profile no longer
  names who published the code.
