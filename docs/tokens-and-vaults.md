# Token and vault yields

Code: `src/tokens/`, `src/vaults.ts`. Tests: `test/token-rates.test.ts`,
`test/token-yields.test.ts`, `test/vaults.test.ts` and one file per vault provider.

A staking token, a dollar token or a vault share grows against its base coin. Lending apps do not
pay that growth, so it is measured here and added apart (`tokenApr`).

## Exchange rates

The rate (base coin per token) is computed from the token's on-chain state with the same
arithmetic as the deployed contract, read from its bytecode. Each rate was checked against the
token's market price or the protocol's own mint events. Where the two differ, the reason is noted
below. Rates are stored (`token_rate`, a row each time one changes), so a yield can be worked out
again later. The yields themselves are not stored.

| Token | Rate source | Note |
| --- | --- | --- |
| sSUI, iSUI, kSUI, mSUI, oshiSUI, flSUI, scaSUI | Spring standard | |
| haSUI | Haedal | records no refresh epoch |
| vSUI | Volo: `StakePool` and `Metadata<CERT>` | see below |
| stSUI | AlphaFi, a fork of the Spring standard | leaves flash-staked tokens out of the supply |
| afSUI | Aftermath: vault state and the treasury `Safe` | trades below its rate: unstaking is delayed or pays a fee |
| rcUSDp, USDY, sUSN | see [protocols/r25-usdy.md](protocols/r25-usdy.md) | |

vSUI: the deployed `cert` module leaves 157,564.8 vSUI out of the supply, although Volo's public
source says 0 (`VOLO_BURNED_CERT`). Without it the rate is about 0.8% too low.

## Staking yield

The yield (`apr`) is the rate at the last checkpoint of the latest completed epoch against the
rate at the last checkpoint 7 epochs earlier, scaled to a year and not compounded. Both reads are
past state from Mysten's GraphQL service (`src/chain/history.ts`). It is cached for the epoch.

- Staking tokens take in an epoch's rewards lazily, on first use in the next epoch. So both ends
  are epoch ends, and both must have taken in rewards during their own epoch
  (`last_refresh_epoch` or `active_epoch`). The window then holds exactly 7 reward steps over 7
  epochs.
- haSUI records no refresh epoch. It is read at all 8 epoch ends of the window, and a first or
  last step outside 0.5 to 1.5 times the window's mean step is refused: an update skipped at an
  edge would put the yield off by 1/7 or more. Skips caught up inside the window leave its total
  right and are accepted.
- A window refused for its edges (a skipped or late update) is moved back an epoch at a time, up to
  7, and the first sound one is used, with its own dates.
- A token with no sound window, a yield outside -1% to 15% a year, or an unreachable service gives
  `apr: null` and a problem line.

The yield is what the token keeps of its validators' rewards: vSUI takes a 10% fee on rewards,
for example.

A token is added only after its rate has been checked this way. Some tokens are left out because
their state is not refreshed for weeks, or their market price is 3% to 15% off the computed rate.

## Which coins have a yield of their own

`src/site/coin-kind.ts` sorts coins into kinds. A staking token or a dollar token with price
growth (`YIELD_DOLLARS`, plus vault shares whose base is a dollar coin) needs a measured growth. If
it could not be measured on a pass, the coin gets no growth part and no loops, rather than a
growth of 0.

A deposit of a dollar token that earns by price (USDY, or an Ember share in USDC such as eEARN or
PPLUS), or of a staking token (haSUI, vSUI, sSUI), shows the growth as a part of its own
(`SiteOffer.tokenApr`, "+ price growth"), the same growth the loops count.

## Vaults

`src/tokens/vault-providers.ts` lists the providers. Each one finds its vaults by type (Volo's
two are kept by id), once an hour, and describes each: size, room, queue, fees, where the money is.

| Provider | Vault type | Share price | Details |
| --- | --- | --- | --- |
| Ember | `vault::Vault<T, R>` | posted by the operator | [ember.md](protocols/ember.md) |
| Haedal | `vault_pool::VaultPool<T, LP>` | from balances in apps | [haedal-lending-vault.md](protocols/haedal-lending-vault.md) |
| NAVI Curator | `navi_vault::Vault<T>` | from balances in markets | [navi-curator.md](protocols/navi-curator.md) |
| Bucket | `saving::SavingPool<T>` | pool balance over shares | [bucket.md](protocols/bucket.md) |
| Volo | `vault::Vault<T>`, two by id | Multiply: from its loop on NAVI; SUI Prime: stated weekly by its curator | [volo-vaults.md](protocols/volo-vaults.md) |

Vault yields are measured over 30 epochs, because their prices move in steps. A rate that goes
down is shown as a negative yield. NAVI, Bucket and Volo shares are ledger entries, not coins:
the vault's id stands for the share's coin type.

`/vaults` lists vaults of $250k and up with a trusted price for their coin. A vault coin with no
oracle price is priced by a swap quote ([bucket.md](protocols/bucket.md#the-price-of-usdb)).
The history file keeps, once a day, the share price of each listed vault (`vaultRates`), when it
was posted (`vaultTimes`), and the exchange rate of vault shares that a lending market lists.
