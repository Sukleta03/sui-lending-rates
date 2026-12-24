import type { SiteRates } from '../backend.ts';
import { stamp } from '../data/format.ts';
import { ABOUT_PATH, SITE_NAME } from '../data/seo.ts';
import { useNow, useRates } from '../data/store.ts';

/**
 * What every page carries around its content: the site's name, the sections in the menu, the
 * "how fresh are the rates" badge and the footer's lines. Words and rules only, no markup.
 */

export { SITE_NAME };

/** The section a page belongs to; 'none' for pages outside the menu. */
export type Section = 'loops' | 'earn' | 'borrow' | 'vaults' | 'apps' | 'about' | 'none';

export interface NavLink {
  href: string;
  label: string;
  /** True for the section the page belongs to (mark it with aria-current="page"). */
  current: boolean;
}

export function navLinks(current: Section): NavLink[] {
  return [
    { href: '/', label: 'Loops', current: current === 'loops' },
    { href: '/earn', label: 'Deposit rates', current: current === 'earn' },
    { href: '/borrow', label: 'Borrow', current: current === 'borrow' },
    { href: '/vaults', label: 'Vaults', current: current === 'vaults' },
    { href: '/apps', label: 'Apps', current: current === 'apps' },
    { href: ABOUT_PATH, label: 'About', current: current === 'about' },
  ];
}

/** That the site speaks for no one at Sui: the footer's first line, and said again on /about. */
export const NOT_AFFILIATED = `${SITE_NAME} is an independent project and is not affiliated with, endorsed or sponsored by the Sui Foundation or Mysten Labs.`;

/** The footer's two statements, in order. Both must be on every page, word for word. */
export const FOOTER_LINES: readonly string[] = [
  NOT_AFFILIATED,
  'Rates are information, not financial advice. Data: the Sui blockchain (Suilend, NAVI, Scallop, Current, Fluid, DeepBook Margin, Ember, Haedal, Volo, Bucket), Merkl, DefiLlama (also app logos), Cetus swap quotes.',
];

/**
 * Rates older than this are a snapshot, not a live feed, and the badge says so. The server uploads
 * rates.json every 5 minutes, 25 s after the collector's minute pass, so a healthy file is 0 to about
 * 6 minutes old: the window is 7 minutes, one missed upload still reads as stale.
 */
export const LIVE_WITHIN_MS = 7 * 60_000;

/** What the badge says while the rates are fresh: how old they are, "3 min ago"; "just now" in the first minute. */
export function ageText(ageSeconds: number): string {
  return ageSeconds < 60 ? 'just now' : `${Math.floor(ageSeconds / 60)} min ago`;
}

export interface LiveBadgeView {
  /** True when the rates were published within the last seven minutes (LIVE_WITHIN_MS). */
  live: boolean;
  /** When the rates were published. */
  updatedAtMs: number;
  /** Seconds since then; `null` on the server and before the page is live. */
  ageSeconds: number | null;
  /** The full text: "Rates updated 3 min ago" or "Rates from 10 Dec 2026, 17:01 UTC". */
  text: string;
  /** The text for a narrow screen: "3 min ago" or "10 Dec 2026, 17:01 UTC". */
  shortText: string;
}

/** How often the badge looks at the clock; the fuse's transition (LiveBadge.css) lasts as long. */
export const LIVE_TICK_MS = 5000;

/** `nowMs` is null on the server and before the page is live: the badge then shows the date. */
export function liveBadgeView(updatedAtMs: number, nowMs: number | null): LiveBadgeView {
  const ageMs = nowMs === null ? null : nowMs - updatedAtMs;
  const live = ageMs !== null && ageMs < LIVE_WITHIN_MS;
  const ageSeconds = ageMs === null ? null : Math.max(0, Math.floor(ageMs / 1000));
  if (live && ageSeconds !== null) {
    const age = ageText(ageSeconds);
    return { live, updatedAtMs, ageSeconds, text: `Rates updated ${age}`, shortText: age };
  }
  return { live, updatedAtMs, ageSeconds, text: `Rates from ${stamp(updatedAtMs)}`, shortText: stamp(updatedAtMs) };
}

/**
 * The badge of the rates on the page. No second is printed, so it ticks only for the fuse and the
 * moment the rates turn stale: every 5 s, the fuse's own transition bridging the steps.
 */
export function useLiveBadge(initial: SiteRates): LiveBadgeView {
  const rates = useRates(initial);
  const now = useNow(LIVE_TICK_MS);
  return liveBadgeView(rates.updatedAtMs, now);
}
