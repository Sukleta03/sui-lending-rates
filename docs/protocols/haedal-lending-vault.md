# Haedal Lending Vault

Code: `src/tokens/haedal-vault.ts`. Tests: `test/haedal-vault.test.ts`. Listed on `/vaults`.

## What is read

Pools are found by type (`vault_pool::VaultPool<T, LP>`) once an hour. A pool takes the coin T,
issues the share LP and places the money in lending apps. The vault's source code is not public
(only audit reports), so the formula comes from the object's fields.

## Share price

```
price = pool assets / (shares in circulation + fee_recipient_shares)
```

Assets are the balances in each app as cached at the last sync, plus dust. The fee shares are fee
already charged but not yet claimed; they sit outside the supply counter and count in the price
(without them it would be about 0.2% too high). Checked against two deposits: the minted shares
matched to the unit.

An operator syncs the balances; the pool accepts a balance up to 2 hours old. The price therefore
grows in steps, and the yield is measured over 30 epochs. Unlike Ember, the price is not declared:
it is built from balances in lending apps, and a withdrawal from such an app is limited by its free
liquidity. "Price last moved" is the oldest sync of an app that holds money.

## Fees

The performance fee (10%, 1% to 2% for the small "-K" pools) is taken as new shares, so the shown
yield is net of it. The management fee is 0 (capped at 5%).

## Where the money is

The card shows the split across apps, with links to their profiles. App numbers in the pool object
(1 Cetus, 2 Suilend, 3 Scallop, 4 NAVI, 5 AlphaLend, 6 Current, 7 Cetus CLMM, 255 idle) are decoded
from the types in `protocol_configs`; this is not documented and may change. An unknown number shows
as "app <number>". The risk of a pool is mostly the risk of the apps it uses, plus the vault's own.

## Roles

Roles are in the `acl` tables of the pools and in `emergency_acl`. The admin may pause, cap
deposits, recall money into the reserve (`AdminRecallStarted`) and record a loss; such actions show
in the admin log. There is no timelock. Audits and the bounty, with sources, are in
`src/profiles/facts.ts`. The bounty covers only the haSUI and haWAL products.
