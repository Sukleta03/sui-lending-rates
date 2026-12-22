import type { SiteRates } from '../core/backend.ts';
import { buildTimeRates } from '../core/data/build.ts';
import { SITE_NAME } from '../core/data/seo.ts';
import { allLoops, slugOfLoop } from '../core/data/strategy.ts';
import { coinPagesOf } from '../core/views/earn/coin-pages.ts';
import { pageDepositShare, pageLoopShare } from '../core/views/page-share.ts';
import type { SharePost } from '../core/views/share.ts';
import { CARD_HEIGHT, CARD_WIDTH } from './share-card.ts';

/**
 * A page's link preview: the site's picture (/og.png), or the page's own share card drawn by the
 * build (see lib/og-card.ts) twice over: as drawn, 4:5 (/og/loop/<slug>.png, og:image, which
 * Telegram and most others show whole), and set in a 1200 by 630 sheet (/og/x/loop/<slug>.png,
 * twitter:image: X crops its large preview to 1.91:1). The words under it (alt) are fixed: no
 * figure of the moment goes into a page's tags.
 */
export interface OgImage {
  /** The picture's path on the site: "/og/loop/navi-usdc-navi-usdt.png". */
  path: string;
  width: number;
  height: number;
  /** What the picture shows, in words without figures. */
  alt: string;
  /** X's picture when it is another one (1200 by 630): "/og/x/loop/navi-usdc-navi-usdt.png". */
  wide?: { path: string; width: number; height: number };
}

/** The site's picture, for every page without a card of its own. */
export const SITE_OG_IMAGE: OgImage = {
  path: '/og.png',
  width: 1200,
  height: 630,
  alt: `${SITE_NAME}: loops on Sui, compared`,
};

/** X's picture size: the card scaled to fit, in the middle of a sheet of its own paper. */
export const OG_WIDE_WIDTH = 1200;
export const OG_WIDE_HEIGHT = 630;

/** The fixed words under each kind of card. */
const CARD_ALT = {
  loop: `Share card of this loop on ${SITE_NAME}`,
  earn: `Share card of the best deposit for this coin on ${SITE_NAME}`,
} as const;

/**
 * The preview of a loop's or a coin's page: its card when `post` was built (the build draws it at
 * /og/<kind>/<slug>.png from the same post), else the site's picture, with a line in the build's log.
 */
export function pageOgImage(kind: 'loop' | 'earn', slug: string, post: SharePost | null): OgImage {
  if (post === null) {
    console.warn(`[og] no share card for /${kind}/${slug}: the page keeps ${SITE_OG_IMAGE.path}`);
    return SITE_OG_IMAGE;
  }
  return {
    path: `/og/${kind}/${slug}.png`,
    width: CARD_WIDTH,
    height: CARD_HEIGHT,
    alt: CARD_ALT[kind],
    wide: { path: `/og/x/${kind}/${slug}.png`, width: OG_WIDE_WIDTH, height: OG_WIDE_HEIGHT },
  };
}

/** The posts this build has worked out, by page and the rates' time: a page and its picture ask for the same one. */
const built = new Map<string, SharePost | null>();

/** The post of `key`, made the first time; one that fails is logged and is no post, never a failed build. */
function once(key: string, make: () => SharePost | null): SharePost | null {
  if (!built.has(key)) {
    try {
      built.set(key, make());
    } catch (error) {
      console.warn(`[og] the share card of ${key} failed: ${error instanceof Error ? error.message : String(error)}`);
      built.set(key, null);
    }
  }
  return built.get(key)!;
}

/** A loop page's share post at build time (`pageLoopShare`), worked out once for the page and its picture. */
export function buildTimeLoopShare(loopId: string, rates: SiteRates): SharePost | null {
  return once(`loop ${rates.updatedAtMs} ${loopId}`, () => pageLoopShare(loopId, rates));
}

/** A coin page's share post at build time (`pageDepositShare`), worked out once for the page and its picture. */
export function buildTimeDepositShare(slug: string, rates: SiteRates): SharePost | null {
  return once(`earn ${rates.updatedAtMs} ${slug}`, () => pageDepositShare(slug, rates));
}

/** Every coin page whose card can be built, for the two endpoints that draw it. */
export function coinCardPaths() {
  const rates = buildTimeRates();
  return coinPagesOf(rates).flatMap((page) => {
    const post = buildTimeDepositShare(page.slug, rates);
    return post ? [{ params: { slug: page.slug }, props: { card: post.card } }] : [];
  });
}

/** Every loop page whose card can be built, for the two endpoints that draw it. */
export function loopCardPaths() {
  const rates = buildTimeRates();
  return allLoops(rates).flatMap((loop) => {
    const post = buildTimeLoopShare(loop.id, rates);
    return post ? [{ params: { slug: slugOfLoop(loop, rates) }, props: { card: post.card } }] : [];
  });
}
