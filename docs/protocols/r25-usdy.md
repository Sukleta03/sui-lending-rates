# R25 rcUSDp, Ondo USDY and Noon sUSN

Code: `src/tokens/rates.ts`, `src/tokens/ondo.ts`. Tests: `test/ondo.test.ts` and `test/token-yields.test.ts` with real on-chain states in
`test/fixtures/dollar-tokens.json`.

All are dollar tokens whose income is the growth of their price. They are tracked like staking
tokens ([../tokens-and-vaults.md](../tokens-and-vaults.md)), with a 30-epoch window.

## rcUSDp

The rate is rcUSD staked in the pool over the supply of rcUSDp. It was checked against a real
withdrawal: 100,000 rcUSDp paid out 108,902.42 rcUSD.

- **The issuer sets the yield.** Once a day the R25 oracle posts the interest (`InterestUpdated`),
  and the contract adds it without checking. The event can also carry a loss.
- The rate is measured in rcUSD. What rcUSD is worth in dollars was not verified: no swap route and
  no lending app lists it.
- No lending app accepts rcUSDp, so its rate is stored but does not appear on the pages.

## USDY

The rate is USDY's price. It is taken from NAVI's oracle table (price entry 12, updated every few
minutes), because the Pyth object for USDY on Sui is rarely updated. The price must be no older
than a day at the moment it is read for (the pass, an epoch end, or the end of a history day);
otherwise no rate is computed and a problem is written.

The growth is not measured from that price. It is a market price and moves by about 0.1% a day
around Ondo's own: in December 2026 two readings 30 days apart gave anything from 2.0% to 5.2% a
year, depending on the day. It is measured from the price Ondo redeems at, kept by its contract on
Ethereum (`RWADynamicOracle`, `getPriceHistorical`), over the same 30 epochs: 3.76% a year on
2026-12-24, which is the 3.85% Ondo prints when compounded. The contract answers for past moments,
so the history takes the same prices for all of its days. When no Ethereum node answers, the
market price is used until the next epoch and a problem is written; the history then waits with
its new day until one does.

On the site a USDY deposit counts the app's rate plus the price growth, shown as a separate "+ price
growth" part, and borrowing USDY costs the growth too. Next to the USDY offers the page says that
Ondo does not sell USDY to US persons or to residents of some other countries.

## sUSN

Noon's staked USN, a deposit and collateral in Current's Market01. Its rate is its price in
Current's oracle table (a Stork feed), the only one on Sui. The price is set by whoever uses the
market, every day or few, so the growth runs from one setting to another, like a posted share price.
Over windows of two weeks and more from October to December 2026 it read 7.2% to 7.4% a year.

## Why a 30-epoch window

The rcUSDp rate moves in daily steps set from outside, and Current's sUSN price is a day or two
old. The cost is that the yield lags changes by about a month. History uses the same windows, and has no value
for the first 30 days of the file.

## Other dollar tokens with a yield

The list in `src/site/coin-kind.ts` (`YIELD_DOLLARS`) marks coins whose income is price growth.
Only the tracked ones have a measured yield; for the others it counts as unknown, so a loop that
needs it is not built.

Neither issuer is a lending app, so neither has a profile. The pause and the limit of the rcUSDp
pool are not read.
