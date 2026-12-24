# Suilend

Reader: `src/protocols/suilend/`. Tests: `test/suilend-*.test.ts`.

## What is read

- Every market in Suilend's registry, found by listing the registry table. A market's short name
  is the tail of its marker type (`MAIN_POOL` for the main market).
- Reserves are stored inline in their market object, so the protocol is one registry listing plus
  batched object reads: balances, rate curves, caps, limits, risk parameters, reward programs.
- Market-wide facts: number of positions, bad debt, and the outflow limiter.

## Rules and quirks

- On chain `Decimal` values are scaled by 1e18. Rate curves are utilization points in percent and
  borrow APRs in basis points. `spread_fee_bps` is the reserve factor.
- Deposit and borrow limits are checked on chain against the higher of the spot price and the
  smoothed price, and there is a limit in coins and one in dollars.
- The outflow limiter counts two adjacent windows; the previous one fades out linearly as the
  current one fills. A limit set to the largest number means no limit.
- One liquidation repays at most 20% of a position's weighted borrowed value
  (`CLOSE_FACTOR_PCT`). Small debts are repaid whole.
- Suilend weighs some debts (`borrowWeight`, for example 1.6 for WAL and DEEP). The weighted
  debt is what the open limit and the liquidation threshold are held against.
- A reserve wound down by a zero deposit cap keeps a placeholder price feed (a meme coin showing
  $1). Such a reserve, and one with a price older than 24 hours, is not trusted.
- A price moves only when someone refreshes the reserve.

## Rewards

Every program that still has a slot is read, finished ones included. A reward coin is priced by
its own reserve in the same market when there is one, otherwise by the largest Suilend market
that lists it, and only while that reserve accepts deposits and its price is fresh. A market
often pays in a coin only another market lists. A coin with no such price gives `apr: null`.

Bonuses are paid on loops of two coins. The contract drops an account's rewards only when it borrows
from the very reserve it deposits into (`is_looped`, `zero_out_rewards_if_looped`; read from the
deployed bytecode on 2026-12-24): there is no list of stablecoin pairs, whatever the app's help
pages suggest.

Programs end at a stated time, so the counted share also looks ahead ([../rewards.md](../rewards.md)).
The history of emissions is read only for markets that pay rewards now: a market object is large,
and a line not paying today counts nothing whatever its past.

## Markets on the site

The main market is shown as "Suilend". Side markets are apps of their own, named by their type
("Suilend · Ember", "Suilend · Bitwise"), with the same floor of $250k supplied. See
[../site.md](../site.md#markets-as-apps).

## Checks and known differences

Checked against suilend.fi on 2026-12-09: balances, risk parameters and net supply and borrow
rates of all 14 open main-market reserves matched within 0.01 percentage points, and base rates
matched in the Bitwise and Ember markets.

Known differences from suilend.fi:

- **Yield-bearing tokens** (sSUI, eEARN, PPLUS). The site adds the token's own yield to the supply
  rate. The lending market does not pay that yield; it is measured apart (`tokenApr`, see
  [../tokens-and-vaults.md](../tokens-and-vaults.md)). The site says that an Ember share's price is
  posted by the vault's operator.
- **sSUI rewards outside the main market.** We value sSUI at the price of its main-market reserve,
  which the protocol sets equal to SUI. suilend.fi values it at sSUI's redemption value, about 4%
  higher, so its reward APRs in the Ember market are up to 0.3 points above ours.
- **BLUE rewards in the Ember market** have no APR: BLUE's only reserve is closed.
