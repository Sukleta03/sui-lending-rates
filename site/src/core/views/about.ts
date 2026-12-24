import { MIN_SUPPLIED_USD, SHARE_OF_OPEN_LTV, TRUST_LEVELS, TRUST_MAX, type SiteProfiles, type SiteRates } from '../backend.ts';
import { appHrefOf, appOf, homeOf, LENDING_APPS, VAULT_APPS } from '../data/apps.ts';
import type { DatedText } from '../data/format.ts';
import { ABOUT_PATH, DATA_CADENCE, DATA_LICENCE, PRIVACY_PATH, SITE_CONTACT_EMAIL, SITE_X, TERMS_PATH } from '../data/seo.ts';
import { allLoops, GROUPS, hrefOfGroup, LISTED_LOOP_TEXT, hrefOfLoop, loopsOf } from '../data/strategy.ts';
import { APP_PAGE_INDEX, APPS_LIST_META } from './apps/copy.ts';
import { appSitemapPaths } from './apps/list.ts';
import { NOT_AFFILIATED, SITE_NAME } from './chrome.ts';
import { AGAINST_BTC_PAGE, AGAINST_SUI_PAGE, BORROW_PAGE, BORROW_PATH, borrowPaths } from './borrow.ts';
import { coinPagesOf, earnCoinsOf } from './earn/coin-pages.ts';
import { EARN_PAGE } from './earn/copy.ts';
import { PRIVACY_PAGE, TERMS_PAGE } from './legal.ts';
import { RATING_PAGE } from './rating/copy.ts';
import { ratingLlmsLines } from './rating/view.ts';
import { groupPageView } from './loop-table.ts';
import { contactRuns, link, list, p, type ProseSection, type Run } from './prose.ts';
import { VAULTS_PAGE } from './vaults.ts';

/**
 * What the site says about itself: the /about page (what it is, where every number comes from,
 * the data files and their licence), the list of pages search engines are asked to index, and
 * llms.txt for agents. Words and rules only, no markup.
 */

/** The least a listed reserve or vault holds, as the page's sentences write it. */
const LEAST_SUPPLIED = `$${MIN_SUPPLIED_USD / 1000}k`;

export type { Run };

// ---------- the pages that are indexed ----------

/**
 * Every page that asks to be indexed, as its own page decides (its `index` flag): the sitemap and
 * llms.txt list exactly these. Pages left out: the old loop address, the not-found page, the
 * styleguide, and any page whose flag is false.
 */
export function indexedPaths(rates: SiteRates, profiles: Pick<SiteProfiles, 'protocols'>): string[] {
  // An app's page is in search only with a profile to show (`appPageIndexed`).
  const [appList, ...appPages] = appSitemapPaths(profiles);
  return [
    '/',
    ...GROUPS.filter((group) => groupPageView(group.id, rates).index).map(hrefOfGroup),
    ...allLoops(rates).map((loop) => hrefOfLoop(loop, rates)),
    ...(EARN_PAGE.index ? ['/earn'] : []),
    ...coinPagesOf(rates).map((coin) => `/earn/${coin.slug}`),
    ...borrowPaths(rates),
    ...(VAULTS_PAGE.index ? ['/vaults'] : []),
    ...(APPS_LIST_META.index ? [appList!] : []),
    ...(RATING_PAGE.index ? [RATING_PAGE.path] : []),
    ...(APP_PAGE_INDEX ? appPages : []),
    ...(ABOUT_PAGE.index ? [ABOUT_PAGE.path] : []),
    ...(PRIVACY_PAGE.index ? [PRIVACY_PAGE.path] : []),
    ...(TERMS_PAGE.index ? [TERMS_PAGE.path] : []),
  ];
}

// ---------- /about ----------

/** Head tags of /about. No figures: they would go stale between builds. */
export const ABOUT_PAGE = {
  path: ABOUT_PATH,
  title: `About ${SITE_NAME}: sources, method and data`,
  description: `Where the rates on ${SITE_NAME} come from, how rewards and loops are counted, how often they update, and the data files anyone may reuse.`,
  /** True: the page is in search. */
  index: true,
} as const;

export interface AboutView {
  heading: string;
  kicker: string;
  /** The first sentence: "As of <time>, Sui APR Compass follows ...", the time printed as a <time>. */
  lead: DatedText;
  /** The heading over the table of contents. */
  contentsHeading: string;
  sections: ProseSection[];
}

/** "NAVI, Suilend and Scallop". */
function listed(names: string[]): string {
  if (names.length < 2) return names.join('');
  return `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}

/** "NAVI, Suilend and Scallop" as runs, each name a link to its app's profile page where it has one. */
function listedRuns(apps: Array<{ name: string; href: string | null }>): Run[] {
  const runs: Run[] = [];
  apps.forEach((app, i) => {
    if (i > 0) runs.push(i === apps.length - 1 ? ' and ' : ', ');
    runs.push(app.href === null ? app.name : link(app.name, app.href));
  });
  return runs;
}

/** The lending apps the rates come from, by name. */
const LENDING_APP_NAMES = Object.values(LENDING_APPS).map((app) => app.name);

/** The lending apps the rates come from, each with its profile page. */
const LENDING_APP_LINKS = Object.entries(LENDING_APPS).map(([id, app]) => ({ name: app.name, href: appHrefOf(id) }));

/** The vault providers, each with the profile page of its vaults (NAVI's: /apps/navi-vaults). */
const VAULT_APP_LINKS = (Object.keys(VAULT_APPS) as Array<keyof typeof VAULT_APPS>).map((provider) => ({
  name: appOf(provider).name,
  href: appHrefOf(provider, true),
}));

/** "Every 5 minutes": a data file's cadence (DATA_CADENCE) at the start of a table cell. */
const capitalised = (text: string) => `${text.charAt(0).toUpperCase()}${text.slice(1)}`;

/**
 * What /about counts in its lead, the way /earn counts it: the coins /earn prints a table for and
 * the lending apps (side markets counted as their app) that offer them; and the apps read from the
 * chain that list no market at all (no pool above the floor).
 */
export function aboutCounts(rates: SiteRates): { coins: number; apps: number; unlisted: string[] } {
  const coins = earnCoinsOf(rates);
  const apps = new Set(coins.flatMap((coin) => coin.offers.map((offer) => homeOf(offer.protocol))));
  return { coins: coins.length, apps: apps.size, unlisted: unlistedApps(rates).map((id) => LENDING_APPS[id].name) };
}

/** The lending apps read from the chain that list no market (no pool above the floor), by id. */
function unlistedApps(rates: SiteRates): Array<keyof typeof LENDING_APPS> {
  const withMarkets = new Set(rates.legs.map((leg) => homeOf(leg.protocol)));
  return (Object.keys(LENDING_APPS) as Array<keyof typeof LENDING_APPS>).filter((id) => !withMarkets.has(id));
}

/**
 * /about for these rates. `email` and `x` are the publisher's contact; the contact section is left
 * out while neither is set.
 */
export function aboutView(rates: SiteRates, email: string = SITE_CONTACT_EMAIL, x: { handle: string; url: string } | null = SITE_X): AboutView {
  const counts = aboutCounts(rates);
  const unlisted = unlistedApps(rates).map((id) => ({ name: LENDING_APPS[id].name, href: appHrefOf(id) }));
  const loops = allLoops(rates).length;
  const contact = contactRuns(email, x);
  const sections: ProseSection[] = [
    {
      id: 'what',
      heading: 'What this site is',
      blocks: [
        p(
          `${SITE_NAME} compares lending on the Sui blockchain: what a coin earns when it is deposited, what a loop pays at the highest leverage an app allows and how close it runs to liquidation, what vaults have earned, and the facts about each app. `,
          'Nothing here needs a wallet.',
        ),
        p(NOT_AFFILIATED, ' Nor is it affiliated with any app it lists.'),
      ],
    },
    {
      id: 'sources',
      heading: 'Where the numbers come from',
      blocks: [
        p(
          'We read each app’s markets directly from the Sui blockchain: ',
          ...listedRuns(LENDING_APP_LINKS),
          ', with their side markets shown as apps of their own. Vaults come from ',
          ...listedRuns(VAULT_APP_LINKS),
          ', read from the vault objects (Current’s, from the market it is built as).',
        ),
        list(
          ['Interest rates, balances, limits and risk settings: the apps’ own objects on the chain.'],
          ['Reward programs: the apps’ own objects on the chain, and Merkl.'],
          ['The yield of staking tokens and vault shares: their exchange rate on the chain, measured over time. USDY’s: the price Ondo redeems it at, from Ondo’s contract on Ethereum.'],
          ['Past days: the same objects read at the end of each past epoch, through Mysten’s public GraphQL service.'],
          ['Swap costs: quotes from the public Cetus aggregator.'],
          ['App sizes (TVL), income, funding and incidents: DefiLlama; the sizes of DeepBook Margin and Volo: our own reads of the chain. Audits, bug bounties and incidents DefiLlama lacks are kept by hand, each with its source.'],
          ['Admin keys and what their holders changed: the apps’ transactions on the chain.'],
        ),
        p(
          `We list reserves with a price under a day old (up to a week for a slow-growing dollar token on Current) and at least ${LEAST_SUPPLIED} supplied. Of two coins with the same symbol, the smaller is left out. A deposit an app pays nothing on (under 0.005%) is no offer.`,
          ...(unlisted.length > 0
            ? [' ', ...listedRuns(unlisted), ` ${unlisted.length === 1 ? 'is' : 'are'} read too, but ${unlisted.length === 1 ? 'has' : 'have'} no pool above that floor, so no rate here.`]
            : []),
        ),
      ],
    },
    {
      id: 'when',
      heading: 'How often it updates',
      blocks: [
        p(
          'The rates are read from the chain every minute and published here every 5 minutes. The pages are meant to be rebuilt every few hours from the latest reading; the time on each page says which reading it was built from, and an open page takes up the latest published rates by itself. ',
          'The history gains a day at the end of each Sui epoch (about a day); the app facts are read once a day.',
        ),
      ],
    },
    {
      id: 'deposits',
      heading: 'What a deposit rate is',
      blocks: [
        p('The interest the app pays lenders, plus its reward programs, counted as explained below. A staking token (vSUI, haSUI) or a dollar token that grows by price (USDY, Ember shares) also earns its own yield, measured from its exchange rate (for USDY, from the price its issuer redeems at). We show it apart, as price growth: the app does not pay it.'),
        p('All rates are yearly and not compounded (APR). Some apps, such as Scallop and Ember, show the compounded figure (APY), which is a little higher for the same rate.'),
      ],
    },
    {
      id: 'rewards',
      heading: 'How rewards are counted',
      blocks: [
        p('A bonus program can be a one-day promotion or a standing program, and today’s rate alone does not tell them apart. So each program counts for the larger of two shares of a 30-day window:'),
        list(['the share of the last 30 days it paid at least today’s rate;'], ['the share of the next 30 days it is funded for, where it states an end.']),
        p('A program paid for months counts in full. A new one-day promotion counts for about 1/30 of its rate. A program is priced by its reward coin’s own market while that market takes deposits and its price is under a day old; a reward coin without such a price gets no rate rather than a guess.'),
        p('Where that leaves out part of what an app pays today, the tables show the full rate of the day under ours. Scallop’s borrow bonus is counted without the boost that holders of its veSCA token get.'),
      ],
    },
    {
      id: 'loops',
      heading: 'How loops are computed',
      blocks: [
        p('A loop deposits coin A, borrows coin B, swaps B back to A and deposits again. The table gives the result per 1 of your own money, where u is the debt per dollar of collateral.'),
        {
          kind: 'table',
          caption: 'The four kinds of strategy',
          head: ['Kind', 'What it is', 'Result per 1 of own money'],
          rows: [
            [['Deposit'], ['Lend the coin'], ['The lending rate']],
            [['Loop'], ['Deposit A, borrow B, swap to A, deposit again'], ['(rate of A − u × cost of B) / (1 − u)']],
            [['Relay'], ['Deposit A in one app, borrow B, lend it in another'], ['rate of A + u × (rate of C − cost of B)']],
            [['Cross-loop'], ['A backs B in one app, B backs a loan in another, which returns'], ['A geometric series over u1 × u2']],
          ],
        },
        list(
          ['Only coins that follow one price are paired: stablecoins together, bitcoin wrappers together, SUI with its staking tokens. Anything else is a bet on price, not a loop.'],
          [`The highest leverage shown keeps u at ${SHARE_OF_OPEN_LTV * 100}% of what the app lets a position open with. Debts an app weighs (borrow weight) and pair modes (such as NAVI’s e-mode) are applied, except modes an app opens only to approved addresses.`],
          ['No loop holds one coin on both sides: three of the apps refuse it, and NAVI pays its bonus only on the deposit less the loan, so it would earn less than the plain deposit.'],
          ['A loop is shown only if it pays more than a plain deposit of its coin in the app it starts in.'],
          ['The yearly rate leaves out the one-time cost of opening: borrow fees and swaps, which the loop page shows apart.'],
          ['The size limit is the most own money the loop takes before a plain deposit brings more in the first year (opening and closing counted, where the loop earns them back within a year), a pool runs out of room, or a swap in or out finds no route, is larger than any size we price or the reserve that buys the coin back can pay, or, on the way out, costs over 1% of that money more than for a small position.'],
          [`Loop rates are for ${LISTED_LOOP_TEXT} of own money, unless a page says another amount: a loop’s own deposits and loans move the rates it gets.`],
        ),
      ],
    },
    {
      id: 'health',
      heading: 'Health and liquidation',
      blocks: [
        p('Health is the app’s own measure: the liquidation threshold over the debt. Below 1.00 the app may liquidate part of the position and charge a penalty. The loop page shows how far the deposited coin may fall against the borrowed one before that happens, how soon interest alone gets there, and what one liquidation costs.'),
        p('Some apps price two coins from one feed (NAVI does with USDC and USDSUI). There a discount of one against the other never reaches the app’s books, so it cannot liquidate: only the debt outgrowing the deposit does. You still pay for the discount when you close.'),
      ],
    },
    {
      id: 'history',
      heading: 'History',
      blocks: [
        p('history.json keeps the rates of every market once a day for the last 180 days, each the state at the end of an epoch. A loop’s history applies each day’s rates to the loop at the chosen leverage, with today’s borrowing terms.'),
      ],
    },
    {
      id: 'vaults',
      heading: 'Vaults',
      blocks: [
        p(`A vault’s rate is the growth of its share price over about the last 30 days, after its fees, as a yearly figure: what it earned, not what it promises. Where an operator posts the price every few days or once a week (Ember, Volo SUI Prime), the growth is counted from post to post. Rewards a vault pays apart from its price are not in it. Current’s vault has no share price: its rate is the interest its manager set plus the counted bonus. A vault is shown when it holds at least ${LEAST_SUPPLIED} at a price the apps trust.`),
      ],
    },
    {
      id: 'apps',
      heading: 'App profiles and the three bars',
      blocks: [
        p(
          `Each app’s profile lists facts without verdicts: money held and how it moved, how much can be withdrawn now, audits, bug bounty, incidents, price sources, income, and who holds the admin keys. The three bars add seven factors, out of 100: admin keys (${TRUST_MAX.control}), track record (${TRUST_MAX.record}), security reviews (${TRUST_MAX.reviews}), liquidity (${TRUST_MAX.liquidity}), size and stability (${TRUST_MAX.size}), price sources (${TRUST_MAX.oracles}) and income (${TRUST_MAX.income}). Three bars from ${TRUST_LEVELS.strong}, two from ${TRUST_LEVELS.fair}, one below; each profile lists what costs the app its points. The rating is our own opinion, not the final word. The rules and every app’s points: `,
          link(RATING_PAGE.heading, RATING_PAGE.path),
          '.',
        ),
      ],
    },
    {
      id: 'data',
      heading: 'Data files',
      blocks: [
        p('Anyone may read the same data the pages are drawn from. The files are plain JSON, and any site may fetch them from a browser.'),
        {
          kind: 'table',
          caption: 'The data files',
          head: ['File', 'What it holds', 'Updated'],
          rows: [
            [[link('rates.json', '/rates.json')], ['Current deposit offers per coin, every coin in every app with its lending, borrowing and collateral terms, pair modes, swap costs and vaults'], [capitalised(DATA_CADENCE['/rates.json'])]],
            [[link('history.json', '/history.json')], ['One row per market per day for 180 days, keyed "protocol|coinType": [supplyApr, supplyRewardApr, borrowApr, borrowRewardApr, tokenApr]; and vault share prices'], [capitalised(DATA_CADENCE['/history.json'])]],
            [[link('protocols.json', '/protocols.json')], ['App profiles: TVL, audits, bug bounties, incidents, price sources, income, admin keys and changes'], [capitalised(DATA_CADENCE['/protocols.json'])]],
          ],
        },
        list(
          ['Rates (fields ending in Apr) are fractions a year: 0.1169 is 11.69%.'],
          ['Times (fields ending in Ms) are milliseconds since 1 January 1970, UTC.'],
          ['Amounts (fields ending in Usd) are US dollars.'],
        ),
      ],
    },
    {
      id: 'licence',
      heading: 'Licence and credit',
      blocks: [
        p(
          'rates.json, history.json and the figures we compute (rates, loop results, history) are published under ',
          link(DATA_LICENCE.name, DATA_LICENCE.url),
          `: you may reuse them, with credit to “${SITE_NAME}” and a link to this site.`,
        ),
        p('In protocols.json the app facts are ours under the same licence, except the incident summaries that come from DefiLlama, which are credited to it. Most app logos come from DefiLlama and most coin logos from the coins’ own metadata on the chain; logos belong to their owners.'),
      ],
    },
    {
      id: 'gaps',
      heading: 'Known gaps',
      blocks: [
        list(
          ['BLUE rewards in Suilend’s Ember market have no rate: BLUE’s only market is closed, so it has no trusted price.'],
        ),
      ],
    },
    {
      id: 'advice',
      heading: 'Not financial advice',
      blocks: [p('Rates are information, not financial advice. Lending and loops carry smart-contract, liquidation and rate risk. Check the app before you act.')],
    },
    {
      id: 'legal',
      heading: 'Privacy and terms',
      blocks: [
        p('How this site treats your data is in the ', link(PRIVACY_PAGE.name, PRIVACY_PAGE.path), ', cookies included (there are none). The rules for using the site, and what we do not promise, are in the ', link(TERMS_PAGE.name, TERMS_PAGE.path), '.'),
      ],
    },
  ];
  if (email || x) sections.push({ id: 'contact', heading: 'Contact', blocks: [p(...contact)] });
  return {
    heading: `About ${SITE_NAME}`,
    kicker: 'Sources and method',
    lead: {
      before: 'As of ',
      atMs: rates.updatedAtMs,
      after: `, ${SITE_NAME} follows ${counts.coins} coins in ${counts.apps} lending apps and ${loops} loops, read from the Sui blockchain every few minutes.`,
    },
    contentsHeading: 'On this page',
    sections,
  };
}

// ---------- llms.txt ----------

/**
 * llms.txt: a short Markdown map of the site for agents and people building on the data. Only for
 * an indexable build (the absolute addresses need the site's address).
 */
export function llmsTxt(site: URL, rates: SiteRates, profiles?: SiteProfiles): string {
  const at = (path: string) => new URL(path, site).href;
  const groups = GROUPS.filter((group) => loopsOf(group, rates).length > 0 && groupPageView(group.id, rates).index);
  const optional = [
    ...(EARN_PAGE.index ? [`- [Deposit rates per coin](${at('/earn')}): which app pays the most for each coin, split into interest, rewards and price growth`] : []),
    ...(BORROW_PAGE.index ? [`- [Borrow rates per coin](${at(BORROW_PATH)}): what a loan of each coin costs on each app after bonus rewards, the collateral each takes and how much it lends`] : []),
    ...(AGAINST_SUI_PAGE.index ? [`- [Borrow against SUI](${at(AGAINST_SUI_PAGE.path)}): stablecoin loans with SUI as collateral, app by app, with the liquidation price`] : []),
    ...(AGAINST_BTC_PAGE.index ? [`- [Borrow against bitcoin](${at(AGAINST_BTC_PAGE.path)}): stablecoin loans with hBTC and other bitcoin coins as collateral, app by app, with the liquidation price`] : []),
    ...(VAULTS_PAGE.index ? [`- [Vaults](${at('/vaults')}): what each vault earned over the last 30 days (Current's: the interest and bonus it pays) and what it holds`] : []),
    ...(APPS_LIST_META.index ? [`- [Apps](${at('/apps')}): each app's size, audits, incidents, admin keys and what they changed, with our rating out of 100`] : []),
    ...(RATING_PAGE.index ? [`- [How we rate apps](${at(RATING_PAGE.path)}): the rules of our 100-point rating of the apps (seven open factors: admin keys, track record, security reviews, liquidity, size and stability, price sources, income), every app's points and what costs it them`] : []),
    ...(PRIVACY_PAGE.index ? [`- [Privacy policy](${at(PRIVACY_PATH)}): no cookies, no ads, no accounts, cookieless visit counts; what our host sees; how to reach us`] : []),
    ...(TERMS_PAGE.index ? [`- [Terms of use](${at(TERMS_PATH)}): information only, not advice; risks; no warranty; the data licence`] : []),
  ];
  return [
    `# ${SITE_NAME}`,
    '',
    `> Independent comparison of lending on the Sui blockchain: deposit rates per coin across apps (${listed(LENDING_APP_NAMES)}, and their side markets), leverage loops with APR, leverage, health and liquidation point, vaults, and app profiles. Data is read from the chain and published every 5 minutes; pages are meant to be rebuilt every few hours, and each page says which reading it was built from. Not financial advice.`,
    '',
    '## Pages',
    '',
    `- [Home](${at('/')}): the best loops of each family of coins, how a loop works, risks`,
    ...groups.map((group) => `- [${group.title}](${at(hrefOfGroup(group))}): every ${group.name.toLowerCase()} loop with its APR, leverage, health and size limit`),
    ...optional,
    `- [How we compute the numbers](${at(ABOUT_PAGE.path)}): sources, formulas, reward counting, update cadence, licence`,
    '',
    `## Data (JSON; licence: ${DATA_LICENCE.name}, ${DATA_LICENCE.url}, credit "${SITE_NAME}")`,
    '',
    `- [rates.json](${at('/rates.json')}): current rates, updated ${DATA_CADENCE['/rates.json']}; APRs are fractions (0.1169 = 11.69%), times are epoch milliseconds in UTC (*Ms), amounts in US dollars (*Usd)`,
    `- [history.json](${at('/history.json')}): daily history for 180 days, updated ${DATA_CADENCE['/history.json']}; each leg is [supplyApr, supplyRewardApr, borrowApr, borrowRewardApr, tokenApr], keyed "protocol|coinType"`,
    `- [protocols.json](${at('/protocols.json')}): app profiles (TVL, audits, admin keys, incidents), updated ${DATA_CADENCE['/protocols.json']}; most incident summaries come from DefiLlama`,
    '',
    ...(profiles && RATING_PAGE.index
      ? [`## Our rating of the apps (out of 100, as of ${new Date(profiles.updatedAtMs).toISOString().slice(0, 16)}Z; rules: ${at(RATING_PAGE.path)}; our own opinion from open data, not the final word and not advice)`, '', ...ratingLlmsLines(at, profiles, rates), '']
      : []),
    '## Optional',
    '',
    `- [Sitemap](${at('/sitemap.xml')})`,
    '',
  ].join('\n');
}
