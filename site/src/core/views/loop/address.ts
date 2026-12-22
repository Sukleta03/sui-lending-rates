import type { SiteRates } from '../../backend.ts';
import { appOf } from '../../data/apps.ts';
import { addressStart } from '../../data/coins.ts';
import { DESCRIPTION_MAX, TITLE_MOST, withSite } from '../../data/seo.ts';
import {
  allLoops,
  groupOfLoop,
  hrefOfGroup,
  hrefOfLoop,
  pageOfGoneLoop,
  shownGroups,
  slugOfLoop,
  titleOf,
  type Holding,
  type Strategy,
  loopAppsText,
} from '../../data/strategy.ts';
import { LOOP_COPY } from './copy.ts';

/**
 * Which loop an address names and where an address that names none leads, a loop page's title,
 * description and breadcrumbs, and the loops related to it. Words and rules only, no markup.
 */

/**
 * The loop a page shows. A built page passes its `loopId`. The fallback page reads it from the
 * address: `?s=<id>` (the old address) or `/loop/<slug>` of a loop that appeared after the build,
 * looked up in the live rates. `null` while such a slug is not found and the first fresh rates
 * have not arrived yet; `''` when there is nothing to show.
 */
export function loopIdFromAddress(
  loopId: string | undefined,
  search: string,
  pathname: string,
  rates: SiteRates,
  fetched: boolean,
): string | null {
  if (loopId !== undefined) return loopId;
  const fromQuery = new URLSearchParams(search).get('s');
  const slug = loopSlugOf(pathname);
  const found = slug === undefined ? undefined : allLoops(rates).find((loop) => slugOfLoop(loop, rates) === slug)?.id;
  return fromQuery ?? found ?? (slug === undefined || fetched ? '' : null);
}

/** The slug of a loop page's address (`/loop/<slug>`); undefined for any other address. */
export function loopSlugOf(pathname: string): string | undefined {
  return pathname.match(/^\/loop\/([^/]+?)(?:\.html)?\/?$/)?.[1];
}

/** The query of a family page's address that says the visitor asked for a loop that is gone. */
export const GONE_QUERY = '?gone=1';

/**
 * Where the fallback page sends a visitor whose `/loop/<slug>` names no loop in the fresh rates:
 * the loop is gone, and its family's page says so and lists the ones there are now. `null` while
 * there is a loop to show or nothing is known yet, and for an address that names no coin we list:
 * the page then says itself that there is no such loop.
 */
export function goneLoopTarget(found: string | null, pathname: string, rates: Pick<SiteRates, 'legs'>): string | null {
  const slug = loopSlugOf(pathname);
  const page = found === '' && slug !== undefined ? pageOfGoneLoop(slug, rates) : null;
  return page === null ? null : `${page}${GONE_QUERY}`;
}

/** How many coins each kind of loop names in its id (`loop:navi.USDC:navi.USDT` names two). */
const LEGS_OF_KIND: Readonly<Record<string, number>> = { loop: 2, relay: 3, 'cross-loop': 4 };

/**
 * True when `id` names a loop whose coins the rates list (`loop:navi.USDC:navi.USDT`), whether or
 * not it can be built now. False for an empty or mistyped id: no loop lives at that address.
 */
export function isLoopId(id: string, rates: Pick<SiteRates, 'legs'>): boolean {
  const [kind = '', ...names] = id.split(':');
  return (
    LEGS_OF_KIND[kind] === names.length &&
    names.every((name) => {
      const dot = name.indexOf('.');
      return dot > 0 && rates.legs.some((leg) => leg.protocol === name.slice(0, dot) && leg.symbol === name.slice(dot + 1));
    })
  );
}

/**
 * The page of the loop an old address (`?s=<id>`) names, when the build made one: the browser is
 * sent there. `null` when the address has no `?s=` or its loop has no page (it appeared after the
 * build, or never existed). `built` are the rates the pages were built from.
 */
export function builtPageOf(search: string, built: SiteRates): string | null {
  const id = new URLSearchParams(search).get('s');
  if (!id) return null;
  const loop = allLoops(built).find((candidate) => candidate.id === id);
  return loop ? hrefOfLoop(loop, built) : null;
}

/** What a title adds after the loop when it stays within `TITLE_MOST`. */
const TITLE_TOPIC = ': APR and risk';

/**
 * The loop's coins as names in a title or description: a coin whose symbol differs from another's
 * only in case (Suilend's WBTC and wBTC) gets the start of its address the first time it is named,
 * "WBTC (0x41f9…)", and its bare symbol after that.
 */
function coinNames(loop: Strategy, rates: Pick<SiteRates, 'legs'>): string[] {
  const named = new Set<string>();
  return loop.holdings.map((held) => {
    const twin = rates.legs.some((other) => other.symbol !== held.symbol && other.symbol.toLowerCase() === held.symbol.toLowerCase());
    if (!twin || named.has(held.symbol)) return held.symbol;
    named.add(held.symbol);
    return `${held.symbol} (0x${addressStart(held.coinType)}…)`;
  });
}

/**
 * The loop named by its coins for a title, as `titleOf` names it but with a twin coin's address
 * only once: "wBTC (0xaafb…) / WBTC (0x41f9…) ⇄ xBTC / wBTC".
 */
export function loopPairText(loop: Strategy, rates: Pick<SiteRates, 'legs'>): string {
  const [a, b, c, d] = coinNames(loop, rates);
  switch (loop.kind) {
    case 'deposit':
      return a!;
    case 'loop':
      return `${a} / ${b}`;
    case 'relay':
      return `${a} / ${b} → ${c}`;
    case 'cross-loop':
      return `${a} / ${b} ⇄ ${c} / ${d}`;
  }
}

/**
 * The <title> of a loop's page, the same on the built page and in the browser: "USDC / USDT loop
 * on NAVI: APR and risk | Sui APR Compass". ": APR and risk" only within 60 characters, and the
 * site's name only when that still fits 60 (`withSite`). No figures: they would be stale between builds.
 */
export function loopPageTitle(loop: Strategy, rates: Pick<SiteRates, 'legs'>): string {
  const named = `${loopPairText(loop, rates)} loop on ${loopAppsText(loop)}`;
  return withSite(named.length + TITLE_TOPIC.length <= TITLE_MOST ? `${named}${TITLE_TOPIC}` : named);
}

/**
 * How the loop works, in one short clause for its description: "Deposit USDC on NAVI, borrow USDT,
 * swap it to USDC and deposit again".
 */
function mechanicOf(loop: Strategy, rates: Pick<SiteRates, 'legs'>): string {
  const [a, b, c, d] = coinNames(loop, rates);
  const [held] = loop.holdings;
  const home = appOf(loop.protocols[0]!).name;
  const away = loop.protocols[1] ? appOf(loop.protocols[1]).name : home;
  const as = (from: Holding | undefined, to: Holding | undefined, name: string | undefined) => (from?.symbol === to?.symbol ? '' : ` as ${name}`);
  switch (loop.kind) {
    case 'deposit':
      return `Deposit ${a} on ${home}`;
    case 'loop':
      return held!.symbol === loop.holdings[1]!.symbol
        ? `Deposit ${a} on ${home}, borrow it against itself and deposit that again`
        : `Deposit ${a} on ${home}, borrow ${b}, swap it to ${held!.symbol} and deposit again`;
    case 'relay':
      return `Deposit ${a} on ${home}, borrow ${b} and lend it${as(loop.holdings[1], loop.holdings[2], c)} on ${away}`;
    case 'cross-loop':
      return `Deposit ${a} on ${home}, borrow ${b}, lend it${as(loop.holdings[1], loop.holdings[2], c)} on ${away}, borrow ${d} there and loop back`;
  }
}

/**
 * The meta description of a loop's page: how the loop works first, then what the page compares it
 * with (a plain deposit of its start coin), in the longest wording that fits 155 characters. Not
 * the title again, and no figures: they would be stale.
 */
export function loopPageDescription(loop: Strategy, rates: Pick<SiteRates, 'legs'>): string {
  const mechanic = mechanicOf(loop, rates);
  const plain = `a plain ${loop.holdings[0]!.symbol} deposit`;
  const wordings = [
    `${mechanic}: what that pays at each leverage next to ${plain}, how close it sits to liquidation and how it paid before.`,
    `${mechanic}: what that pays at each leverage next to ${plain}, and how close it sits to liquidation.`,
    `${mechanic}: its APR next to ${plain}, and its liquidation risk.`,
    `${mechanic}: its APR next to ${plain}.`,
    `${mechanic}, next to ${plain}.`,
  ];
  return wordings.find((wording) => wording.length <= DESCRIPTION_MAX) ?? wordings[wordings.length - 1]!;
}

/** One step of the breadcrumb trail. */
export interface Crumb {
  /** The words shown. */
  label: string;
  /** Where it leads; `null` for the page itself (not a link). */
  href: string | null;
}

/** The breadcrumb trail of a loop: Loops, its group when it has one, the loop. */
export function loopCrumbs(top: Strategy, rates: SiteRates): Crumb[] {
  const group = groupOfLoop(top, rates);
  return [
    { label: LOOP_COPY.crumbsHome, href: LOOP_COPY.crumbsHomeHref },
    ...(group ? [{ label: group.name, href: hrefOfGroup(group) }] : []),
    { label: titleOf(top, rates), href: null },
  ];
}

/** A link to a related loop under a loop's page. */
export interface RelatedLoop {
  /** The loop's page. */
  href: string;
  /** The loop named by its coins: "USDC / USDT". */
  title: string;
  /** "on NAVI and Suilend". */
  appsText: string;
  /** How it relates: "Same pair", "Same start coin", "The other way round". */
  why: string;
}

/** The best loop of each family, offered where an address names no loop we know. */
export function familyBest(rates: SiteRates): RelatedLoop[] {
  return shownGroups(rates).map(({ group, best }) => ({
    href: hrefOfLoop(best!, rates),
    title: titleOf(best!, rates),
    appsText: `on ${loopAppsText(best!)}`,
    why: group.name,
  }));
}

/** The related loops list at most this many. */
export const RELATED_MOST = 8;

/** A built loop page's related loops list at least this many when the build has them. */
export const RELATED_LEAST = 5;

/**
 * Loops related to `loop` among `loops` (the loops that have pages), never `loop` itself: the same
 * coins in other apps first, then other loops from the same start coin, and the reverse of a loop
 * across two apps (which starts in the other app), kept last but always listed. Best APR first
 * within each kind. Each names its coins and apps, so every link reads differently.
 */
export function relatedLoops(loop: Strategy, loops: Strategy[], rates: SiteRates): RelatedLoop[] {
  const symbols = loop.holdings.map((held) => held.symbol).join('|');
  const others = loops.filter((other) => other.id !== loop.id).sort((a, b) => b.netApr - a.netApr);
  const samePair = others.filter((other) => other.kind === loop.kind && other.holdings.map((held) => held.symbol).join('|') === symbols);
  const sameStart = others.filter((other) => other.holdings[0]!.coinType === loop.holdings[0]!.coinType);
  const [kind, a, b, c, d] = loop.id.split(':');
  const reverse = kind === 'cross-loop' ? others.find((other) => other.id === `cross-loop:${c}:${d}:${a}:${b}`) : undefined;
  const picked = new Map<string, { other: Strategy; why: string }>();
  const take = (list: Strategy[], why: string, upTo: number) => {
    for (const other of list) {
      if (picked.size >= upTo) break;
      if (other !== reverse && !picked.has(other.id)) picked.set(other.id, { other, why });
    }
  };
  const room = RELATED_MOST - (reverse ? 1 : 0);
  take(samePair, 'Same pair', room);
  take(sameStart, 'Same start coin', room);
  // Too few of those: the best loops of the same family, then the best of all, make up the least.
  const least = RELATED_LEAST - (reverse ? 1 : 0);
  const group = groupOfLoop(loop, rates);
  if (group) take(others.filter((other) => groupOfLoop(other, rates) === group), 'Same family', least);
  take(others, 'Pays most', least);
  if (reverse) picked.set(reverse.id, { other: reverse, why: 'The other way round' });
  return [...picked.values()].map(({ other, why }) => ({
    href: hrefOfLoop(other, rates),
    title: titleOf(other, rates),
    appsText: `on ${loopAppsText(other)}`,
    why,
  }));
}
