# Current

Reader: `src/protocols/current/`. Tests: `test/current.test.ts`.

Current's full source code is not public (only the interface is). The math here is taken from the
contract's bytecode.

## What is read

- Every market, found by type (`market::Market` of Current's package). The main market is
  `MainMarket`; side markets have names from their type.
- Prices from Current's own oracle (XOracle).
- Rate curves, caps and rolling limits, e-mode groups and reward programs on both sides.
- The list of markets and the oracle are looked up by type once an hour.

## Prices

- XOracle keeps the last recorded price, which may be old: it is set by the transactions that use
  the market. A price older than 24 hours is not trusted, so the coin is not listed and takes no
  part in rewards.
- A dollar token that grows slowly (eEARN, sUSN) stays listed on a price up to 7 days old while that
  agrees within 2% with the token's own rate (`isSlowPrice` in `src/site/export.ts`): few people
  touch those markets, and without this they came and went from the site.
- The oracle's asset registry says which base each coin is priced in. Base token 0 is the US
  dollar. Base token 1 is SUI: staking tokens are priced that way and their dollar price is that
  rate times SUI's, as the contract computes it. The rate may be up to a week old.

## Terms of a coin

Current has no general terms for a coin. LTV, liquidation threshold, bonus, borrow weight, debt
limit, flash loan fee and rolling limits are set per e-mode group.

- Group 0, the default every position starts in, gives the coin's own terms. A coin borrowable only
  in a special group shows 0 room in the ordinary row, and one that is not collateral in group 0
  shows LTV 0.
- Other groups are shown as pairs (`pairModes`). A pair is active only while the market is not
  stopped, the debt coin can be borrowed and the collateral coin deposited.
- The public entry point opens group 0 only. Other groups need a capability held by Current's
  leverage tool (Multiply) and by one wallet. The tool's `LeverageApp.markets` table lists the
  groups anyone may use; it is read every pass, and a pair of an unlisted group is inactive. When
  the table cannot be read, every group but 0 counts as closed. A position of that tool cannot
  simply borrow, so its pairs serve loops inside Current only (`loopOnly`).
- The borrow weight multiplies the debt in the health check, so in a pair the LTV is divided by the
  weight of the debt coin (weight 1.25 makes LTV 0.80 read 0.64). This makes pairs comparable with
  other protocols.
- Each group has its own debt cap and rolling loan limit, which bound the size of its loops.

## Numbers

- Amounts are Decimals with 18 places, rates are per second. Utilization is debt over cash plus
  debt less the protocol's share.
- The share of interest the protocol keeps (`repay_fee_rate`, 20% on the main market) is the
  reserve factor.
- Room to borrow is the least of the idle coins, the market's debt cap, group 0's debt cap and the
  rolling borrow limit. While borrowing is paused or the market is stopped it is 0. The rolling
  window is computed by segments as the contract does it; inflows reduce the used amount. Limits
  of groups other than 0 are not part of a coin's own room.
- The withdrawal limit (`outflowLimit`) is group 0's rolling withdrawal limit.
- Debt and the index are taken as of the last reserve update, usually minutes old. Interest since
  then is not added; the error is a fraction of a percent. Fluid works the same way.

## Liquidation

The liquidator seizes collateral for the debt plus the incentive (10% for USDC), and the protocol
keeps 2% of what is seized, so the liquidator's part is about 7.8%. This is derived from the
bytecode and not checked against a real liquidation. Only bots on the team's whitelist may
liquidate. There is automatic deleveraging (ADL), which the calculations leave out.

## Rewards

Rewards pay SUI on both sides. They accrue on shares: cTokens for deposits, the debt amount at the
position's last update for loans. The APR uses the current market size, and the difference is
small. The reward's price is taken from the same market, else from any Current market.

## Managed vaults shaped as markets

A side market can be a managed vault in the shape of a market: Current draws the coin against a
receipt it issues, at a flat rate it sets, so no asset with a market price backs a deposit. Market02
(the app's "USDC Vault") is one. The site lists such a market with the vaults and never among
the deposits. The rule (`src/site/managed.ts`) is by shape, not by id: a side market of two coins,
one a `*EARN` receipt that is no collateral and is never lent, the other with one rate at every
utilization.

## Markets on the site

Each side market is an app of its own, "Current · <name>" (`Current · sUSN` for Market01), with
the same floor of $250k supplied and a trusted price. Loops do not mix two Current markets in
one position.

## Admin keys and changes

The admin capability sits inside a governance object (`governance::DragonBallCollector`, found by
type), so the profile reads that object. Its transactions are the admin log and their senders are
those in control: a proposing address (a multisig) may propose a change that can be executed no
sooner than 24 hours later and expires 12 hours after that; watcher addresses may pause at once; a
`SuperAdminRole` holder may lift a pause; upgrades go through the same object. A proposal
(`wish_*`) changes nothing and is skipped; its execution is shown. The watchers and the super admin
show only once they send a transaction.

Profile facts kept by hand, with their sources, are in `src/profiles/facts.ts`.
