# Ember

Code: `src/tokens/ember.ts` (vaults and share price), `src/swaps/ember.ts` (ways into and out of a
share). Tests: `test/ember.test.ts`, `test/ember-ways.test.ts`. Listed on `/vaults`.

## What is read

Vaults are found by type (`vault::Vault<T, R>` of Ember's package) once an hour. A vault takes the
deposit coin T and issues the receipt token R. Every pass reads the share price; the yield is
measured from on-chain history. The whole vault object goes into the raw archive.

Two different vaults may issue receipts with the same symbol, so vaults are told apart by name.

The vault code is public (github.com/ember-protocol/Ember-Vaults), but the package address in its
`deployment.json` differs from the running one, so the formulas were checked against on-chain
events. A new vault package with a different address would not be found: it shows only as vaults
failing to appear.

## Share price

`rate.value` is receipt units per deposit unit, scaled by 1e9. A deposit mints
`amount * rate / 1e9` and a processed withdrawal pays `shares * 1e9 / rate`. Checked on two
operations: 150 SUI minted 141.286587 eSUI, and the same shares paid back 149.999999 SUI.

**The operator posts the price.** At most once per interval (a day by default) and by at most 1% at
a time (a wider limit on some vaults). The contract does not check what the investments are worth:
most of the money works outside it, in the operator's strategies. So the yield is "the value of a
share according to the operator", and the site says so wherever it shows it.

## Yield

The window is 30 epochs. The growth is divided by the time from post to post, not by the window
(`postedSpan` in `src/tokens/rates.ts`): a price posted on Tuesdays and Fridays holds up to four
days less growth than the window, which would understate it. After 8 days without a post the time
runs on, so a vault that stopped posting does not keep its last yield. A rate that goes down shows
as a negative yield.

The bounds outside which a number counts as a read error are wide: rate 0.01 to 100,000 (a share
may start at 1,000 USDC), yield -50% to +100% a year.

## Fees

- The annual fee (`fee_percentage`) accrues in a separate counter and is collected from the vault's
  balance. It changes neither the share price nor the number of shares, so the growth of the price
  is what a depositor gets. If the operator posts the price before deducting the fee, the backing
  falls behind by the fee; that cannot be seen on chain.
- The exit fee is the `withdrawal_fee` field, read for every vault (no field means no fee).
- A second fee for leaving soon after a deposit (`time_based_fee_percentage`) is 0 everywhere. If
  one appears, the collector reports it as a problem.

## Withdrawals

A withdrawal is a request in a queue (`request_withdrawal`). The operator pays it when the vault
has money; there is no deadline on chain. The queue's length and size are shown.

## Ember's own ways in and out

For the loops and the swap costs the collector also reads, for Ember shares a lending market lists:

- **minting** by the vault (`vault::deposit_asset_v2`): no entry fee, up to the room left under
  `max_tvl`, closed when the vault is paused or restricted to listed accounts;
- **selling to Ember Atomic** (`atomic_liquidity_vault::swap_ember_shares_with_suilend`): it buys
  shares for USDC out of a shared reserve. Part is paid at once and a holdback later. The fee is a
  base fee times a multiplier that grows with the reserve's utilization, and the size is limited by
  the reserve's maximum utilization, a daily share of the source vault, a maximum held value and the
  cash it has. The utilization, the daily share and the held value are counted for each share by
  itself (`max_utilization` compares what the reserve holds of that share with the reserve's worth;
  read from the bytecode on 2026-12-24); the cash is one for all, so a loop that sells two shares is
  held to it by their sum.

Such a way is used instead of a DEX quote when it takes at least $1,000 and is not worse. For other
coins it is combined with a swap into the deposit coin.

## Keys

One admin key and one operator key serve all vaults, with no timelock; the admin also upgrades the
code. The admin may pause, block addresses and change limits. Admin changes are read from the
transactions the key sends; the operator's daily work (prices, payouts, moving money) is not counted
as a change. Audits and the bounty are listed, with sources, in `src/profiles/facts.ts`.
