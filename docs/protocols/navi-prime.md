# NAVI Prime (NAVI's isolated markets)

Reader: `src/protocols/navi/`. Tests: `test/navi.test.ts`. The main market is in [navi.md](navi.md).

## What is read

Each isolated market is a `storage::Storage` object of the same package as the main one, with its
own `incentive_v3` rewards object. Both keep the market number in a field (`MARKET_KEY`,
`MARKET_ID_KEY`), so a market and its rewards are matched by it, with no address lists. Markets
are found by type once an hour; if a storage cannot be matched, the search is repeated on the next
pass. They are read on every pass together with the main market: oracle prices once, markets in
parallel, at most 6 requests at a time. A full NAVI read takes about 14 seconds.

Reserves carry the label `PRIME_<number>`. Reward lines of a Prime market include its address, so
they do not mix with the main market's. The daily history reads Prime markets the same way.

## Names

Markets have no names on chain. The site names a market by its pair, collateral first, as NAVI's
app does: "NAVI · vSUI/USDC". A market with several collaterals is "NAVI · Isolated NS / HAEDAL
+2", and market 2 is "NAVI · RWA". Under the name the site says what backs the market's loans.
The names are worked out in `src/site/markets.ts`.

## On the site

- Each market is an app of its own, with the same floor of $250k supplied.
- Collateral that earns nothing is not shown in deposit rates, but stays a step of a loop.
- Loops do not mix a Prime market with the main market. A loop inside one Prime market exists only
  where the collateral grows in price like the debt (an eEARN and USDC market).
- A depositor's money is exposed to one kind of collateral only. Utilization in these markets is
  often above 90%, so little can be withdrawn at once.

## Rewards

A market pays rewards in coins it may not hold (vSUI, for example). They are valued at that coin's
price in the same NAVI oracle. The three-day rule for quiet rules applies to each market
([navi.md](navi.md#rewards)). A small market whose paying rules nobody touches for three days loses
its rewards on the site until someone does: "ended" cannot be told from "quiet" by the object,
since a rule has no end date.

## Keys

Prime markets are controlled by the same keys as the main market: one `StorageAdminCap` and two
`OwnerCap` objects act on all of them (checked 2026-12-10).

## Overlap with NAVI's vaults

The [NAVI vaults](navi-curator.md) put money into these markets, and much of the USDC in the
larger ones is theirs. Vault and market amounts must not be added together.
