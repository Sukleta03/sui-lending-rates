# R25 rcUSDp and Ondo USDY

Code: `src/tokens/rates.ts`. Tests: `test/token-yields.test.ts` with real on-chain states in
`test/fixtures/dollar-tokens.json`.

Both are dollar tokens whose income is the growth of their price. They are tracked like staking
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
otherwise no rate or yield is computed and a problem is written.

On the site a USDY deposit counts the app's rate plus the price growth, shown as a separate "+ price
growth" part, and borrowing USDY costs the growth too. Next to the USDY offers the page says that
Ondo does not sell USDY to US persons or to residents of some other countries.

## Why a 30-epoch window

The rcUSDp rate moves in daily steps set from outside, and the USDY price is noisy by a few
hundredths of a percent a day. Over one week USDY has read 9.5% where the month gave 4.1%. The cost
is that the yield lags changes by about a month. History uses the same windows, and has no value
for the first 30 days of the file.

## Other dollar tokens with a yield

The list in `src/site/coin-kind.ts` (`YIELD_DOLLARS`) marks coins whose income is price growth.
Only the tracked ones have a measured yield; for the others it counts as unknown, so a loop that
needs it is not built.

Neither issuer is a lending app, so neither has a profile. The pause and the limit of the rcUSDp
pool are not read.
