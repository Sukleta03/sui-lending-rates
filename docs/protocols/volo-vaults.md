# Volo vaults

Code: `src/tokens/volo-vault.ts`. Tests: `test/volo-vault.test.ts`. Listed on `/vaults`; profile
`/apps/volo`.

Volo belongs to NAVI, and NAVI's app offers these vaults next to its own. The contract is another
one than [NAVI Curator](navi-curator.md)'s: package `0xcd86f775…27fefa` (original id), one shared
`vault::Vault<T>` per vault. The source is public (github.com/Sui-Volo/volo-smart-contracts).

## Which vaults

Two are read, by id, both in SUI:

| Vault | What it does | Share price |
| --- | --- | --- |
| SUI/vSUI Multiply `0x4b7349d6…d878caa` | a leveraged loop in NAVI's main market | from its holdings, every pass |
| Volo SUI Prime `0x9e5f6de2…a266c` | hands its SUI to an outside curator | stated weekly by the curator |

They are not found by type like other vaults, because what a Volo vault holds is read in a way of
its own for each kind. Names are NAVI's app's; the contract has none. A share is a ledger entry
(`receipts`), so the vault's id stands for the share's coin type.

The vault object keeps its own total in dollars, updated only when an operator touches it, so it is
not used.

## Multiply: the price from holdings

```
price = (vSUI deposited in NAVI * vSUI rate - SUI borrowed there
         + spare vSUI * vSUI rate + spare SUI) / total shares
```

The deposit and the loan are NAVI's scaled balances times its indexes. The rate of vSUI is the one
Volo redeems at (`voloRate`); the vault itself takes Pyth's feed of that rate. Ten objects are
read (`VOLO_MULTIPLY_STATES`). A vault that holds an asset or may use a second NAVI market, or a
NAVI account that holds a coin or a loan outside this formula, fails the read: it is not shown with
a part missing. The list of markets exists since 28 August 2026, so the chart starts there.

Checked on 2026-12-24 against 85 settled deposits and withdrawals since 29 October: a steady
difference of 0.02% to 0.03%, except on 18 to 20 November (up to 0.11%), when the loop was unwound and
rebuilt within the day. The price does fall at times: while borrowing SUI costs more than vSUI earns.

## SUI Prime: the price from the weekly rounds

About once a week, on Tuesdays so far, the curator states what the position is worth in SUI
(`CuratorPositionValueSubmitted`), a Volo operator approves it, waiting withdrawals and deposits are
settled at that price, and the SUI left over goes to the curator (`CuratorPositionLoopedIn`).

The vault's objects keep the stated value but not the money sent after it, so the objects alone
would show a share up to 3% short until the next round. The two events have both:

```
price = (last stated value + SUI sent since) / total shares after sending
```

`primePosts` replays the events, `primeRate` takes the last round up to a moment, so past days are
priced from the same list. The events are read once an hour. Checked on 2026-12-24 against 307
settled deposits and withdrawals since July: within 0.02%.

A round that sends nothing to the curator (all of it went to those leaving) would set no price here,
and the old one would stand with its date. No such round was seen. Money taken back from the curator
(`CuratorPositionLoopedOut`) came with a newly stated value each time, so that event is not read.

The vault still lists a receipt of another Volo vault, empty since July. If it is ever worth something,
or the vault takes on another asset, the read fails for the same reason as above.

**The contract does not check the curator's figure.** The SUI goes to the curator's own address
(`0x99db3734…c503d1`). The site says so on the card and in the profile.

## Yield

Both windows are 30 epochs. SUI Prime's price is posted, so its growth is divided by the time from
round to round (`postedSpan` in `src/tokens/rates.ts`, as for Ember).

## Fees and withdrawals

- Deposit and withdrawal fees are fields of the vault, in parts of 10,000: on 2026-12-24 nothing and
  0.14% for Multiply, 0.02% and 0.05% for SUI Prime. They come off the payment, not the price.
- A withdrawal is a request (`request_buffer`) that an operator settles, with no deadline on chain.
  The number waiting is shown; their size is in separate objects and is not read.
- The contract has no cap on deposits (its functions and both vaults' fields were looked through on
  2026-12-24), so the card says "No cap".

## Roles

One `vault::AdminCap` runs every vault: pause, fees, operators, curators, price sources, all at
once. Operators' caps run the rounds. The holders are read for the profile on `/apps/volo`.

DefiLlama's listing (`volo-vault`) counts Volo's SUI staking together with its vaults, so the
profile is sized by our own read of the two vaults (`src/profiles/own.ts`), from 24 December 2026.
Multiply's money sits in NAVI's main market, so it must not be added to NAVI's totals.
