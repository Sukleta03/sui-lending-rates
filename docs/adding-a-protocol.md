# Adding a protocol, a vault provider or a coin

## A lending protocol

Readers are our own and read on-chain objects only. Protocol SDKs and protocol APIs are not used
for rates. The compiler points at most of these places once the id is in the list.

1. Add its id to `PROTOCOL_IDS` (`src/model.ts`).
2. Add a folder `src/protocols/<name>/` and its entry in `src/protocols/index.ts` (the reader and
   the main market). The usual files:
   - `constants.ts`: package and root object ids;
   - `discovery.ts` (where needed): find objects by type, not by a list of ids;
   - `parse.ts`: turn the node's JSON into raw types, failing with the field's path;
   - `reserve.ts`: pure mapping from raw types to the common snapshot;
   - `reader.ts`: the requests.
3. Who controls it: `CONTROL_SOURCES` in `src/profiles/control.ts`.
4. Its DefiLlama listing in `src/profiles/sources.ts`, or a profile of its own in
   `src/profiles/own.ts`. Audits and other hand-kept facts, with a source link each, go in
   `src/profiles/facts.ts`.
5. Its name, link and colour in `LENDING_APPS` (`site/src/core/data/apps.ts`), and a logo (see
   below).
6. If its on-chain objects say which price feed a coin uses, see `src/protocols/price-sources.ts`.
7. Tests and fixtures (below), and a file in `docs/protocols/`.

## A vault provider

Add it to `VAULT_PROVIDER_IDS` and `VaultAppId` (`src/model.ts`), write its reader in
`src/tokens/` and register it in `src/tokens/vault-providers.ts`, add it to the same profile
tables as above, and to `VAULT_APPS` in `site/src/core/data/apps.ts`.

## Tests and fixtures

- A fixture is a real chain object as the node rendered it, saved in `test/fixtures/`. Cut it down
  to what the test needs, but do not edit values. Say in the test when it was taken.
- Test the parser and the mapping on the fixture. Assert numbers you checked against the chain or
  the app, not numbers copied from your own code's output.
- Test the failure paths: a missing field, a stale price, an unreadable table.
- Tests use no network. Readers are tested with a small fake of the node's client.

## How to check figures

Compare with what the app itself shows, at a time close to your read, for each side of each
reserve: rates, rewards, totals, caps, LTV, threshold and bonus. Where they differ, find out why
and write it in the protocol's doc. A rate that the contract stores on chain is the best check.

## Adding a coin

Coins of a market are found automatically, with symbol and decimals from on-chain metadata. A
few things are by hand:

- **Logo**: a 128 px PNG in `site/public/icons/`, and its line in
  `site/src/core/data/icons.json`. Without one the site draws a mark. Use the logo only to name
  the coin, and prefer the address in its on-chain metadata.
- **Kind**: `src/site/coin-kind.ts` sorts coins by symbol (SUI, staking token, stablecoin,
  bitcoin, ether, other). Loops pair coins of one kind, so check the result. A dollar token whose
  price grows must be added to `YIELD_DOLLARS`.
- **Yield**: a staking or dollar token with its own yield needs an entry in `src/tokens/rates.ts`.
  Read the rate from the contract's state with the contract's own arithmetic, and check it against
  the market price or a mint or burn event before you add it. Add a fixture and a test
  (`test/token-yields.test.ts`).
