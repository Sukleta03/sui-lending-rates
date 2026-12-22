# Bucket V2

Code: `src/tokens/bucket-saving.ts`. Tests: `test/bucket-saving.test.ts`. Listed on `/vaults`.

## What is read

The savings pool (sUSDB), found by type (`saving::SavingPool<T>`): share price = USDB in the pool /
shares. The yield is the measured growth over 30 epochs. The stated "fixed" rate is a field the
admins can change at any moment, so a change shows gradually. The pool has a slot for SUI rewards
that pays nothing and is not read.

The income is not stated by Bucket. It is probably loan interest, but that is our inference.

## What is not read

Borrowing USDB against collateral (the CDP vaults) is not integrated. When this was checked
(2026-12-10) the mint limits were almost used up, about $14k free across all vaults, so no row
would have been listed. Borrow rates are fixed per collateral (8% to 14%), minimum collateral
ratios are 110% to 150%, and a liquidation takes the whole collateral. If the limits grow, USDB
borrowing becomes a market of two coins with one rate and no curve.

## The price of USDB

No lending app has a usable USDB price, so the vault coin's price comes from a swap quote
(`src/swaps/quotes.ts`): $1,000 of the largest stablecoin into the coin and back through the Cetus
aggregator, the geometric middle of the two rates, kept for 15 minutes. The same rule applies to any
vault coin without an oracle price; a coin with no swap route has no price and its vaults are not
listed.

USDB can be redeemed 1:1 for USDC through a peg module with an exit fee, but it holds little USDC,
so the peg is held by the market.

## Keys

One `AdminCap` controls all of V2, the savings rate included. A multisig holds it and there is no
timelock. Audits and the bounty, with sources, are in `src/profiles/facts.ts`.
