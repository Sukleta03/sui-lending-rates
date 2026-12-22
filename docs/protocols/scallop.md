# Scallop

Reader: `src/protocols/scallop/`. Tests: `test/scallop*.test.ts`.

## What is read

- One market object and the oracle: per-coin tables (balance sheets, borrow dynamics, interest and
  risk models, active states, collateral totals, outflow limiters, flash loan fees) and per-coin
  settings attached to the market (supply and borrow limits, borrow fees, isolated assets).
- Prices from Scallop's on-chain oracle table. They are the last values the oracle was used at,
  so most are a few hours old. One older than 24 hours is not trusted.
- Reward programs: spools for suppliers and the borrow incentive for borrowers.

## Numbers

- Interest rates are stored per second as `FixedPoint32`, with a scale; the curve has two kinks.
  Computed rates reproduce the borrow rate the protocol stores on chain. Supply rates matched
  DefiLlama's independent numbers within 0.05 points (SUI, USDC, USDT, USDY, SCA, WAL, DEEP,
  haSUI, WBTC; 2026-12-09).
- Revenue sits in the pool's cash but belongs to the protocol, not to suppliers.
- The daily outflow limiter (48 half-hour segments) can block a large borrow or withdrawal. It is
  read, as are the collateral held per coin and its cap.
- The flash loan fee is stored only when it is zero: the unit of a non-zero value is not known.
  The unit of the borrow fee used in opening costs is not verified either.

## Collateral and liquidation

- **Collateral is held apart from the lending pool and earns nothing**
  (`collateralEarnsInterest: false`). A loop or a borrow comparison must not credit the supply
  rate to Scallop collateral, and collateral does not move a pool's rates.
- `liquidationBonus` is the liquidator's part (2% for SUI). The borrower loses more, the
  protocol's part included (5% for SUI); that total is `liquidationPenalty`. The risk model's own
  `liquidation_penalty` field is not used by the contract.
- One liquidation repays at most 20% of a position's debt value; debts of $10 or less are repaid
  whole.
- One coin cannot be on both sides of one account.

## Rewards

- **Spools** pay suppliers who stake their market coins (deposit receipts). A spool hands out
  points, which its rewards pool pays out as reward coins at a fixed ratio; it stops when its
  points run out.
- **Borrow incentive** pays borrowers who lock their position in it (the app's default). A point is
  one smallest unit of the reward coin. The APR shown is the unboosted one: a veSCA boost raises it
  up to 1 / base weight (4x at a base weight of 0.25). A pool below its minimum stake pays
  nothing, and a master switch turns the whole program off.
- Spools, their rewards pools and the sCoin-to-coin pairs are found by object type and looked
  for again every hour, so a spool added later is seen without a code change.
- A reward paid in an sCoin is valued at the coin's price times its supply index. A reward coin
  without a trusted price gets `apr: null`.
- Both programs are opt-in. A plain deposit, or an obligation not locked in the program, earns
  none of it.

Not compared with Scallop's own app or API.
