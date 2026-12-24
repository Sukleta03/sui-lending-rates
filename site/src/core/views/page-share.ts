import type { SiteRates } from '../backend.ts';
import { comparable } from '../data/coins.ts';
import { hrefOfLoop, listedLoop, plainOf } from '../data/strategy.ts';
import { coinOfSlug } from './earn/coin-pages.ts';
import { finderView } from './earn/finder.ts';
import { DEFAULT_HISTORY_RANGE } from './loop/history.ts';
import { loopModels, loopPageView, startingPositionView, type LoopReadyView } from './loop/page.ts';
import { loopRule } from './loop/position.ts';
import { depositShare, loopShare, type SharePost } from './share.ts';

/**
 * The share post of a page as it starts, with "Show my amounts" off: the loop at the
 * leverage its calculator opens at and about $1,000, the coin's best deposit at about $1,000. The build draws its card as
 * the page's link preview (/og/loop/<slug>.png, /og/earn/<slug>.png); the loop page's Share button
 * builds its post the same way at whatever leverage the slider holds.
 */

/** Where a loop's share post comes from besides its view. */
export interface LoopPageShareInput {
  /** The page's address without the query: "/loop/…". */
  pathname: string;
  /** The loop's id when the address names it (`/loop?s=<id>`), else `null`. */
  loopParam?: string | null;
  /** When the rates were published, ms. */
  atMs: number;
  /** False puts the position at the page's starting amount and leaves the visitor's amounts out. */
  showAmounts: boolean;
  /** False for the page's own preview: the card says "loop", not "my loop" (`LoopShareInput.own`). */
  own?: boolean;
}

/** The share post of a loop page's position: the APR of a plain deposit and the slide rule worked out here. */
export function loopPageShare(view: LoopReadyView, rates: SiteRates, { pathname, loopParam = null, atMs, showAmounts, own = true }: LoopPageShareInput): SharePost {
  const top = listedLoop(view.id, rates);
  const rule = loopRule(view.id, rates, view.position.leverage.max);
  return loopShare({
    view: showAmounts ? view : startingPositionView(view, rates),
    pathname,
    loopParam,
    plainApr: top ? plainOf(top, rates, showAmounts ? view.position.amount.usd : top.amountUsd) : 0,
    scale: rule.scale,
    zones: rule.zones,
    atMs,
    showAmounts,
    own,
  });
}

/** The share post of a loop's page as it starts (`openingLevel`, starting amount); `null` when the loop cannot be built from `rates`. */
export function pageLoopShare(loopId: string, rates: SiteRates): SharePost | null {
  const view = loopPageView(loopModels(loopId, rates, null, null), {
    id: loopId,
    rates,
    history: undefined,
    past: [],
    range: DEFAULT_HISTORY_RANGE,
    nowMs: null,
  });
  if (view.status !== 'ready') return null;
  // The page's own preview, which anyone may share: the loop, not someone's ("Stablecoins · loop").
  return loopPageShare(view, rates, { pathname: hrefOfLoop({ id: loopId }, rates), atMs: rates.updatedAtMs, showAmounts: false, own: false });
}

/**
 * The share post of a coin's page (/earn/<slug>): the finder's best deposit for the coin at the
 * rate the tables print; `null` when the coin has no page or the finder does not compare it (it picks
 * by symbol, so the coin must be the one it would pick).
 */
export function pageDepositShare(slug: string, rates: SiteRates): SharePost | null {
  const coin = coinOfSlug(rates, slug);
  if (!coin || comparable(rates).find((choice) => choice.symbol === coin.symbol) !== coin) return null;
  const view = finderView(rates, coin.symbol, '');
  return view && view.symbol === coin.symbol ? depositShare(view, false) : null;
}
