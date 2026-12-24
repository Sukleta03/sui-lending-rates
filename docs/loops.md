# Loops

A loop borrows against a deposit and deposits again. `src/site/loops.ts` is the arithmetic,
shared by the tests and the browser. Tests: `test/site-loops*.test.ts`, `test/swap-costs.test.ts`.

## Kinds

For a starting coin it builds four kinds of strategy and keeps the best of each per app or pair of
apps. `u` is debt per dollar of collateral; the result is per 1 of own money.

| Kind | What it is | Result |
| --- | --- | --- |
| deposit | lend the coin | lending rate |
| loop | deposit A, borrow B, swap to A, deposit again | `(rateA - u * costB) / (1 - u)` |
| relay | deposit A in one app, borrow B, lend it in another | `rateA + u * (rateC - costB)` |
| cross-loop | A backs B in one app, B backs a loan in another, which returns | geometric series over `u1 * u2` |

## Rules

Each rule is a choice that can be argued with.

- **Only coins that follow one price are paired**: stablecoin with stablecoin, bitcoin wrapper with
  bitcoin wrapper, SUI and its staking tokens, or a coin with itself. Anything else is a bet on
  price, not a loop.
- **A token's own yield counts.** A staking token earns its yield (`tokenApr`, measured from its
  exchange rate) wherever it is held, and a debt in it grows by the same yield. Everything in the
  SUI family is counted in SUI. A staking token whose yield is not measured is kept out of pairs
  with SUI: a debt in it would look free of the growth it carries.
- **Staking tokens are swapped at market value.** The apps count them at about the SUI price,
  while each is worth SUI times its exchange rate (vSUI about 1.07 SUI). Borrowing SUI against vSUI
  and swapping it buys fewer vSUI than the app's dollars say, so a loop reaches `u / rate` per
  round, not `u` (`valueRatio` per leg, `marketShare` per position). Observed on 2026-12-09: NAVI
  vSUI/SUI reaches about x5.7, not x8.5. The health factor stays in the app's own terms; amounts
  on the page are at market value.
- **Dollar tokens whose price grows** (USDY, Ember shares in USDC, `YIELD_DOLLARS` in
  `src/site/coin-kind.ts`) are paired with stablecoins only where their growth is measured: it
  counts on a deposit, and a debt in them grows with their price on top of the borrow rate.
- **No coin on both sides of one account.** Suilend, Scallop and Current refuse it. NAVI takes it,
  but pays bonuses on the deposit less the loan of a coin, so such a loop always pays less than
  the plain deposit ([protocols/navi.md](protocols/navi.md#rewards)).
- **Leverage.** `u` is never more than 98% of what the app lets a position open with
  (`SHARE_OF_OPEN_LTV`); that point is the "highest leverage" the site shows, and the slider moves
  `u` between zero and it. The calculator opens at a health factor of 1.25 (`openingLevel`), or at
  the highest leverage where that leaves as much; the lists and the headline show the highest. The health factor is the liquidation threshold over the weighted debt.
  Suilend and Scallop weigh some debts (`borrowWeight`): the weighted debt is what the open limit
  and the threshold are held against, so `u` is divided by the weight. A pair mode replaces the
  collateral's own terms, and no weight applies on top of it. Named margins (careful, balanced,
  bold: 25%, 12%, 5% of the threshold) remain in the arithmetic but no page uses them.
- **What is listed.** A family keeps a one-app loop for every coin that can be borrowed, and the
  best two-app strategy per starting coin and pair of apps.
- A strategy that borrows is shown only if it pays more than a plain deposit of the coin in the app
  it starts in.
- At ×1 nothing is borrowed, so the position is the plain deposit of its starting coin.

## Amounts

The deposit tables show today's rates. The loops are listed, named and headlined at the rates
$1,000 of own money gets (`LISTED_LOOP_USD`). A family's table takes another amount, sorts by the
rate at it and prints "Too large" for a loop whose pools or swaps do not take it.

For an amount, the rates are the ones the position itself leaves behind: its deposits lower what a
pool pays lenders, its loans raise what borrowers pay (along the pool's curve, exported per leg as
`pool`), and a bonus program is shared by more money (approximated by the pool's whole supply or
debt). Scallop collateral is held apart, so it moves no pool.

**Room.** A debt is limited by what its pool can still lend today (`borrowRoomUsd`), and the pair's
own debt cap where a pair mode has one. A deposit is limited by the cap room of its pool. The
position's own deposits are not counted as making more room to borrow. Scallop holds collateral
apart under a cap of its own (`collateralRoomUsd`), which is what a pledged deposit there is held
to; a plain deposit is held to the lending pool's.

## Size limit

The size limit is the own money above which the strategy stops working, whichever comes first:

- its first year, with opening and closing paid, brings no more than a plain deposit of its
  starting coin at the same amount (sizes are walked up by half again to the first that loses,
  since the gap need not narrow steadily past a curve's kink). A loop that does not earn its costs
  back in a year even with $1,000 is held to the yearly rates alone (`costsCounted: false`), and
  its page says so;
- a pool involved runs out of room;
- a swap it needs finds no route;
- it cannot be left in one go: a swap back finds no route, or the swaps back cost over 1% of own
  money more than for a small position (`exitLimitOf`, `MAX_EXIT_COST`);
- it sells shares back to Ember Atomic more than once (eEARN and PPLUS, or eEARN twice), and the
  sales together are more than the one reserve behind them can pay (`SiteSwap.reserveUsd`) or, for
  one share, than Atomic takes of it (`sharedReserveOf`).

`maxSizeUsd` is that limit; `roomLimitUsd` is the room alone, `swapLimitUsd` the swaps alone,
`exit` the way out alone. `halfSizeApr` is what the loop pays at half the limit, printed next to
it. Tables head it "Size limit"; the loop page says "Fits up to" when a pool's room or a swap sets
it and "Beats a deposit up to" when the break-even does.

"In one go": opening a position in several steps over time would let pools refill, which the
numbers do not model.

The opening cost is the one-time borrow fees plus the swaps, both as a share of own money. The
yearly APR does not include it.

## Swap costs

`src/swaps/quotes.ts` quotes every swap the site's strategies make (picked in
`src/site/swap-quotes.ts`) through the public Cetus aggregator
(`api-sui.cetus.zone/router_v3/find_routes`, no key), at $1K, $3K, $10K, $30K, $100K, $300K, $1M,
$3M and $10M. It stops at the first size without a route and quotes twice more between the last
size with a route and the first without. Ember shares can also be minted or sold by Ember's own
contracts ([protocols/ember.md](protocols/ember.md#embers-own-ways-in-and-out)).

**The cost** is what a quote gives up against oracle prices:

- the reference is the median of the apps' prices, and for a staking token SUI's price times the
  exchange rate read from its contract (the apps price staking tokens close to SUI itself, which
  would make every swap into one look 6% to 7% dear);
- oracle prices of two coins can sit apart from where the market trades them, which makes one
  direction look cheaper than free and the other dearer by as much. The smallest size is quoted
  both ways at the same moment and that gap is taken out, leaving each direction half the round
  trip (not for staking tokens, where staking at the contract's rate really is free);
- a cost below 0 counts as 0; one above 3% after the gap is out counts as no route.

The site reads the cost of any amount off those sizes, straight between two sizes on a log scale
of dollars. A swap is known to go through up to the last size with a route: below the first size
without one, or the largest size quoted when every size found one (beyond $10M nothing is known,
and the page says so rather than "no limit"). Closing makes the swaps back, read the same way.

**Load.** A one-off export quotes everything (about 150 requests, under a minute). The collector
quotes at most 3 swaps per pass, never-quoted ones first and then the oldest, and a swap is quoted
again after 15 minutes, whatever the site's traffic. A swap that fails keeps its last quotes for 6
hours and adds a problem line. In a pass whose staking-token rates could not be read, no swap is
quoted anew. After a restart the quotes of the last `rates.json` are taken over with their times
(`restoreSwapQuotes`). A swap without quotes is shown as "~" with a typical 0.05%, unless one of
its coins found no route in any quoted swap while the other coin has routes: then it counts as no
route.

Observed on 2026-12-09: swaps between SUI and its staking tokens cost nothing at any size (the
aggregator stakes directly); USDC to USDSUI about 0.02% up to $300K; USDT to USDC 0.01% at $1K
but no route above about $74K, which limits the loops that need it far below what the pools would
allow.

## History of a position

`site/public/history.json` holds the rates of every leg once a day for the last 180 days (code:
`src/history/`): supply and borrow rates, the bonus programs on both sides as they paid that day,
and the yield of every token the site counts.

- A token's yield is its exchange-rate growth over its own window before that day: 7 epochs for
  most, 30 for vault shares and some others (kept in the file as `tokenWindows`). A day with less
  history than that before it has no yield, so a token's oldest days in the file are empty.
- A leg whose coin counts a token's growth on the site today has no row on a day that growth is
  unknown, never a growth of 0.
- The file also keeps the share price of each listed vault (`vaultRates`, 8 significant digits; 0
  on days before the vault existed).
- Each day is the state at the end of an epoch, read through `src/chain/past.ts`: a view of the
  gRPC client whose object reads return the objects as of that checkpoint, so the same readers and
  the same site export produce a past day exactly as they produce today. Dynamic fields are listed
  as they are now; an entry's object id never changes, and an entry added since reads as missing on
  older days.
- A day on which a protocol cannot be read, or whose epoch end the GraphQL service does not have
  yet, is not stored and is tried again. The other days of the run are still read.

The loop page applies each day's rates to the position at the leverage set on its slider, with
today's borrowing terms and ignoring the position's own size, and shows the line and its 30, 90
and 180 day averages.

```
npm run history                                           # read the days the file lacks
npm run history -- site/public/history-rebuild.json       # build a new file, then move it over history.json
```

The first run reads 180 days, about a request a second to the GraphQL service, which turns faster
clients away. Legs added later (a new side market) are not added to days already kept: build a new
file and move it over the old one (about an hour). A kept day without the share price of a vault
listed in `rates.json` has the vault objects alone read again. With `SITE_RATES_PATH` set, the
collector adds the day of each epoch that ends. Both may write at once: each re-reads the file
just before writing and keeps the other's days. The optional max-days argument is a positive whole
number. The command exits with code 2 when days were left unread and 1 when it fails.
