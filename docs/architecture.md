# Architecture

The project reads lending markets and vaults on Sui and answers three questions:

1. Where does a coin earn the most, with bonus rewards and with the room left under the caps?
2. Where is it cheapest to borrow a coin against a given collateral?
3. What do loops and vaults pay, at what risk, and for how much money?

It holds no funds and sends no transactions. It only reads and calculates.

## How data flows

```
Sui node (gRPC)  ─┐
Mysten GraphQL   ─┤  protocol readers ─► Snapshot ─┬─► PostgreSQL (history of every pass)
Merkl, Cetus     ─┘  token rates, vaults           └─► rates.json, history.json ─┐
DefiLlama        ───  app profiles ──────────────────► protocols.json ───────────┴─► static site
```

- A **pass** reads every protocol once and builds one `Snapshot` (`src/collect.ts`,
  `src/model.ts`). The collector service runs a pass every minute and stores it
  ([storage.md](storage.md)). `npm run snapshot` prints one pass and `npm run export-site`
  writes the site's rates file from one.
- The **rates file** (`src/site/types.ts` is its shape, shared with the site) is what the pages
  show ([site.md](site.md)). The pages compute loops, sizes and costs in the browser from it
  ([loops.md](loops.md)).
- The **social bot** reads the published site, not the chain ([social.md](social.md)).

## What is read, and how

- **Node.** The gRPC client of `@mysten/sui`. JSON-RPC is not used, because Sui is retiring it.
  `SUI_GRPC_URL` names the node; without it the public mainnet endpoint is used.
- **Objects as JSON.** Readers take the node's JSON rendering of Move objects rather than BCS
  layouts. They take only the fields they need, so a field a protocol adds later does not break
  them. A missing or retyped field fails with its path.
- **Found by type.** Markets, vaults, reward programs and admin caps are found by their Move
  type through Mysten's public GraphQL service, so a new one is seen without a code change. A
  finding is kept for an hour. When the service fails, the last finding is used and a problem
  says so.
- **Past state.** The node does not serve old state. `src/chain/past.ts` wraps the gRPC client
  so that object reads return the objects as of a given checkpoint, read from GraphQL. The same
  readers then produce a past day exactly as they produce today. Token yields, reward history
  and the daily rate history use this.
- **Only our own readers.** Protocol SDKs are not used. Protocol websites and APIs are not used
  for rates.
- **Prices** are the oracle values the protocols store on chain. The exceptions are stated where
  they occur: swap costs and a vault coin with no oracle price are quoted through the public
  Cetus aggregator.
- **Third-party sources**: Merkl's public API for one reward program paid off chain
  ([rewards.md](rewards.md)), DefiLlama's public API for app profiles, and public Ethereum nodes for
  the price Ondo redeems USDY at ([protocols/r25-usdy.md](protocols/r25-usdy.md#usdy)).

## Load on the node

The node may serve other clients, so a pass must not burst. At most 8 requests are in flight at
once (`MAX_REQUESTS_IN_FLIGHT` in `src/chain/client.ts`), and a request fails after 20 seconds,
so a stalled connection fails its pass instead of holding it. Readers that walk many small
tables use `limitedClient` (NAVI 6 at a time; Current, Fluid and DeepBook Margin 4), which also
retries a request the node turns away for its rate limit after 1, 3 and 8 seconds.

Measured against a local node on 2026-12-11: a cold pass sent about 950 requests (about 735 to
the node, 12 ms each on average, about 210 to the GraphQL service, 1 to Merkl) and took 40 to
55 seconds. A warm pass took about 2 seconds.

## Problems, not guesses

A part that cannot be read does not stop the rest. It adds a **problem line** to the snapshot,
and the value is left out or `null`, never guessed. Problem lines are the signal that a person
should look: a reward program whose state cannot be parsed, a coin without a price, history
that cannot be read.

A price older than 24 hours is not trusted (`priceTrusted: false`). Such a reserve values no
rewards, adds nothing to dollar totals and is not listed on the site, unless it is a slow dollar
token's on Current that still agrees with the token's own rate ([protocols/current.md](protocols/current.md#prices)).

## Code layout

```
src/model.ts               the common shape of a snapshot
src/collect.ts             one pass over every protocol
src/collector/             the service loop, one stored pass, the background history and profile jobs
src/protocols/index.ts     every protocol with its reader and main market
src/protocols/<name>/      one folder per protocol: constants, discovery, parsers, mapping, reader
src/protocols/price-sources.ts  which price feed each app prices a coin from
src/tokens/                exchange rates and yields of staking tokens, dollar tokens and vault shares
src/vaults.ts              what each vault holds and how money gets in and out
src/rewards/               reward programs: emission, line keys, counting, Merkl
src/swaps/                 swap quotes (Cetus) and Ember's own ways into and out of its shares
src/history/               the rates of every leg once a day
src/site/                  the rates file: shape, selection, writer, loop arithmetic, swap costs, ratings
src/profiles/              app profiles: DefiLlama, hand-kept facts, admin keys and changes
src/social/                the bot that drafts posts
src/storage/               database interface, migrations, snapshot store
src/chain/                 node and GraphQL access, past state, findings by type
src/math/                  pure rate math, fixed point, time units
src/cli/                   commands
test/                      Vitest tests and fixtures of real chain objects
site/                      the website, a separate package (site/worker answers the report form)
deploy/                    server units, scripts and PostgreSQL settings
```

## Stack

- TypeScript everywhere, Node.js 24 or newer, run without a build step (erasable syntax only).
- Collector runtime dependencies: `@mysten/sui` and `pg`. The social bot also uses
  `@anthropic-ai/sdk` and `@resvg/resvg-js`.
- Storage: PostgreSQL with TimescaleDB.
- Site: Astro with React for the interactive parts, published as static files. It has its own
  `package.json`, so its dependencies do not reach the collector.
- Tests: Vitest.
