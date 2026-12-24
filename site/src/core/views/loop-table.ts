import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { amountOf, LISTED_LOOP_USD, netAprOf, shortUsd, upToUsd, type SiteRates } from '../backend.ts';
import { amountFieldNote, useAmountField } from '../data/amount-field.ts';
import { appHrefOf, appNamesText, appOf, homeOf } from '../data/apps.ts';
import { startingAmount } from '../data/coins.ts';
import { percent, type DatedText } from '../data/format.ts';
import { dataOf } from '../data/same-data.ts';
import { useRatesData } from '../data/store.ts';
import {
  CALM_FROM,
  fitsAmount,
  GROUPS,
  healthOf,
  healthText,
  hrefOfGroup,
  hrefOfLoop,
  leverageWords,
  LISTED_LOOP_TEXT,
  loopsOf,
  plainOf,
  priceOf,
  shownHealth,
  soloCoinOf,
  soloReason,
  spansTwoApps,
  tagOf,
  titleOf,
  toneOf,
  WATCH_FROM,
  yearlyText,
  type Group,
  type HealthTone,
  type Strategy,
} from '../data/strategy.ts';
import { nearestByPrice } from '../data/liquidation.ts';
import { withSite } from '../data/seo.ts';

/**
 * A group's page (/loops/<group>) and its table: every loop of one family of coins, to compare
 * what it pays at most, at what leverage and how close to liquidation. Words and rules only.
 */

// ---------- the group's page ----------

/** One step of the "where you are" trail. */
export interface Crumb {
  /** The step's words. */
  label: string;
  /** The step's page; null for the page itself. */
  href: string | null;
}

/** Everything a group's page says around its two islands. */
export interface GroupPageView {
  /** The group the page is about. */
  group: Group;
  /** The page's `<title>`: "Stablecoin looping on Sui: yields compared | Sui APR Compass" (the name only within 60 characters). */
  title: string;
  /** The page's meta description. */
  description: string;
  /** False while the group has no loop: an empty page is kept out of search until it has one. */
  index: boolean;
  /** The breadcrumb trail for schema.org data (pass to seo.ts `breadcrumbs`). */
  breadcrumbSteps: Array<{ name: string; path: string }>;
  /** The visible trail: "Loops" (to /), then the group's name. */
  crumbs: Crumb[];
  /** The accessible name of the trail. */
  crumbsLabel: string;
  /** The sign drawn between steps of the trail; decoration (aria-hidden). */
  crumbSeparator: string;
  /** The page's h1: the group's title. */
  heading: string;
  /** The paragraph under the h1: the group's blurb and, when it has loops, its own risk, if any, and an invitation to open one. */
  lead: string;
  /** The dated answer-first sentence under it: the best loop, then the count and range of the table (`groupAsOf`). */
  asOf: DatedText;
  /** The heading over the compact group blocks. */
  hotPicksHeading: string;
  /** The heading over the table: "All Stablecoin loops"; "Why there are no WAL loops" for a family of one coin. */
  tableHeading: string;
}

/** The params of every group page, for `getStaticPaths`. */
export function groupPagePaths(): Array<{ params: { group: Group['id'] } }> {
  return GROUPS.map((group) => ({ params: { group: group.id } }));
}

/** The group with this id; undefined for an unknown id. */
export function groupById(groupId: string): Group | undefined {
  return GROUPS.find((candidate) => candidate.id === groupId);
}

/** The words and the search setting of a group's page at build time. */
export function groupPageView(groupId: Group['id'], rates: SiteRates): GroupPageView {
  const group = groupById(groupId)!;
  const loops = loopsOf(group, rates);
  return {
    group,
    // "looping" is the word people search for; the page itself keeps saying "loops".
    title: withSite(`${group.title.replace(/ loops$/, ' looping')} on Sui: yields compared`),
    description: `${group.title.replace(/ loops$/, ' looping')} on Sui, every lending app: the most each loop pays, at what leverage and how close to liquidation. Fresh blockchain data.`,
    // A group without a loop that pays is an empty page: kept out of search until it has one.
    index: loops.length > 0,
    breadcrumbSteps: [
      { name: 'Loops', path: '/' },
      { name: group.name, path: hrefOfGroup(group) },
    ],
    crumbs: [
      { label: 'Loops', href: '/' },
      { label: group.name, href: null },
    ],
    crumbsLabel: 'Where you are',
    crumbSeparator: '→',
    heading: group.title,
    lead: loops.length > 0 ? `${group.blurb}${group.risk === undefined ? '' : ` ${group.risk}`} Open a loop to see how it works and try a lower leverage.` : group.blurb,
    asOf: groupAsOf(group, rates),
    hotPicksHeading: 'Hot picks',
    tableHeading: soloCoinOf(group, rates) === null ? `All ${group.title}` : `Why there are no ${group.title}`,
  };
}

/**
 * A group page's dated answer-first sentence, from the loops its table lists at their highest
 * leverage: "As of 10 Dec 2026, 20:02 UTC, the best stablecoin loop on Sui is USDT / USDC on Current:
 * it pays 58.60% a year on $1,000 at up to ×12.7 leverage, health 1.05. The table lists all 227 stablecoin
 * loops across 6 apps, from 0.12% to 58.60% a year."
 */
export function groupAsOf(group: Group, rates: SiteRates): DatedText {
  const loops = loopsOf(group, rates);
  const best = loops[0];
  if (best === undefined) {
    const solo = soloCoinOf(group, rates);
    const after =
      solo === null
        ? `, no ${group.word} loop on Sui pays more than a plain deposit.`
        : `, there is no ${group.word} loop on Sui. The best plain ${solo.symbol} deposit pays ${solo.aprText}% a year, on ${solo.appName}.`;
    return { before: 'As of ', atMs: rates.updatedAtMs, after };
  }
  const health = shownHealth(healthOf(best));
  const healthWords = Number.isFinite(health) ? `, health ${healthText(health)}` : ', and no price move can liquidate it';
  const first = `the best ${group.word} loop on Sui is ${titleOf(best, rates)} on ${appNamesText(best.protocols)}: it ${yearlyText(best.netApr)} on ${LISTED_LOOP_TEXT} at ${leverageWords(best.leverage)}${healthWords}.`;
  if (loops.length === 1) return { before: 'As of ', atMs: rates.updatedAtMs, after: `, ${first} It is the only ${group.word} loop the table lists.` };
  const apps = [...new Set(loops.flatMap((loop) => loop.protocols.map(homeOf)))];
  const lowest = loops.reduce((least, loop) => Math.min(least, loop.netApr), Infinity);
  const where = apps.length === 1 ? `all on ${appOf(apps[0]!).name}` : `across ${apps.length} apps`;
  const range = `from ${percent(lowest)}% to ${percent(best.netApr)}% a year`;
  return { before: 'As of ', atMs: rates.updatedAtMs, after: `, ${first} The table lists ${loops.length === 2 ? 'both' : `all ${loops.length}`} ${group.word} loops ${where}, ${range}.` };
}

// ---------- the table ----------

/** The column the rows are sorted by, highest first. */
export type SortKey = 'apr' | 'leverage' | 'health';
/** Which loops the table keeps: all, those in one app (any of its markets), those across two apps. */
export type Scope = 'all' | 'one' | 'two';

/** The kinds of loop to filter by, in order. */
export const SCOPES: ReadonlyArray<{ /** The scope the button sets. */ id: Scope; /** The button's words. */ label: string }> = [
  { id: 'all', label: 'All loops' },
  { id: 'one', label: 'One app' },
  { id: 'two', label: 'Two apps' },
];

/** The rate column's heading for `amountUsd` of own money: "APR at $1K", "APR at $50K". */
export function aprLabel(amountUsd: number): string {
  return `APR at ${shortUsd(amountUsd).replace('.0', '')}`;
}

/**
 * The sortable columns, in order, for the amount the loops are listed at. Below 820 px the head
 * row (the count and these sort buttons) is hidden and each label is printed above its cell in
 * every row instead.
 */
export const COLUMNS: ReadonlyArray<{ /** The sort the button sets. */ id: SortKey; /** The column's heading and the button's words. */ label: string }> = [
  { id: 'apr', label: aprLabel(LISTED_LOOP_USD) },
  { id: 'leverage', label: 'Max leverage' },
  { id: 'health', label: 'Health at max' },
];

/** Explains the health column under every table of loops: the marks, then the small figure. */
export const HEALTH_LEGEND: { /** What each mark stands for. */ tones: ReadonlyArray<{ tone: HealthTone; text: string }>; /** The sentence after them. */ fall: string } = {
  tones: [
    { tone: 'calm', text: `health from ${CALM_FROM}` },
    { tone: 'watch', text: `from ${WATCH_FROM}` },
    { tone: 'tight', text: `below ${WATCH_FROM}` },
  ],
  fall: 'At the highest leverage nearly every loop is tight. The figure under the health tells them apart: how far the coin deposited may fall against the coin borrowed before liquidation. “By debt growth”: the app prices both coins from one feed, so only the debt outgrowing the deposit liquidates.',
};

/**
 * The last column's heading: the most own money the loop is worth, set by a pool's room, a swap in
 * or out, or the size at which a plain deposit pays more. Not sortable; below 820 px printed above the cell in every row.
 */
export const SIZE_COLUMN_LABEL = 'Size limit';

/** The accessible name of the kind-of-loop filter. */
export const SCOPE_GROUP_LABEL = 'Kind of loop';

/** The accessible name of the start-coin filter. */
export const START_GROUP_LABEL = 'Coin you start with';

/** The visible label in front of the start-coin filter. */
export const START_LABEL = 'I hold';

/** The start-coin filter's option that keeps every coin. */
export const ANY_START_LABEL = 'Any';

/** The label of the amount field. */
export const AMOUNT_LABEL = 'I put in';

/** Printed for the rate of a loop that does not take the amount: a pool or a swap is too small for it. */
export const TOO_LARGE_TEXT = 'Too large';

/** Shown instead of rows when the filters leave none. */
export const NO_MATCH_TEXT = 'Nothing matches these filters.';

/** The line under the table: what the numbers assume, for `amountUsd` of own money. */
export function tableFinePrint(amountUsd: number = LISTED_LOOP_USD): string {
  const own = amountUsd.toLocaleString('en-US', { maximumFractionDigits: 2 });
  return `At today's rates, for $${own} of your own money at the highest leverage each app allows, before swap costs. The size limit is the most of your own money a loop takes, or the amount above which a plain deposit brings more in the first year, costs counted where the loop earns them back in one. Open a loop to see it at a lower leverage.`;
}

/** What the visitor picked in the table. */
export interface LoopTableState {
  /** The kind of loop kept. */
  scope: Scope;
  /** The coin picked under "I hold"; null for "Any". */
  start: string | null;
  /** The column sorted by, highest first. */
  sort: SortKey;
  /** Own money in dollars the rates are worked out for. */
  amountUsd: number;
}

/** The table as a page first shows it: all loops, any coin, best rate first. */
export const INITIAL_LOOP_TABLE_STATE: LoopTableState = { scope: 'all', start: null, sort: 'apr', amountUsd: LISTED_LOOP_USD };

/** What a row is sorted by; a loop that does not take the amount goes last by its rate. */
export const SORT_VALUE: Record<SortKey, (row: LoopRow) => number> = {
  apr: (row) => (row.fits ? row.apr : -Infinity),
  leverage: (row) => row.leverage,
  health: (row) => row.health,
};

/** One button of a filter or of the sort. */
export interface ChoiceOption<T> {
  /** The value the option sets. */
  id: T;
  /** The button's words. */
  label: string;
  /** True for the option in force (aria-pressed). */
  pressed: boolean;
}

/** One loop of the table, at its highest leverage. */
export interface LoopRow {
  /** The strategy id, unique in the table (a React key). */
  id: string;
  /** The loop's page. */
  href: string;
  /** The loop named by its coins: "USDSUI / USDC ⇄ USDT / USDC". */
  title: string;
  /** The loop's coins, each once, in the order money reaches them (for icons). */
  symbols: string[];
  /** The apps involved, in the order money reaches them, each with its profile page (null for an app without one). */
  apps: Array<{ protocol: string; name: string; href: string | null }>;
  /** The kind in words: "Loop in one app", "Borrow here, lend there", "Loop across two apps", "Loop across two markets of NAVI". */
  tag: string;
  /** Yearly result at the highest leverage for the amount, a fraction of own money. */
  apr: number;
  /** `apr` in percent with two decimals, no % sign: "75.72". */
  aprText: string;
  /** False when a pool or a swap does not take the amount: print `TOO_LARGE_TEXT`, not the rate. */
  fits: boolean;
  /** What the start coin pays simply deposited in the loop's first app, a fraction per year. */
  plainApr: number;
  /** "deposit pays 23.24%". */
  plainText: string;
  /** All deposits as a multiple of own money. */
  leverage: number;
  /** `leverage` with one decimal and its sign: "×6.0". */
  leverageText: string;
  /** The lowest health factor among the loop's positions; Infinity when nothing can be liquidated. */
  health: number;
  /** `health` with two decimals, or "∞". */
  healthText: string;
  /** How close to liquidation: calm from 1.25, watch from 1.1, tight below. */
  tone: HealthTone;
  /**
   * The nearest liquidation in a few words: "at −4.13%" (the fall of its collateral against its
   * debt); "by debt growth" where the apps price the coins of each loan from one feed.
   */
  fallText: string;
  /** The largest amount in dollars the loop takes; null when no app limits it. */
  maxSizeUsd: number | null;
  /** `maxSizeUsd` short and rounded down: "$18K", "$1.6K", "$6.5M", or "No limit". */
  sizeText: string;
}

/** The table of one group's loops. */
export interface LoopTableView {
  /** The group whose loops these are. */
  group: Group;
  /** True when the group has no loop at all: show `emptyText` and nothing else. */
  empty: boolean;
  /** "No Stablecoin loop pays more than a plain deposit right now…", or why a family of one coin has none, when `empty`; otherwise null. */
  emptyText: string | null;
  /** Where the holder of a family's only coin goes instead: "WAL deposit rates"; null for the others and with loops. */
  emptyLink: { text: string; href: string } | null;
  /** The kind-of-loop filter. */
  scopes: Array<ChoiceOption<Scope>>;
  /** The coins loops start from, in table order; the "I hold" filter shows when there are two or more. */
  starts: string[];
  /** The "I hold" filter: "Any" (id null) then each start coin; null when there is one start coin or none. */
  startOptions: Array<ChoiceOption<string | null>> | null;
  /** The start coin filtering the rows; null for any. A coin a refresh took away filters nothing. */
  held: string | null;
  /** The sortable columns. */
  sortColumns: Array<ChoiceOption<SortKey>>;
  /** How many rows are shown: "12 loops" or "1 loop". In the head row, so hidden below 820 px. */
  countText: string;
  /** The rows the filters keep, highest value of the sort column first. */
  rows: LoopRow[];
  /** `NO_MATCH_TEXT` when the group has loops and the filters keep none, otherwise null. */
  noMatchText: string | null;
}

/** The rows built for each rates file's loops (keyed as `loopsOf`: by `dataOf(rates)`). */
const rowsByData = new WeakMap<SiteRates, WeakMap<Strategy, LoopRow>>();

/** One loop as a row of the table; built once per loop and rates file, the object is shared. */
export function loopRow(loop: Strategy, rates: SiteRates): LoopRow {
  const data = dataOf(rates);
  let rows = rowsByData.get(data);
  if (rows === undefined) rowsByData.set(data, (rows = new WeakMap()));
  let row = rows.get(loop);
  if (row === undefined) rows.set(loop, (row = buildRow(loop, data)));
  return row;
}

/** "12 loops" or "1 loop". */
export function loopCountText(count: number): string {
  return `${count} ${count === 1 ? 'loop' : 'loops'}`;
}

/** The rows of the last amount asked for, by rates file: sorting and filtering work nothing out again. */
const rowsAtAmount = new WeakMap<SiteRates, { amountUsd: number; rows: Map<Strategy, LoopRow> }>();

/** One loop as a row for `amountUsd` of own money. Its link carries the amount to the loop's calculator. */
export function loopRowAt(loop: Strategy, rates: SiteRates, amountUsd: number): LoopRow {
  if (amountUsd === LISTED_LOOP_USD) return loopRow(loop, rates);
  const data = dataOf(rates);
  let kept = rowsAtAmount.get(data);
  if (kept?.amountUsd !== amountUsd) rowsAtAmount.set(data, (kept = { amountUsd, rows: new Map() }));
  let row = kept.rows.get(loop);
  if (row === undefined) {
    const listed = loopRow(loop, rates);
    const apr = netAprOf(loop.id, data, 1, amountUsd) ?? listed.apr;
    const plainApr = plainOf(loop, data, amountUsd);
    const href = `${listed.href}?d=${startingAmount(priceOf(loop.holdings[0]!, data), amountUsd, 5)}`;
    row = { ...listed, href, apr, aprText: percent(apr), fits: fitsAmount(loop, amountUsd), plainApr, plainText: plainText(plainApr) };
    kept.rows.set(loop, row);
  }
  return row;
}
function plainText(plainApr: number): string {
  return `deposit pays ${percent(plainApr)}%`;
}

/** The nearest liquidation of `loop` for the health column. */
function fallText(loop: Strategy, rates: SiteRates): string {
  const nearest = nearestByPrice(loop, rates);
  return nearest === null ? 'by debt growth' : `at −${percent(Math.max(0, nearest.buffer))}%`;
}

function buildRow(loop: Strategy, rates: SiteRates): LoopRow {
  const health = healthOf(loop);
  const plainApr = plainOf(loop, rates);
  return {
    id: loop.id,
    href: hrefOfLoop(loop, rates),
    title: titleOf(loop, rates),
    symbols: [...new Set(loop.holdings.map((held) => held.symbol))],
    apps: loop.protocols.map((protocol) => ({ protocol, name: appOf(protocol).name, href: appHrefOf(protocol) })),
    tag: tagOf(loop),
    apr: loop.netApr,
    aprText: percent(loop.netApr),
    fits: fitsAmount(loop, loop.amountUsd),
    plainApr,
    plainText: plainText(plainApr),
    leverage: loop.leverage,
    leverageText: `×${loop.leverage.toFixed(1)}`,
    health,
    healthText: healthText(health),
    tone: toneOf(health),
    fallText: fallText(loop, rates),
    maxSizeUsd: loop.maxSizeUsd,
    sizeText: loop.maxSizeUsd === null ? 'No limit' : upToUsd(loop.maxSizeUsd),
  };
}

/**
 * The table of `groupId`'s loops under `state`. `loops` is `loopsOf(group, rates)`; pass it when
 * already computed for these rates.
 */
export function loopTableView(rates: SiteRates, groupId: Group['id'], state: LoopTableState, loops?: Strategy[]): LoopTableView {
  const group = groupById(groupId)!;
  const all = loops ?? loopsOf(group, rates);
  const starts = [...new Set(all.map((loop) => loop.holdings[0]!.symbol))];
  // A coin a refresh took away, or a chip row no longer shown, must not keep filtering unseen.
  const held = state.start !== null && starts.length > 1 && starts.includes(state.start) ? state.start : null;
  const kept = all.filter(
    (loop) =>
      (state.scope === 'all' || (state.scope === 'two') === spansTwoApps(loop)) &&
      (held === null || loop.holdings[0]!.symbol === held),
  );
  const value = SORT_VALUE[state.sort];
  const rows = kept.map((loop) => loopRowAt(loop, rates, state.amountUsd)).sort((a, b) => value(b) - value(a) || 0);
  const empty = all.length === 0;
  const solo = empty ? soloCoinOf(group, rates) : null;
  return {
    group,
    empty,
    emptyText: !empty
      ? null
      : solo === null
        ? `No ${group.name} loop pays more than a plain deposit right now. Rates change every few minutes: check back later.`
        : `${soloReason(solo.symbol)} A loan of ${solo.symbol} against ${solo.symbol} costs more than it brings: NAVI pays its bonus on the deposit less the loan, and other apps refuse it.`,
    emptyLink: solo === null ? null : { text: `${solo.symbol} deposit rates`, href: solo.href },
    scopes: SCOPES.map((option) => ({ id: option.id, label: option.label, pressed: state.scope === option.id })),
    starts,
    startOptions:
      starts.length > 1
        ? [
            { id: null, label: ANY_START_LABEL, pressed: held === null },
            ...starts.map((symbol) => ({ id: symbol, label: symbol, pressed: held === symbol })),
          ]
        : null,
    held,
    sortColumns: COLUMNS.map((column) => ({ id: column.id, label: column.id === 'apr' ? aprLabel(state.amountUsd) : column.label, pressed: state.sort === column.id })),
    countText: loopCountText(kept.length),
    rows,
    noMatchText: !empty && kept.length === 0 ? NO_MATCH_TEXT : null,
  };
}

/** The table with its state and the actions that change it. */
export interface LoopTableControls {
  /** The table under the current state and rates. */
  view: LoopTableView;
  /** The amount field: its text, the line under it and the refusals in a row (`AmountNote`). */
  amount: { text: string; note: string | null; refusals: number };
  /** Takes what the visitor typed in the amount field; the table follows once the typing rests. */
  setAmount: (raw: string) => void;
  /** What the visitor picked; `start` may name a coin the view ignores (see `LoopTableView.held`). */
  state: LoopTableState;
  /** Keeps all loops, those in one app or those across two apps. */
  setScope: (scope: Scope) => void;
  /** Keeps loops starting from `symbol`; null keeps any. */
  setStart: (symbol: string | null) => void;
  /** Sorts by a column, highest first. */
  setSort: (sort: SortKey) => void;
  /** True once the visitor opened the phone's fold; a filter closes it again. */
  unfolded: boolean;
  /** Opens the phone's fold. */
  unfold: () => void;
}

/** What a group's page keeps in its address, so Back from a loop finds the same listing. */
export interface SavedTable extends LoopTableState {
  /** The phone's fold is open. */
  unfolded: boolean;
}

/** Nothing picked: the address carries nothing. */
export const INITIAL_SAVED_TABLE: SavedTable = { ...INITIAL_LOOP_TABLE_STATE, unfolded: false };

/** The address's query keys, in the order they are written. */
const SAVED_KEYS = ['scope', 'start', 'sort', 'usd', 'all'] as const;

/** How long the typing in the amount field rests before the table is worked out again. */
const AMOUNT_SETTLE_MS = 300;

/** `href` with `saved` in its query (`?scope=one&start=USDSUI&sort=leverage&usd=50000&all=1`); defaults are left out. */
export function withSavedTable(href: string, saved: SavedTable): string {
  const url = new URL(href);
  for (const key of SAVED_KEYS) url.searchParams.delete(key);
  if (saved.scope !== INITIAL_SAVED_TABLE.scope) url.searchParams.set('scope', saved.scope);
  if (saved.start !== null) url.searchParams.set('start', saved.start);
  if (saved.sort !== INITIAL_SAVED_TABLE.sort) url.searchParams.set('sort', saved.sort);
  if (saved.amountUsd !== INITIAL_SAVED_TABLE.amountUsd) url.searchParams.set('usd', String(saved.amountUsd));
  if (saved.unfolded) url.searchParams.set('all', '1');
  return url.href;
}

/** What `href`'s query saved; null when it saves nothing (unknown values count as nothing). */
export function savedTableOf(href: string): SavedTable | null {
  const query = new URL(href).searchParams;
  const usd = query.get('usd') ?? '';
  const saved: SavedTable = {
    scope: SCOPES.find((option) => option.id === query.get('scope'))?.id ?? INITIAL_SAVED_TABLE.scope,
    start: query.get('start') || null,
    sort: COLUMNS.find((column) => column.id === query.get('sort'))?.id ?? INITIAL_SAVED_TABLE.sort,
    amountUsd: /^\d{1,9}(\.\d{1,2})?$/.test(usd) && Number(usd) > 0 ? Number(usd) : INITIAL_SAVED_TABLE.amountUsd,
    unfolded: query.get('all') === '1',
  };
  return withSavedTable(href, saved) === withSavedTable(href, INITIAL_SAVED_TABLE) ? null : saved;
}

/**
 * The table of a group's loops on the page's rates, recomputed when the rates refresh (every
 * 60 s). Starts with all loops, any coin, sorted by their rate at `LISTED_LOOP_USD`; a picked coin that a refresh removes
 * stops filtering until it comes back. What the visitor picks is written into the address
 * (history.replaceState) and read back before the first paint, so Back from a loop page returns
 * to the same listing.
 */
export function useLoopTable(initial: SiteRates, groupId: Group['id']): LoopTableControls {
  const rates = useRatesData(initial);
  const loops = useMemo(() => loopsOf(groupById(groupId)!, rates), [groupId, rates]);
  const [saved, setSaved] = useState<SavedTable>(INITIAL_SAVED_TABLE);
  const { typed, refusals, type } = useAmountField();
  // The scroll to keep while the saved filter takes rows away (see below), and the state it is for.
  const pinned = useRef<{ y: number; saved: SavedTable } | null>(null);
  // Once the saved state is drawn: back to the scroll it found. Back from a loop restores the
  // scroll onto the server's unfiltered rows; when the filter then removes rows above the window,
  // the browser's scroll anchoring would follow the row in view and land rows off the one left.
  // The saved scroll was measured on the filtered list, so it is kept as it was.
  useLayoutEffect(() => {
    const pin = pinned.current;
    if (pin === null || pin.saved !== saved) return;
    pinned.current = null;
    if (window.scrollY !== pin.y) window.scrollTo(window.scrollX, pin.y);
  }, [saved]);
  // After hydration (the server's HTML has nothing picked), before the browser paints.
  useLayoutEffect(() => {
    const found = savedTableOf(location.href);
    if (found === null) return;
    pinned.current = { y: window.scrollY, saved: found };
    setSaved(found);
    if (found.amountUsd !== INITIAL_SAVED_TABLE.amountUsd) type(String(found.amountUsd));
  }, [type]);
  const change = (patch: Partial<SavedTable>) => {
    const next = { ...saved, ...patch };
    setSaved(next);
    history.replaceState(history.state, '', withSavedTable(location.href, next));
  };
  // The typed amount goes in once the typing rests: rows that move on every digit cannot be read.
  const text = typed ?? String(LISTED_LOOP_USD);
  const wanted = Number(amountOf(text).toFixed(2)) || LISTED_LOOP_USD;
  const changeNow = useRef(change);
  changeNow.current = change;
  useEffect(() => {
    if (typed === null) return;
    const timer = setTimeout(() => changeNow.current({ amountUsd: wanted }), AMOUNT_SETTLE_MS);
    return () => clearTimeout(timer);
  }, [typed, wanted]);
  const { scope, start, sort, amountUsd, unfolded } = saved;
  const state = useMemo(() => ({ scope, start, sort, amountUsd }), [scope, start, sort, amountUsd]);
  const view = useMemo(() => loopTableView(rates, groupId, state, loops), [rates, groupId, state, loops]);
  return {
    view,
    state,
    amount: { text, note: amountFieldNote(text, refusals), refusals },
    setAmount: type,
    setScope: (next) => change({ scope: next, unfolded: false }),
    setStart: (next) => change({ start: next, unfolded: false }),
    setSort: (next) => change({ sort: next }),
    unfolded,
    unfold: () => change({ unfolded: true }),
  };
}
