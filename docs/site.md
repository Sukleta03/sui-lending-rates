# The site

[suiaprcompass.com](https://suiaprcompass.com), called **Sui APR Compass**. `site/` is a separate
package (Astro with React) built into static files. Loops are the main thing; plain deposit rates
are a side page. Tests: `test/site-*.test.ts`.

The project is independent and not affiliated with the Sui Foundation or Mysten Labs, and every
page says so.

## Commands

```
npm run export-site         # one chain read, writes site/public/rates.json; needs no database
npm run history             # fills site/public/history.json from the chain
npm run profiles            # writes site/public/protocols.json from DefiLlama
npm ci --prefix site
npm run dev --prefix site       # http://localhost:4321
npm run build --prefix site     # static files in site/dist (set SITE_URL for an indexable build)
npm run check --prefix site     # type check
```

The repository carries data files in `site/public/`, so the site runs without any collector.

## Pages

- `/` has one block per family of coins (`GROUPS` in `site/src/core/data/strategy.ts`:
  stablecoins, SUI, WAL, bitcoin, ether): the most its loops pay, the highest leverage, the coins
  and apps that take part. A family whose best loop pays under 1% a year gets no block.
- `/loops/<group>` lists every loop of the family at the highest leverage the apps allow: what it
  pays next to a plain deposit, leverage, health factor and the size it fits.
- `/loop/<slug>` is one loop: a diagram of the path the money takes, what it pays at each
  leverage, what the result is made of (a coin's own growth as "Price growth" apart from
  interest), and a position to try with an amount and a leverage slider. It ends with "Related
  loops". The position is a preview; the site opens nothing.
- `/borrow` compares what a loan costs: per coin, every market that lends it, cheapest first after
  bonus rewards, with the interest and the rewards apart, the one-time fee, the room left and the
  collateral it takes. `/borrow/<slug>` is one coin (at least two markets lend it at build time)
  with its average past cost. `/borrow/against-sui` and `/borrow/against-btc` are stablecoin loans
  with that collateral, with a calculator of the yearly cost (less what the collateral earns) and
  the liquidation price. Terms are the pair's own where the app has a mode for it, borrow weights
  counted (`borrowTerms` in `site/src/core/views/borrow/terms.ts`). Coins whose debt grows by
  their own yield are left out, and so is a market with under $1,000 to lend.
- `/earn` compares plain deposit rates: which app pays the most for a coin, how the rate splits
  into interest, rewards and price growth, and how much room is left. It lists coins at least two
  apps take, and coins that earn by price (staking tokens, dollar tokens) even where one app
  takes them. A deposit that pays under 0.005% is no offer.
- `/vaults`: see below. `/apps` and `/apps/<id>`: see below. `/about`, `/privacy`, `/terms`,
  `/report`. `/styleguide` shows every component and is kept out of search.

The loop arithmetic is in [loops.md](loops.md).

## The rates file

The pages show one small file, `rates.json`; `src/site/types.ts` is its shape, shared with the
site's code (`site/src/core/backend.ts` is the only file of the site that imports from `src/`).

It covers every market of each protocol, with reserves that have a trusted price and at least $250k
supplied. It holds deposit offers per coin (`coins`), every coin of every app with its lending,
borrowing and collateral terms (`legs`), pair modes (`pairs`), side markets (`markets`) and
vaults (`vaults`). Two coins with the same symbol are reduced to the larger one.

<a id="markets-as-apps"></a>
**Side markets are apps of their own** (NAVI Prime, Suilend and Current markets). App counts and
the loop table's "One app / Two apps" filter count a side market as its app, and a cross-loop
between two markets of one app is labelled as a loop across two markets of that app.

The file is built into the pages, and an open page fetches it again every minute, so publishing a
newer file is enough to update every visitor. A tab in the background skips the fetch and catches
up when shown. A file that changes nothing but its time is not worked out again. Dollar amounts
print with one decimal below ten of a unit ($1.5K, $4.3M) and whole above ($68K, $68M); upper
limits (room, size limits) are rounded down. The page prints the file's age while it is under seven
minutes old (`LIVE_WITHIN_MS`: the 5-minute upload plus the collector's pass), and its time
otherwise.

## Vaults

`/vaults` shows Ember vaults, Haedal Lending Vault pools, NAVI vaults, two Volo vaults and
Bucket's savings pool apart from lending rates, grouped by the coin they take, the largest first, with no sorting by
yield. Each card has:

- the share price's growth over the last 30 epochs as a yearly figure, and a chart of the share
  price over 180 days (`history.json`);
- dollars held, where the share price comes from and when it last moved;
- how withdrawals work (a queue the operator pays, with what is waiting; or at once, with what can
  leave now), room left under the cap or "Paused", the fee, and where the money is.

A vault is shown when it holds at least $250k at a price the apps' oracles trust (the median of
every market's trusted price for its coin). The facts come from the vault objects each pass reads
(`src/vaults.ts`, `src/site/vaults.ts`). They are not stored in their own tables, only in the raw
archive. Details per provider: [tokens-and-vaults.md](tokens-and-vaults.md#vaults).

## App profiles

`/apps` lists the apps by kind (lending and vaults) and `/apps/<id>` shows one, as facts without
verdicts: money held and how it moved, how much of each pool can be withdrawn now, audits, bug
bounty, incidents, price sources, income and funding, who holds the admin keys and what the admins
changed lately. Code: `src/profiles/`.

- The facts come from `site/public/protocols.json`, which `npm run profiles` writes from
  DefiLlama's public API (no key, a few requests). The collector refreshes it once a day, and an
  hour after a failed run. A part whose request fails keeps its last known value, with a problem.
- Named audits, bounties and notes that DefiLlama lacks are kept by hand in
  `src/profiles/facts.ts`, each with its source link. An incident in another product of the same
  team is shown as such.
- DeepBook Margin has no DefiLlama listing, and Volo's counts its SUI staking together with its
  vaults: both are profiled from our own reads
  (`src/profiles/own.ts`).

**Who runs an app** comes from the chain through Mysten's public GraphQL
(`src/profiles/control.ts`):

- Admin rights on Sui are objects (caps). They are found by their type in the app's own package,
  which the type of a known root object names; no cap id is kept. The transactions that touched a
  cap are the admin log.
- The first signature of the holder's latest transaction tells one key from a multisig and gives
  its k of n (unknown for an owned cap whose holder sent nothing). The transaction that published
  the newest package version names who upgrades the code.
- Current and Fluid keep their caps inside a shared governance object, found by type. Whoever
  sends its transactions is a key holder. A proposal (`wish_*`, `schedule_*`) changes nothing and
  is skipped; its execution is shown.
- Vault providers keep some roles as addresses inside their objects. These are read by type
  (Ember's `admin` and `operator`, Haedal's `acl` tables) and each holder is shown by role. Only
  known admin functions of theirs are shown (up to 300 transactions per run, 180 days back).
- Each admin function is translated into a plain title and what it means for a depositor
  (`src/profiles/changes.ts`, `change-kinds.ts`). An unknown function is shown by name. Old and new
  values are not decoded. Each run reads the last 40 transactions per cap and keeps 180 days, at
  most 60 changes.

Observed on 2026-12-10: the admin rights of NAVI, Scallop, Current, Fluid, Bucket and NAVI's vaults
sat with multisigs (NAVI's vaults also with one single curator key), those of Suilend and Ember with
single keys, and Haedal had one multisig among single keys. Current and Fluid delay changes through
a timelock. The site shows the current state.

## The rating

`src/site/trust.ts` adds seven open factors to 100 points. The site shows three bars (Strong from
75, Fair from 55, Weak below), the score on each profile and every loss of points with its factor.
A fact not found or not read gets half of its points and is marked "not known". `/apps/rating`
states the rules in words (`site/src/core/views/rating/copy.ts`; change it together with
`trust.ts`).

| Factor | Points | Rule |
| --- | --- | --- |
| Admin keys | 20 | settings (10) and code upgrades (10), each by its weakest signer: one key 0, two signatures 5, three or more 8, and 2 more behind a timelock (kept by hand in `facts.ts`). Keys that only pause or keep balances in step are left out. An unread holder gets half unless a known key scores lower |
| Track record | 20 | age 10, full at three years; a team's earlier product counts its years at half where that gives more. Incidents of the last three years 10: in the app on Sui 4, and 1 more per 1% of its TVL lost net of what was returned or covered; elsewhere in the team 2 |
| Security reviews | 15 | audit firms 8 (one 3, two 6, three or more 8), bug bounty 4 (full at $100K; 2 with no stated top reward), public source code 3 (not known 1.5) |
| Liquidity | 15 | pool by pool, live: a pool a quarter or more free counts in full, a tighter one in proportion, weighted by dollars. A vault paid at once counts in full, a queue paid by the operator half |
| Size and stability | 15 | TVL on a log scale 9 ($1M 0, $1B 9) and its 90-day change against all of Sui 6 (0 at half of the chain's move); under 90 days of TVL known: 3 |
| Price sources | 10 | one 5, two 8, three or more 10; a vault's share price from holdings 10, posted by the operator 5 |
| Income | 5 | fees kept over 30 days on a log scale ($10K 0, $1M 5); not reported 2.5 |

The rating is our own opinion of open data, not the final word and not advice.

## Share cards

"Share" sits by a loop's position and by the finder's deposit button. It opens a dialog with a
1080 by 1350 picture drawn in the browser on a canvas (`site/src/lib/share-card.ts`), the post's
words to edit, and buttons for the device's share menu, Telegram and X (words and link only),
download, copy the picture, and copy the words and link. `site/src/core/views/share.ts` decides
what the card says and where the link goes: `?x=<leverage>&d=<amount>` on a loop page,
`/earn?coin=<symbol>&d=<amount>` for a deposit. "Show my amounts" off draws the card at the
page's starting amount (about $1,000) with no amount of the visitor's in the picture, the words or
the link. Every card prints the rates' time and "Not financial advice". Nothing is sent to us. On
a phone the dialog is a bottom sheet.

## Logos

`site/public/icons` holds 128 px PNG files listed in `site/src/core/data/icons.json`. Coin logos
come from the address in each coin's on-chain metadata, or else from DefiLlama's icon host or
another public gateway; app logos from DefiLlama's icon host. A coin without a file gets a mark
drawn in `site/src/ui/Logo.tsx` until its file and its line in `icons.json` are added by hand
([adding-a-protocol.md](adding-a-protocol.md#adding-a-coin)). See
[../THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md).

## Search engines and answer engines

- Every loop has its own page that reads without scripts: `/loop/<slug>`, the slug from the loop's
  id (a coin whose symbol differs from another's only in case gets the first hex digits of its
  address). Loops are built for the rates at build time. One that appears later is drawn by the
  not-found page, which static hosts serve for any missing address. A loop that the fresh rates do
  not have either sends the browser to the family page of its first coin, or home. This runs in
  the browser: a server redirect would need the loops worked out per request.
- The old address `/loop?s=<id>` sends the browser to the loop's page and is kept out of search.
- Titles and descriptions carry no live figures, so they do not go stale between builds. Titles
  get " | Sui APR Compass" only when the whole stays within 60 characters (`withSite`). Their
  wording follows search queries ("lending rates", "looping", "yields"); they do not say APY,
  since the figures are not compounded.
- **`SITE_URL` at build time** is the site's address. Only with it do pages carry a canonical
  address, Open Graph tags and schema.org data, and only then do `robots.txt` and `sitemap.xml`
  invite crawlers. A build without it is noindex everywhere.
- Link previews: a loop's page and a coin's page show their own share card with amounts off. The
  build draws it in Node (`@napi-rs/canvas`, `site/src/lib/og-card.ts`) as `/og/loop/<slug>.png`
  (1080 by 1350, `og:image`) and `/og/x/loop/<slug>.png` (1200 by 630, `twitter:image`), and the
  same for `/earn/`. That is about 90 MB a build. Every other page shows `og.png`.
- Pages are `name.html`, linked without a trailing slash, which Cloudflare serves as `/name`.
  `site/public/_headers` caches `/_astro/` for a year and keeps the JSON data files out of search
  with `Access-Control-Allow-Origin: *`, so other sites may fetch them.
- Sitemap `lastmod` and schema.org `dateModified` are the time the page's data was read, equal to
  the first `<time datetime>` in its `<main>`.
- The sitemap lists the home page, each loop group with a loop, every loop page, `/earn` and a page
  per coin, the borrow pages, `/vaults`, `/apps` and the profiles, `/about`, `/privacy` and
  `/terms`.
- So that answer engines can quote a page: each indexable page opens with a dated sentence that
  answers its question, every date has its year, each figure is printed once as text, and the
  page's JSON comes after `<main>`. `robots.txt` names search and AI crawlers and lets them in, and
  `/llms.txt` lists the main pages and data files. `site/scripts/check-agent-view.mjs` runs after
  every build and fails it on a figure printed twice, an indexable page without a dated lead,
  `<main>` past 64 KiB or dates that disagree.

## Privacy and terms

`/privacy` and `/terms` (words in `site/src/core/views/legal.ts`, dated by `LEGAL_UPDATED_MS` in
`site/src/core/data/seo.ts`; change the date with any change of words) say what is true: no
cookies; visit counts by Cloudflare Web Analytics without cookies (its beacon is the only script
from another host); no other analytics, no third-party fonts or images, no referral links, no
wallet connection; one problem-report form; in the browser only the reader's theme choice
(`localStorage` key `theme`). There is no cookie banner, since the one stored item is a setting
the reader asked for. Anything that changes these facts needs both pages updated first.

The site publishes its data under CC BY 4.0.

## Look

"The Paper": a financial newspaper in two inks on cool newsprint, ink and Sui blue, with red only
for risk. Tokens are in `site/src/styles/tokens.css`; fonts are Sofia Sans Extra Condensed (heads
and figures), Newsreader (text) and IBM Plex Mono (data), bundled with the site. The wordmark is
`site/src/lib/wordmark.ts`, generated by `site/scripts/letter-wordmark.mjs`.

`site/src/core` holds what the pages say (data, words and pure view models, no markup);
`site/src/ui`, `viz`, `components` and `pages` draw it. Motion is in `site/src/motion` and the
components' CSS. Every page reads without scripts, and every motion has a still form for visitors
who ask for reduced motion. A night edition follows the system colour scheme; a button cycles
Auto, Dark and Light (`site/src/lib/theme.ts`). `test/site-theme.test.ts` checks the contrast of
every colour pair in both themes. A "Found a bug?" badge, a "Wrong number?" link after each dated
line and a footer link open one report dialog; without scripts they lead to `/report`.

Not checked: Safari and Firefox.
