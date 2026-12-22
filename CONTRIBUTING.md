# Contributing

Fixes and additions are welcome. A wrong number is the most useful thing to report: say which app,
which coin, what the site shows, what the app shows, and when.

## Setup

Node.js 24 or newer.

```
npm ci
npm ci --prefix site
```

No node, database or key is needed for the tests or the site. See the [README](README.md) for
running the collector.

## Checks to run

CI runs these on every pull request. Run them before you open one.

```
npm run typecheck
npm run check --prefix site
npm test
npm run build --prefix site
```

## Code style

There is no formatter or linter, so follow the file you are in.

- TypeScript, strict, run by Node without a build step: erasable syntax only, and imports name the
  `.ts` file.
- Two spaces, single quotes, semicolons.
- Pure math and parsing are kept apart from requests, so they can be tested on fixtures.
- Comments say why, not what: the rule, the on-chain quirk or the check behind a line. Every
  exported thing whose use is not obvious has a short doc comment.
- No guesses. A value that cannot be read is `null` or left out, with a problem line saying why.
  Never turn an unknown into 0.
- Markets, coins and programs are found on chain, not listed by hand, where the chain allows it.
- Text for readers is plain and short. No marketing and no advice.

## Verifying figures

A change to what a number means needs a check against the source, written in the pull request:

- compare with the app's own page at about the same time: rates, rewards, totals, caps, LTV,
  threshold and bonus, both sides of the reserve;
- where the contract stores the rate or a test operation exists (a mint, a withdrawal), compare
  with that too;
- say what you checked, when, and what differs.

Protocol SDKs may be used in tests as a cross-check, never at runtime.

## Fixtures and tests

- Fixtures in `test/fixtures/` are real chain objects as the node rendered them. Cut them down,
  but do not edit values.
- Tests use no network.
- Add a test for the failure path too: a missing field, a stale price, an unreadable table.

See [docs/adding-a-protocol.md](docs/adding-a-protocol.md) for a new app or coin.

## Documentation

Update the matching file in `docs/` in the same pull request. Describe how things work and why.

Never commit keys, tokens or `.env` files.

## Licence

The code is under [AGPL-3.0](LICENSE), and what you contribute is published under the same licence.
The name and the logo are not part of it: see the [README](README.md#licence). The data the site publishes is under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
