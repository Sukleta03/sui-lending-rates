import type { SiteRates } from '../../backend.ts';
import { appHrefOf, appNamesText, appOf } from '../../data/apps.ts';
import { percent, type DatedText } from '../../data/format.ts';
import { SITE_NAME } from '../../data/seo.ts';
import { GROUPS, healthOf, hrefOfGroup, leverageWords, LISTED_LOOP_TEXT, MIN_GROUP_APR, shownGroups, shownHealth, soloCoinOf, titleOf, yearlyText, type Group, type SoloCoin, coinLinkOf } from '../../data/strategy.ts';
import { bestDeposits, largeDepositSentence } from '../earn/cards.ts';
import { GROUPS_EMPTY_TEXT, SOLO_LINE } from './copy.ts';

/**
 * What the home page works out from the rates: its dated sentence and one block per family of coins
 * (also the "Hot picks" row of a family's page). No markup and no React, so the social posts read it too.
 */

/**
 * The home page's schema.org data: the site as a WebSite. `homeUrl` is the absolute address of
 * '/', or undefined when the build is not indexable (no SITE_URL): the object then has no url.
 */
export function homeStructuredData(homeUrl: string | undefined): object[] {
  return [
    {
      '@type': 'WebSite',
      name: SITE_NAME,
      description: 'Loops and deposit rates across Sui lending apps, compared from fresh blockchain data.',
      ...(homeUrl ? { url: homeUrl } : {}),
    },
  ];
}

/** The coin named after the best deposit in the home page's dated sentence, when it is not the best itself. */
export const HOME_AS_OF_COIN = 'USDC';

/**
 * The home page's dated answer-first sentence, from the figures the page shows: the best of the
 * deposit rates in its "Best rates right now" list (and USDC's), then the loop behind the lead
 * story's figure. "As of 10 Dec 2026, 20:02 UTC, the best plain deposit among the largest coins on
 * Sui is 17.75% a year for USDSUI on NAVI, and the best for USDC is 15.06% on Current. The best loop,
 * USDT / USDC on Current, pays 58.60% a year on $1,000 at up to ×12.7 leverage, with liquidation risk."
 */
export function homeAsOf(rates: SiteRates): DatedText {
  const found = bestDeposits(rates, HOME_AS_OF_COIN);
  const { best, named } = found ?? {};
  const deposit =
    best === undefined
      ? null
      : `the best plain deposit among the largest coins on Sui is ${best.aprText}% a year for ${best.symbol} on ${best.appName}${
          named ? `, and the best for ${named.symbol} is ${named.aprText}% on ${named.appName}` : ''
        }.${largeDepositSentence([best, named])}`;
  const loop = shownGroups(rates)[0]?.best;
  let loopWords: string;
  if (loop === undefined) {
    loopWords = 'No loop pays more than a plain deposit right now.';
  } else {
    const risk = Number.isFinite(shownHealth(healthOf(loop))) ? ', with liquidation risk' : '';
    loopWords = `The best loop, ${titleOf(loop, rates)} on ${appNamesText(loop.protocols)}, ${yearlyText(loop.netApr)} on ${LISTED_LOOP_TEXT} at ${leverageWords(loop.leverage)}${risk}.`;
  }
  if (deposit === null) return { before: 'As of ', atMs: rates.updatedAtMs, after: `, ${loopWords.charAt(0).toLowerCase()}${loopWords.slice(1)}` };
  return { before: 'As of ', atMs: rates.updatedAtMs, after: `, ${deposit} ${loopWords}` };
}

/** How many coins a block shows before it counts the rest as "+N": large blocks, then compact ones. */
export const GROUP_BLOCK_COINS = { full: 6, compact: 4 } as const;

/** An app taking part in a group's loops. */
export interface GroupApp {
  /** The protocol id, or an side market's id; for logos (see icons.ts). */
  protocol: string;
  /** The app's name as the site writes it. */
  name: string;
  /** The app's profile page ("/apps/navi"); null for an app without one. */
  href: string | null;
}

/** A coin a group block shows. */
export interface GroupCoin {
  /** The coin's symbol; for logos (see icons.ts). */
  symbol: string;
  /** The coin's own page ("/earn/usdc"); null when it has none. */
  href: string | null;
}

/** One block: a family of coins, the most its loops pay and what takes part in them. */
export interface GroupBlock {
  /** The group's id, also the last part of its page's address. */
  id: Group['id'];
  /** The group's name, e.g. "Stablecoins". */
  name: string;
  /** The name in a block too narrow for `name` (under 170 px), e.g. "Stables". */
  shortName: string;
  /** The heading of the group's page, e.g. "Stablecoin loops". */
  title: string;
  /** The group's page. */
  href: string;
  /** True for the group whose page this is (mark it with aria-current="page"). */
  current: boolean;
  /** The coin drawn large behind the block (a symbol for icons.ts). */
  markSymbol: string;
  /** The best loop's yearly result at its highest leverage, a fraction (0.7572 for 75.72%). */
  apr: number;
  /** `apr` in percent with two decimals, no % sign: "75.72". */
  aprText: string;
  /** `apr` rounded for a block narrower than 170 px, no % sign: "76" from 10% up, "4.2" below. */
  roughAprText: string;
  /** The highest leverage among the group's loops; 1 when none borrows. */
  maxLeverage: number;
  /** `maxLeverage` with its sign: "×12.7". */
  maxLeverageText: string;
  /** How many loops the group has. */
  loopCount: number;
  /** The word that goes with `loopCount`: "loop" or "loops". */
  loopsWord: string;
  /** "90 loops" or "1 loop"; dropped in a block narrower than 170 px. */
  loopCountText: string;
  /** Every coin in the group's loops, most used first. */
  symbols: string[];
  /** The coins the block shows: the first 6 of `symbols` (4 in compact blocks). */
  shownSymbols: string[];
  /** `shownSymbols` with each coin's page. */
  shownCoins: GroupCoin[];
  /** How many coins of `symbols` the block leaves out. */
  moreCount: number;
  /** "+2" for the coins left out; null when none is. */
  moreText: string | null;
  /** Every app in the group's loops, most used first; dropped in a block narrower than 170 px. */
  apps: GroupApp[];
}

/** The row of group blocks. */
export interface GroupBlocksView {
  /** True on a group's page, where the blocks are smaller and switch between groups. */
  compact: boolean;
  /** The blocks, best rate first. Empty when no group has a loop paying at least 1% a year. */
  blocks: GroupBlock[];
  /** Families of one coin, which can have no loop, whose plain deposit pays at least 1% a year, best first. */
  solos: SoloBlock[];
  /** `GROUPS_EMPTY_TEXT` when `blocks` is empty, otherwise null. */
  emptyText: string | null;
}

/** A family of one coin: its best plain deposit in place of a loop. */
export interface SoloBlock extends Omit<SoloCoin, 'apps'> {
  id: Group['id'];
  /** "WAL deposits". */
  title: string;
  /** Why it has no loop (`SOLO_LINE`). */
  reason: string;
  /** The apps that take the deposit, best rate first. */
  apps: GroupApp[];
}

/** A rate rounded for a narrow block: 55.84% as 56, 4.23% as 4.2. */
export function roughPercent(fraction: number): string {
  const value = fraction * 100;
  return value >= 10 ? Math.round(value).toString() : value.toFixed(1);
}

/** Apps by id, with their names and pages. */
const groupApps = (apps: readonly string[]): GroupApp[] => apps.map((protocol) => ({ protocol, name: appOf(protocol).name, href: appHrefOf(protocol) }));

/** The group blocks for `rates`. `current` marks the group whose page this is; `compact` on a group's page. */
export function groupBlocksView(rates: SiteRates, options: { current?: Group['id'] | undefined; compact?: boolean } = {}): GroupBlocksView {
  const compact = options.compact ?? false;
  const most = compact ? GROUP_BLOCK_COINS.compact : GROUP_BLOCK_COINS.full;
  const blocks = shownGroups(rates).map(({ group, best, loops, maxLeverage, symbols, apps }): GroupBlock => {
    const shownSymbols = symbols.slice(0, most);
    // A symbol is one coin among the group's loops: its type is that of any holding of it.
    const typeOf = new Map(loops.flatMap((loop) => loop.holdings.map((held) => [held.symbol, held.coinType] as const)));
    const moreCount = symbols.length - shownSymbols.length;
    const loopsWord = loops.length === 1 ? 'loop' : 'loops';
    return {
      id: group.id,
      name: group.name,
      shortName: group.short,
      title: group.title,
      href: hrefOfGroup(group),
      current: options.current === group.id,
      markSymbol: group.mark,
      apr: best!.netApr,
      aprText: percent(best!.netApr),
      roughAprText: roughPercent(best!.netApr),
      maxLeverage,
      maxLeverageText: `×${maxLeverage.toFixed(1)}`,
      loopCount: loops.length,
      loopsWord,
      loopCountText: `${loops.length} ${loopsWord}`,
      symbols,
      shownSymbols,
      shownCoins: shownSymbols.map((symbol) => {
        const coinType = typeOf.get(symbol);
        return { symbol, href: coinType === undefined ? null : coinLinkOf(coinType, group, rates) };
      }),
      moreCount,
      moreText: moreCount > 0 ? `+${moreCount}` : null,
      apps: groupApps(apps),
    };
  });
  const solos = GROUPS.flatMap((group): SoloBlock[] => {
    const solo = soloCoinOf(group, rates);
    return solo === null || solo.apr < MIN_GROUP_APR ? [] : [{ ...solo, id: group.id, title: `${solo.symbol} deposits`, reason: SOLO_LINE, apps: groupApps(solo.apps) }];
  }).sort((a, b) => b.apr - a.apr);
  return { compact, blocks, solos, emptyText: blocks.length === 0 ? GROUPS_EMPTY_TEXT : null };
}
