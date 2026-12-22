# DeepBook Margin

Reader: `src/protocols/deepbook-margin/`. Tests: `test/deepbook-margin.test.ts`.

DeepBook Margin lends from pools (`margin_pool::MarginPool<T>`) to margin traders on DeepBook's
order books. The reader follows the MystenLabs/deepbookv3 sources and the on-chain data.

## What is read

Everything is found from the margin registry object: the pools by coin (`margin_pools`), the terms
of each DeepBook pool open to margin (`pool_registry`) and the Pyth feed of each coin. No list of
pool ids is in the code.

## Numbers

- The borrow rate is a curve with a kink at 80% utilization. A depositor gets borrow rate times
  utilization times (1 minus the 20% spread).
- Interest is simple and accrues on every action with the pool. The reader brings it up to the
  moment of the read.
- The spread is split: a quarter to the protocol, a quarter to the maintainer, half to the owner of
  the referral the deposit was made under (without one, to the administrator). The depositor rate
  shown has no referral share.
- A withdrawal is limited by the cash in the pool (loans are allowed up to 90% utilization) and by
  a refilling "bucket" (USDC: 400k per six hours), shown as the outflow limit.
- Depositors get no other rewards on chain. DeepBook's points program is not counted: no accrual
  rules for depositors were found.

## Pairs

Loan-to-value is the inverse of the risk ratios: borrowing down to ratio 1.25 is an LTV of 80%,
liquidation at 1.1 is about 90.9%. Of a liquidation, 2% goes to the liquidator and 3% to the pool.
Collateral earns nothing, a debt is in one coin at a time, there is no borrow fee and the minimum
loan is 0.1 of a coin.

A loan stays inside the trader's `MarginManager`. Something can be withdrawn from it only if the
risk ratio stays at 2.0 or more, so borrowing USDC against SUI to use it in another app works only
up to about half the collateral's value. The 80% is leverage inside the account: the same loop the
site computes, but swapped through DeepBook's order book.

## Prices

DeepBook reads the upgraded Pyth (package `0x5530…`); its state is found by type and the price
object by the feed named in the registry. The older Pyth state holds stale copies and is not used.
A price is trusted for up to a day, for dollar values only: the protocol itself wants a price no
older than 70 seconds for loans, which traders refresh themselves. A coin the registry names no
feed for has no price, and a pool no pair lends from and nothing is borrowed from is one DeepBook
itself cannot use.

## On the site

The floor of $250k supplied applies to every app, so that a listed rate is one a visitor can use
at size. A DeepBook pool appears on the site once it passes the floor. The data is collected every
pass whatever its size.

## Profile

DefiLlama lists only DeepBook's order books, not the margin pools, so the profile is built from our
own reads (`src/profiles/own.ts`): size is deposits minus loans and loans, one point a day, and the
rest comes from `src/profiles/facts.ts`. No audit of the margin package was found; DeepBook's
security policy names a bug bounty on HackenProof. The pool has no "bad debt" field on chain, so
the site shows none. Bad debt in the USDC pool in May 2026 (about $240k, covered by DeepBook's
insurance fund, according to secondary reports) is stated as a note on the profile.

## Admin

`MarginAdminCap` (pairs, risk parameters, Pyth, versions, fee withdrawal, capital injection),
`MaintainerCap` (pool creation), a `MarginPoolCap` per pool (rate curve, spread up to 20%, limits,
withdrawal bucket) and pause capabilities, each able to disable a package version and so stop
everything. There is no timelock. The admin wallet also manages other DeepBook products, so some
actions in the profile are not about margin and are marked "Other admin action".
