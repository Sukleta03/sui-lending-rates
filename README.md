# Sui lending rates

A collector of lending rates on the [Sui](https://sui.io) blockchain, and the site that shows
them: **[suiaprcompass.com](https://suiaprcompass.com)** (Sui APR Compass).

It reads lending apps and vaults from on-chain objects and answers three questions:

- where a coin earns the most, with bonus rewards and the room left under the caps;
- where it is cheapest to borrow against a given collateral;
- what loops and vaults pay, at what risk, and for how much money.

Apps: Suilend, NAVI (with its isolated markets), Scallop, Current, Fluid and DeepBook Margin.
Vaults: Ember, Haedal Lending Vault, NAVI's and Volo's vaults and Bucket savings. It holds no
funds and sends no transactions.

## How it works

```
Sui node (gRPC) + Mysten GraphQL ─► readers ─► snapshot ─┬─► PostgreSQL (history)
                                                         └─► rates.json ─► static site
```

One pass reads every protocol with our own readers (no protocol SDKs or protocol APIs), prices
rewards with the apps' on-chain oracles, and reports what it could not read as a problem instead
of guessing. The site works out loops, sizes and costs in the browser from one small file. More in
[docs/architecture.md](docs/architecture.md).

## Quick start

You need [Node.js](https://nodejs.org) 24 or newer. There is no build step for the collector.

```
git clone https://github.com/Sukleta03/sui-lending-rates.git
cd sui-lending-rates
npm ci
npm ci --prefix site
```

**Tests and type checks** (no node, database or key needed):

```
npm test
npm run typecheck
npm run check --prefix site
```

**Run the site** from the data files in the repository, with no collector
(`npm ci --prefix site` is enough):

```
npm run dev --prefix site          # http://localhost:4321
npm run build --prefix site        # static files in site/dist
```

**Read the chain once** from a public Sui node, with no database:

```
npm run snapshot                   # open reserves as a table
npm run snapshot -- --all          # closed reserves too
npm run snapshot -- --json         # the whole snapshot
npm run export-site                # overwrites site/public/rates.json
```

`snapshot` exits with code 2 when a part could not be read, and lists what. To use your own node,
copy `.env.example` to `.env` and set `SUI_GRPC_URL`.

`npm run profiles` refreshes the app profiles from DefiLlama, and `npm run history` the daily
history from the chain (slow on a first run: [docs/loops.md](docs/loops.md#history-of-a-position)).

**Run the full collector** with PostgreSQL 16 and the
[TimescaleDB](https://docs.timescale.com) extension (2.18 or newer). Set `DATABASE_URL` in `.env`,
then:

```
npm run migrate
npm run collect -- --once          # one pass, stored
npm run collect                    # one pass a minute until stopped
```

On plain PostgreSQL, for development: `npm run migrate -- --without-timescale`, and set
`COLLECT_ALLOW_PLAIN_POSTGRES=1`.

## Layout

```
src/model.ts          the common shape of a snapshot
src/collect.ts        one pass over every protocol
src/collector/        the service loop and its background jobs
src/protocols/        one folder per lending app
src/tokens/           yields of staking tokens, dollar tokens and vault shares
src/vaults.ts         what each vault holds and how money gets in and out
src/rewards/          bonus programs and how much of them counts
src/swaps/            swap quotes and Ember's own ways into its shares
src/history/          the rates of every leg once a day
src/site/             the rates file, loop arithmetic, swap costs, ratings
src/profiles/         app profiles: DefiLlama, hand-kept facts, admin keys
src/social/           an optional bot that drafts posts
src/storage/          database, migrations, snapshot store
src/chain/            node and GraphQL access, past state
src/math/             rate math, fixed point, time units
src/cli/              commands
test/                 tests and fixtures of real chain objects
site/                 the website (Astro and React), a package of its own
site/worker/          the Worker that mails problem reports
deploy/               systemd units, scripts, database settings
docs/                 how it all works
```

## Documentation

- [Architecture](docs/architecture.md), [storage](docs/storage.md), [deploy](docs/deploy.md)
- [Rewards](docs/rewards.md), [token and vault yields](docs/tokens-and-vaults.md),
  [loops](docs/loops.md)
- [The site](docs/site.md), [the social bot](docs/social.md)
- Lending apps: [Suilend](docs/protocols/suilend.md), [NAVI](docs/protocols/navi.md),
  [NAVI Prime](docs/protocols/navi-prime.md), [Scallop](docs/protocols/scallop.md),
  [Current](docs/protocols/current.md), [Fluid](docs/protocols/fluid.md),
  [DeepBook Margin](docs/protocols/deepbook-margin.md)
- Vaults and tokens: [Ember](docs/protocols/ember.md),
  [Haedal](docs/protocols/haedal-lending-vault.md),
  [NAVI Curator](docs/protocols/navi-curator.md), [Volo](docs/protocols/volo-vaults.md),
  [Bucket](docs/protocols/bucket.md),
  [rcUSDp and USDY](docs/protocols/r25-usdy.md)
- [Adding a protocol or a coin](docs/adding-a-protocol.md)

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Report security problems as [SECURITY.md](SECURITY.md)
says. Third-party fonts, logos and data are listed in
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## Licence

Copyright (C) 2026 the Sui APR Compass authors.

The code and the documentation are free software under the GNU Affero General Public License,
version 3 only ([LICENSE](LICENSE)). In short: you may use, change and share them, and if you let
others use a changed version over a network, you must offer them its source.

**The name and the logo are not included.** "Sui APR Compass", its wordmark
(`site/src/lib/wordmark.ts`), the icons (`site/public/favicon.*`, `apple-touch-icon.png`) and the
preview picture (`og.png`) stay ours. Keep them in a copy you use to develop or to contribute; a
site you run for others needs its own ([what a fork must change](docs/deploy.md#what-a-fork-must-change)).
Fonts, logos of apps and coins, and data from others are listed in
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

The data published by the site is under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

## Not affiliated, not advice

This project is independent. It is not affiliated with or endorsed by the Sui Foundation, Mysten
Labs or any app, vault or token it lists. Figures can be wrong or out of date, and ratings are our
own opinion of open data. Nothing here is financial advice.
