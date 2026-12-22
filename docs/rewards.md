# Bonus rewards

Code: `src/rewards/`. Tests: `test/reward-counting.test.ts`, `test/merkl.test.ts` and the reward
parts of the protocol tests.

## How a program is priced

The APR of a program is its emission over a year, in dollars, over the size of the side it pays.
The reward coin's price comes from the protocol's own on-chain data (see each file in
[protocols/](protocols/)):

- Suilend: the reward coin's own reserve, in the same market if it has one, otherwise the largest
  Suilend market that lists it, and only while that reserve accepts deposits and its price is at
  most 24 hours old.
- NAVI: the oracle price of the coin, at most 24 hours old.
- Scallop: the oracle price; an sCoin is the coin's price times its supply index.
- Current: the coin's price in the same market, else in any Current market.

A program paid in a coin without a trusted price gets `apr: null` rather than a guess. A reserve
with a wound-down cap keeps a placeholder price (a meme coin showing $1), which is why such
reserves, like those with an old price, are marked `priceTrusted: false` and stay out of dollar
totals.

## How much of a program counts

A bonus may be a one-day promotion or a standing program renewed every two weeks, and today's APR
alone does not tell them apart. The same rule applies to every app (`src/rewards/counted.ts`).

Every program belongs to a **line**: app, market, coin, side and reward coin. A program that
replaces an ended one continues the line. A line counts for the larger of two shares of a 30-day
window:

- **back**: the share of the last 30 days the line paid at least today's rate. The line's emission
  at the end of each of the last 30 epochs is read from past chain state (the same objects, read at
  an old checkpoint through the GraphQL service). Each day is capped at today's emission;
- **ahead**: the share of the next 30 days the program is funded for, where it states an end
  (Suilend programs, Scallop points). NAVI rules state none, so for them only the past counts.

So a program paid for months counts in full, a new one-day promotion counts for about 1/30 of its
APR, and a new program funded for a year counts in full. The site, its loops and its deposit
tables use the counted APR (`countedApr`). Today's APR stays in `apr`, and both go to the site,
per program, with its end.

When several programs run on one line at once, the emission the history backs goes first to the
program funded longest, as the one most likely to be what was paid all along.

Past days never change, so they are read once per process (the first pass takes about 20 seconds
longer). A day whose state cannot be read is left out of the average and reported. If a
protocol's history cannot be read at all, its lines keep their last counted shares. Without one, a
program with an end counts for the part of the window it is funded for, and a program without an
end counts in full. A problem line says so.

Observed on 2026-12-09: most programs had paid all month; a USDC program on Suilend's hBTC counted
67%, NAVI's vSUI reward on USDSUI debt 78%.

Nothing about the programs is listed by hand: Suilend and NAVI list them in their own objects, and
Scallop's are found by type. A problem line is what needs a person: a program whose state cannot
be parsed, a reward coin without a price, history that cannot be read.

## Rewards paid off chain (Merkl)

Some rewards are paid by [Merkl](https://merkl.xyz), a distributor that pays on top of an app's own
rate by rules kept off chain. On chain a campaign is only a deposit of its budget; its rate,
dates and target are in Merkl's public API, which is read as a third-party source
(`src/rewards/merkl.ts`). Fluid pays its USDC lenders this way.

- Only campaign kinds the code knows are read (`FLUID_SUI_LENDING`). Private, hidden, ended and
  whitelisted campaigns are left out. A campaign whose target, rate or dates cannot be read is
  left out with a problem.
- The API (`/v4/campaigns`, Sui is chain 5, no key) is asked again every 10 minutes. If a read
  fails, the last answer is used for at most 6 hours, with its problems repeated. One request takes
  at most 100 campaigns; a full answer is reported as possibly cut short.
- The chain holds no record of what was paid, so the "back" share comes from the campaign's own
  start. A renewal on the same rate terms, starting within an hour of the previous end, continues
  it. Otherwise a short renewal would look like a new one-day promotion.
- The 180-day history has no Merkl rewards.
