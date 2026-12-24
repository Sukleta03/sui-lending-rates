/// <reference types="vite/client" />
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { noteMarkets } from '../site/src/core/data/apps.ts';
import type { SiteRates } from '../src/site/types.ts';
import { allLoops, hrefOfLoop } from '../site/src/core/data/strategy.ts';
import { coinPagesOf } from '../site/src/core/views/earn/coin-pages.ts';
import { loopModels, loopPageView } from '../site/src/core/views/loop/page.ts';
import { loopPageShare, pageDepositShare, pageLoopShare } from '../site/src/core/views/page-share.ts';
import { ogCardPngs } from '../site/src/lib/og-card.ts';
import { OG_WIDE_HEIGHT, OG_WIDE_WIDTH, pageOgImage, SITE_OG_IMAGE } from '../site/src/lib/og-image.ts';
import { CARD_HEIGHT, CARD_WIDTH } from '../site/src/lib/share-card.ts';

const SITE = resolve(__dirname, '../site');
const rates = JSON.parse(readFileSync(resolve(SITE, 'public/rates.json'), 'utf8')) as SiteRates;
noteMarkets(rates);

describe("a loop page's share card", () => {
  const loop = allLoops(rates)[0]!;
  const post = pageLoopShare(loop.id, rates)!;

  it('is the position the page starts with: its opening leverage, the starting amount, no amounts', () => {
    const start = loopPageView(loopModels(loop.id, rates, null, null), { id: loop.id, rates, history: undefined, past: [], range: 180, nowMs: null });
    if (start.status !== 'ready') throw new Error('the first loop cannot be built');
    expect(post.card.title).toBe(start.head.title);
    expect(post.card.facts.map((fact) => fact.label)).toEqual(['Leverage', 'Vs a plain deposit', 'Opening cost', 'Liquidated if']);
    expect(post.card.facts[0]!.value).toBe(start.position.leverage.text);
    expect(post.card.ruler!.at).toBeLessThan(1);
    expect(post.card.ruler!.at).toBeGreaterThan(0);
    expect(post.card.dateText).toContain('UTC');
    expect(post.path).toBe(`${hrefOfLoop(loop, rates)}?x=${Number(start.position.leverage.value.toFixed(2))}`);
    expect(JSON.stringify(post)).not.toContain('$');
  });

  it("is the card the Share button draws with amounts off, whatever amount was typed, but for the kicker's \"my\"", () => {
    const typed = loopPageView(loopModels(loop.id, rates, null, '123456'), { id: loop.id, rates, history: undefined, past: [], range: 180, nowMs: null });
    if (typed.status !== 'ready') throw new Error('the first loop cannot be built');
    const shared = loopPageShare(typed, rates, { pathname: hrefOfLoop(loop, rates), atMs: rates.updatedAtMs, showAmounts: false });
    expect({ ...shared, card: { ...shared.card, kicker: shared.card.kicker.replace(' · my ', ' · ') } }).toEqual(post);
  });

  it('is null for a loop the rates cannot build, and the page then keeps the site picture', () => {
    expect(pageLoopShare('loop:nowhere.ABC:nowhere.DEF', rates)).toBeNull();
    expect(pageOgImage('loop', 'nowhere', null)).toEqual(SITE_OG_IMAGE);
    expect(pageOgImage('loop', 'some-loop', post)).toEqual({
      path: '/og/loop/some-loop.png',
      width: CARD_WIDTH,
      height: CARD_HEIGHT,
      alt: 'Share card of this loop on Sui APR Compass',
      wide: { path: '/og/x/loop/some-loop.png', width: 1200, height: 630 },
    });
  });
});

describe("a coin page's share card", () => {
  it("is the coin's best deposit at the starting amount, linking to the coin's page", () => {
    const pages = coinPagesOf(rates);
    const built = pages.map((page) => ({ page, post: pageDepositShare(page.slug, rates) })).filter((one) => one.post !== null);
    expect(built.length).toBeGreaterThan(0);
    for (const { page, post } of built) {
      expect(post!.card.title.startsWith(`${page.symbol} on `)).toBe(true);
      expect(post!.card.kicker).toBe(`Deposit · best place for ${page.symbol}`);
      expect(post!.card.facts[0]!.label).toBe('Places compared');
      expect(post!.path).toBe(`/earn/${page.slug}`);
    }
    expect(pageDepositShare('no-such-coin', rates)).toBeNull();
  });
});

describe('the card drawn at build time', { timeout: 30_000 }, () => {
  it("is two PNGs: the card as drawn, and X's 1200 by 630", async () => {
    const post = pageLoopShare(allLoops(rates)[0]!.id, rates)!;
    const { tall, wide } = await ogCardPngs(post.card, 'suiaprcompass.com', SITE);
    for (const [png, width, height] of [[tall, CARD_WIDTH, CARD_HEIGHT], [wide, OG_WIDE_WIDTH, OG_WIDE_HEIGHT]] as const) {
      expect(png.subarray(1, 4).toString('ascii')).toBe('PNG');
      expect(png.readUInt32BE(16)).toBe(width);
      expect(png.readUInt32BE(20)).toBe(height);
    }
    expect([OG_WIDE_WIDTH, OG_WIDE_HEIGHT]).toEqual([1200, 630]);
  });

  it("says the page's loop, not someone's, and prints only signs the card's faces have", () => {
    for (const loop of allLoops(rates).slice(0, 12)) {
      const card = pageLoopShare(loop.id, rates)?.card;
      if (!card) continue;
      expect(card.kicker).not.toMatch(/\bmy\b/i);
      // The loop's arrow is drawn, not set; nothing else outside the faces' latin set.
      const printed = [card.kicker, card.title.replaceAll('⇄', ''), card.byline, card.heroText, card.fine, card.ruler?.label ?? '', card.ruler?.rangeText ?? '', ...(card.ruler?.marks ?? []), ...card.bars.map((bar) => bar.label), ...card.facts.flatMap((fact) => [fact.label, fact.value, fact.note])].join('');
      expect([...printed].filter((char) => !/[\u0020-\u007e\u00a0-\u00ff\u2013\u2014\u2018\u2019\u201c\u201d\u2026\u2212\u00d7\u00b7]/.test(char))).toEqual([]);
    }
  });
});
