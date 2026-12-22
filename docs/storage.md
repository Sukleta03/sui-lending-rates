# Storage

Code: `src/storage/`. Tests: `test/storage.test.ts`, `test/recording.test.ts`,
`test/postgres.test.ts`.

The store is PostgreSQL with the TimescaleDB extension. The history of rates is the point of the
project, and replaying loops over it needs it queryable.

Only the collector and `npm run migrate` use the database. `npm run snapshot`,
`npm run export-site` and the site work without it.

## Tables

| Table | One row per | Notes |
| --- | --- | --- |
| `collector_pass` | pass | reserve count, read time, problems of the pass, the epoch and the checkpoints around it; an empty pass is stored too, so a gap is explained |
| `reserve` | protocol, market, coin | gives the short `reserve_id` the samples use |
| `coin` | coin type | symbol, name, decimals, icon |
| `reserve_sample` | reserve and pass | price, balances, rates, indexes, reward totals, caps, limits, risk parameters, fees, user counts |
| `reward_sample` | reward program and pass | coin, APR, start and end, emission per year, budget |
| `market_sample` | market and pass | number of accounts, market-wide outflow limit and its use, bad debt |
| `reserve_rate_model` | change of a reserve's curve | written only when the curve differs from the previous one |
| `token_rate` | change of a token's exchange rate | written only when the rate differs from the previous one |
| `pair_mode` | change of a pair's special terms | LTV, threshold and bonus for one collateral against one debt |
| `raw_archive` | hour | gzip of the JSON of every object the pass read |

The three sample tables are TimescaleDB hypertables in 7-day chunks, compressed (columnstore,
segmented by reserve or market) once a chunk is 7 days old. At one pass a minute this is a few
hundred thousand rows a day.

## What a pass records

Beyond what the pages need today, a pass keeps what later features are likely to ask for. A value
a protocol does not have is NULL, never a guess.

- Where the chain was: the epoch and the checkpoints just before and after the pass, so stored
  values can be matched to on-chain events.
- Interest indexes of both sides. Interest earned or paid between two moments is the ratio of two
  indexes, exact even across gaps in the samples.
- Caps as set (in coins and, on Suilend, in dollars), next to the room left under them.
- Outflow limits and how much of them is used: per market on Suilend, per coin on Scallop.
- The borrower's total liquidation loss next to the liquidator's bonus.
- Collateral held apart from the lending pool, and its cap (Scallop).
- Fees the protocol holds, the smoothed oracle price (Suilend), the flash loan fee where known.
- Supplier and borrower counts per reserve (NAVI) and accounts per market.
- Reward programs with their emission in raw units and their budget, so a reward APR can be
  recomputed against another price or balance. An emission that could not be computed is NULL,
  never 0, which would read as a program that pays nothing.
- Pair modes: special terms between two assets (NAVI e-mode and the like).
- Once an hour, the raw JSON of every object read (about 1 MB, 0.2 MB compressed, under 2 GB a
  year). A field nobody parsed can be recovered from it at hourly resolution.
  `RAW_ARCHIVE_INTERVAL_SECONDS` changes the period; 0 turns it off.

A pass is stored in one transaction: all or nothing. A second pass for a timestamp that is already
stored writes nothing. A reserve with a non-finite number, or listed twice, is dropped and named
in the pass's problems instead of failing the pass.

## Migrations

`npm run migrate` applies what is missing, in order. An applied migration is never edited.

1. The base tables.
2. TimescaleDB: hypertables, columnstore and the compression policy. Needs TimescaleDB 2.18 or
   newer.
3. `reward_sample.emission_raw_per_year` may be NULL.

On a plain PostgreSQL (for development), `npm run migrate -- --without-timescale` skips migration
2, and `COLLECT_ALLOW_PLAIN_POSTGRES=1` lets the collector run there. Such a database keeps raw
rows without compression.

## Tests

The tests run the migrations and the writes against an embedded PostgreSQL (PGlite), partly
through the real `pg` driver over the wire protocol. PGlite has no TimescaleDB, so migration 2 is
checked only on a real database (it has run on TimescaleDB 2.32). Continuous aggregates (hourly
and daily rollups) are not built.
