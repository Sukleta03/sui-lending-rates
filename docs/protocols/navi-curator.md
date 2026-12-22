# NAVI Curator (NAVI's vaults)

Code: `src/tokens/navi-vault.ts`. Tests: `test/navi-vault.test.ts`. Listed on `/vaults`.

## What is read

Vaults are found by type (`navi_vault::Vault<T>`) once an hour. A share is a ledger entry inside
the vault, not a coin, so the vault's id stands for the share's coin type. Only the chain and the
package bytecode (version 3) are used.

## Share price

As `convert_to_assets` computes it:

```
price = (market balances cached at the last sync + idle balance + 10^6) / (total shares + 10^6)
```

The performance fee (5% of earnings) is added as new shares, so the price is already net of it. A
management fee exists in the code and is 0.

Balances change only at a sync (deposit, withdrawal, reallocation), so the price moves in steps.
The yield is therefore measured over 30 epochs, and "price last moved" is the last sync of a market
that holds money.

## Withdrawals

Withdrawal from the vault's default market is free. From any other market of the vault it takes
that market's penalty as extra shares (2% at the time of writing, 30% at most in the code). When
the default market holds little, leaving costs the penalty until the curator moves the money. The
penalty is not part of the yield, since it depends on when and how much is withdrawn. "Free" here
is about the fee: a busy market may still be unable to pay at once.

## Names

The vault object has no name. The vaults that NAVI's app names are listed by id in
`NAVI_APP_NAMES` (`src/site/vaults.ts`). Any other vault is named from its coin and the market that
holds most of its money ("NAVI USDC vault · eEARN/USDC"), so that name changes when the curator
moves the money. If two vaults get the same name, the next market is added, then the end of the
address.

## What the yield leaves out

A vault collects NAVI rewards from its markets and hands them out apart (`claim_reward`). They are
not in the share price, so the shown yield is lower than the full one.

## Roles

`AdminCap` (everything, including pause and market changes with no delay), curators (markets, fees
and the default market through a timelock; limits and penalties at once), allocators (move money
between markets), `EmergencyCap` (may record a loss on a market with `set_loss` and take rewards).
The holders are read for the profile on `/apps/navi-vaults`. No audit of the vault package was
found, and NAVI's bug bounty does not cover it.

The vaults' money also sits in NAVI markets, so it must not be added to NAVI's totals.
