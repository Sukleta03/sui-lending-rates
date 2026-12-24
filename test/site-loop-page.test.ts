/// <reference types="vite/client" />
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { OFF_RECORD_APPS, appOf, homeOf, noteMarkets } from '../site/src/core/data/apps.ts';
import { datedText, money, stamp } from '../site/src/core/data/format.ts';
import { SMALLEST_SHOWN_APR } from '../src/site/thresholds.ts';
import { upToUsd } from '../src/site/format.ts';
import type { Strategy } from '../src/site/loops.ts';
import type { SiteHistory, SiteRates } from '../src/site/types.ts';
import { allLoops, healthOf, hrefOfLoop, strategyAt, titleOf, loopAppsText } from '../site/src/core/data/strategy.ts';
import {
  builtPageOf,
  isLoopId,
  loopPageDescription,
  loopPageTitle,
  loopPairText,
  RELATED_LEAST,
  RELATED_MOST,
  relatedLoops,
} from '../site/src/core/views/loop/address.ts';
import { LOOP_COPY } from '../site/src/core/views/loop/copy.ts';
import { historyCaveat, historySection, historyStopped } from '../site/src/core/views/loop/history.ts';
import { loopAsOf, loopHead, loopTiles, sizeLimitKind } from '../site/src/core/views/loop/overview.ts';
import { builtHistoryView, loopModels, loopPageView, notesAt, resultParts, sizeNote } from '../site/src/core/views/loop/page.ts';
import { AMOUNT_LIMIT_NOTE, nextAmount } from '../site/src/core/data/amount-field.ts';
import { levelAsked, levelForSlider, loopRule, openingLevel, paybackCaution } from '../site/src/core/views/loop/position.ts';
import { DESCRIPTION_MAX, TITLE_MOST } from '../site/src/core/data/seo.ts';

const rates = JSON.parse(readFileSync(resolve(__dirname, '../site/public/rates.json'), 'utf8')) as SiteRates;
noteMarkets(rates);
const loops = allLoops(rates);
/** A loop's title runs past this many characters only when its coins and apps alone do. */
const TITLE_CAP = 70;

/** The page view of `id` at the highest leverage and about $1,000. */
function pageOf(id: string, fromAddress: boolean) {
  return loopPageView(loopModels(id, rates, 1, null), { id, rates, fromAddress, history: undefined, past: [], range: 180, nowMs: null });
}

/** The sum of signed percent texts ("+59.22%", "−46.77%") in hundredths. */
function hundredthsOf(texts: string[]): number {
  return texts.reduce((sum, text) => sum + Math.round(Number(text.replace('−', '-').replace('%', '')) * 100), 0);
}

describe('the loop amount field', () => {
  it('takes a million, typed or pasted with separators, without dropping a digit', () => {
    expect(nextAmount('1000', '1,000,000')).toEqual({ text: '1,000,000', refused: false });
    expect(nextAmount('1000', '2500000')).toEqual({ text: '2500000', refused: false });
    expect(nextAmount('1000', '1,000,000.50')).toEqual({ text: '1,000,000.50', refused: false });
    expect(nextAmount('1000', '999,999,999')).toEqual({ text: '999,999,999', refused: false });
  });

  it('refuses an amount longer than it takes instead of cutting digits from it, and says so', () => {
    expect(nextAmount('123456789', '1234567890')).toEqual({ text: '123456789', refused: true });
    expect(nextAmount(null, '1,000,000,000')).toEqual({ text: null, refused: true });
    const id = loops[0]!.id;
    const refused = loopPageView(loopModels(id, rates, 1, '123456789', 1), { id, rates, history: undefined, past: [], range: 180, nowMs: null });
    expect(refused.status === 'ready' && refused.position.amount.note).toBe(AMOUNT_LIMIT_NOTE);
    expect(pageOf(id, false).status === 'ready' && (pageOf(id, false) as { position: { amount: { note: string | null } } }).position.amount.note).toBeNull();
  });

  it('writes the amount’s dollar value with the dollar sign', () => {
    for (const loop of loops) {
      const view = pageOf(loop.id, false);
      if (view.status !== 'ready') continue;
      expect(view.position.amount.usdText, loop.id).toMatch(/^−?\$\d/);
      expect(view.position.amount.usdText).toBe(`$${money(view.position.amount.usd)}`);
    }
    const typed = loopPageView(loopModels(loops[0]!.id, rates, 1, '0'), { id: loops[0]!.id, rates, history: undefined, past: [], range: 180, nowMs: null });
    expect(typed.status === 'ready' && typed.position.amount.usdText).toBe('$0.00');
  });
});

describe('a refresh that brings only a new time', () => {
  it('rewrites the time in the notes and nothing else', () => {
    const view = pageOf(loops[0]!.id, false);
    if (view.status !== 'ready') throw new Error('not ready');
    const later = rates.updatedAtMs + 2 * 3_600_000;
    const moved = notesAt(view.notes, later);
    expect(moved.ratesAtMs).toBe(later);
    const words = moved.items.map((note) => (typeof note === 'string' ? note : datedText(note))).join('\n');
    expect(words).toContain(`These are the rates of ${stamp(later)}.`);
    expect(words).not.toContain(stamp(rates.updatedAtMs));
    expect(moved.items.filter((item, i) => item !== view.notes.items[i])).toHaveLength(1);
    expect(notesAt(view.notes, rates.updatedAtMs)).toBe(view.notes);
  });

  it('puts the refusal line up anew on each refusal in a row', () => {
    const id = loops[0]!.id;
    const at = (refusals: number) => {
      const view = loopPageView(loopModels(id, rates, 1, '123456789', refusals), { id, rates, history: undefined, past: [], range: 180, nowMs: null });
      return view.status === 'ready' ? view.position.amount : null;
    };
    expect(at(1)?.refusals).toBe(1);
    expect(at(2)?.refusals).toBe(2);
    expect(at(2)?.note).toBe(AMOUNT_LIMIT_NOTE);
    expect(at(0)?.note).toBeNull();
  });
});

describe('the history of a loop with a bonus paid off the chain', () => {
  const history = { days: [], legs: {} } as unknown as SiteHistory;
  const points = [
    { atMs: Date.UTC(2026, 11, 1), netApr: 0.04 },
    { atMs: Date.UTC(2026, 11, 2), netApr: 0.05 },
  ];
  const offRecord = (loop: Strategy) =>
    loop.holdings.some((held) => OFF_RECORD_APPS.includes(homeOf(held.protocol)) && held.rewardApr >= SMALLEST_SHOWN_APR);

  it('says by the averages that they count only the interest of that app, and the rate at the top counts the bonus', () => {
    const fluid = loops.filter(offRecord);
    expect(fluid.length).toBeGreaterThan(0);
    for (const loop of fluid) {
      const caveat = historyCaveat(loop, rates);
      expect(caveat, loop.id).toMatch(/^Interest only for Fluid.*The rate at the top of the page counts it\.$/);
      const section = historySection(loop, history, points, 180, caveat);
      expect(section.state === 'ready' && section.caveat).toBe(caveat);
      // The day at the end of the chart's line, named: no second "today" beside the page's rate.
      expect(section.state === 'ready' && [section.lastDay, section.chart.last.valueText]).toEqual([{ label: 'Last day, 2 Dec', aprText: '5.00%' }, '5.00%']);
    }
  });

  it('says when the record of a loop stops before the site\u2019s own', () => {
    const until = (day: number) => ({ days: [{ epoch: 1, atMs: Date.UTC(2026, 11, day) }], legs: {} }) as unknown as SiteHistory;
    expect(historyStopped(points, until(3))).toBeNull();
    expect(historyStopped(points, until(20))).toMatch(/^The record stops on 2 Dec 2026: /);
    const section = historySection(loops[0]!, until(20), points, 180, 'A caveat.');
    expect(section.caveat).toMatch(/^The record stops on 2 Dec 2026: .* A caveat\.$/);
  });

  it('keeps the chart of the build while the history loads and when it could not be loaded', () => {
    const id = loops[0]!.id;
    const built = { average: null, points: points.map(({ atMs, netApr }): [number, number] => [atMs, netApr]), stopped: 'The record stops.' };
    for (const history of [undefined, null]) {
      const view = loopPageView(loopModels(id, rates, null, null), { id, rates, history, past: [], range: 180, nowMs: null });
      if (view.status !== 'ready') throw new Error('the loop is there');
      expect(view.history.state).toBe(history === null ? 'failed' : 'loading');
      const shown = builtHistoryView(view, built, 180);
      expect(shown.state === 'ready' && shown.lastDay).toEqual({ label: 'Last day, 2 Dec', aprText: '5.00%' });
      // That the record stopped is said before the history arrives too.
      expect(shown.state === 'ready' && shown.caveat).toMatch(/^The record stops\./);
      expect(builtHistoryView(view, null, 180)).toBe(view.history);
    }
  });

  it('says nothing for loops whose bonuses are all on the daily record', () => {
    for (const loop of loops.filter((loop) => !offRecord(loop))) expect(historyCaveat(loop, rates), loop.id).toBeNull();
  });
});

describe('an address without a loop', () => {
  it('says the loop was not found for an empty, mistyped or cut id', () => {
    for (const id of ['', 'bogus', 'loop:navi.USDC', 'loop:navi.NOPE:navi.USDT', 'deposit:navi.USDC']) {
      const view = pageOf(id, true);
      expect(view.status, id).toBe('missing');
      expect(view.status !== 'ready' && view.status !== 'waiting' && view.text).toBe(LOOP_COPY.notFound);
    }
    expect(pageOf('', false).status).toBe('missing');
  });

  it('keeps "not available right now" for a loop whose coins are listed but which cannot be built', () => {
    // Both coins are listed, but a loan in one app cannot back a deposit in another.
    const id = 'loop:navi.USDC:suilend.USDT';
    expect(isLoopId(id, rates)).toBe(true);
    const view = pageOf(id, true);
    expect(view.status).toBe('unavailable');
    expect(view.status === 'unavailable' && view.text).toBe(LOOP_COPY.unavailable);
  });

  it('tells a loop id from anything else', () => {
    expect(isLoopId(loops[0]!.id, rates)).toBe(true);
    expect(isLoopId('relay:navi.USDC:navi.USDT', rates)).toBe(false);
    expect(isLoopId('loop:.USDC:navi.USDT', rates)).toBe(false);
  });
});

describe('the old address /loop?s=<id>', () => {
  it('leads to the page of a loop the build made, and nowhere for any other id', () => {
    const loop = loops[0]!;
    expect(builtPageOf(`?s=${encodeURIComponent(loop.id)}`, rates)).toBe(hrefOfLoop(loop, rates));
    expect(builtPageOf('?s=loop:navi.USDC:suilend.USDT', rates)).toBeNull();
    expect(builtPageOf('?s=', rates)).toBeNull();
    expect(builtPageOf('', rates)).toBeNull();
  });
});

describe('titles, descriptions and headlines of the built loop pages', () => {
  const titles = loops.map((loop) => loopPageTitle(loop, rates));

  it('gives every loop page a title of its own, with the site name only when it fits 60 characters', () => {
    expect(new Set(titles).size).toBe(loops.length);
    expect(new Set(titles.map((title) => title.toLowerCase())).size).toBe(loops.length);
    for (const title of titles) {
      expect(title).toMatch(/ loop on .+?(: APR and risk)?( \| Sui APR Compass)?$/);
      if (title.endsWith(' | Sui APR Compass')) expect(title.length).toBeLessThanOrEqual(TITLE_MOST);
      else expect(`${title} | Sui APR Compass`.length).toBeGreaterThan(TITLE_MOST);
    }
  });

  it('keeps ": APR and risk" only within 60 characters and caps titles at 70 unless the pair and apps alone are longer', () => {
    const over: string[] = [];
    for (const [i, title] of titles.entries()) {
      const loop = loops[i]!;
      const named = `${loopPairText(loop, rates)} loop on ${loopAppsText(loop)}`;
      expect(title.startsWith(named), title).toBe(true);
      if (title.includes(': APR and risk')) expect(title.replace(' | Sui APR Compass', '').length).toBeLessThanOrEqual(TITLE_MOST);
      if (named.length > TITLE_CAP) over.push(title);
      else expect(title.length, title).toBeLessThanOrEqual(TITLE_CAP);
    }
    // Only a few loops across two apps name four coins and two apps in more than 70 characters.
    expect(over.length).toBeLessThan(loops.length / 10);
  });

  it('labels a coin told apart from its twin only the first time a title names it', () => {
    const twins = titles.filter((title) => title.includes('(0x'));
    expect(twins.length).toBeGreaterThan(0);
    for (const title of twins) {
      const labels = title.match(/\S+ \(0x[0-9a-f]{4}…\)/g) ?? [];
      expect(new Set(labels).size, title).toBe(labels.length);
    }
  });

  it('writes a description of at most 155 characters that opens with how the loop works, not with the title', () => {
    const descriptions = loops.map((loop) => loopPageDescription(loop, rates));
    for (const [i, description] of descriptions.entries()) {
      const loop = loops[i]!;
      expect(description.length).toBeLessThanOrEqual(DESCRIPTION_MAX);
      expect(description).toMatch(/^(Deposit|Your) /);
      expect(description).not.toContain(' loop on ');
      for (const protocol of loop.protocols) expect(description).toContain(appOf(protocol).name);
      expect(description).toContain(`plain ${loop.holdings[0]!.symbol} deposit`);
      expect(description).not.toMatch(/\d%/);
    }
    expect(new Set(descriptions).size).toBe(loops.length);
  });

  it('puts the apps inside the headline, so headlines differ between apps', () => {
    for (const loop of loops) {
      const head = loopHead(loop, rates);
      expect(head.appsText).toBe(`on ${loopAppsText(loop)}`);
      for (const protocol of loop.protocols) expect(head.appsText).toContain(head.apps.find((app) => app.protocol === protocol)!.name);
    }
    expect(new Set(loops.map((loop) => `${loopHead(loop, rates).title} ${loopHead(loop, rates).appsText}`)).size).toBe(loops.length);
  });

  it('tells apart coins whose symbols differ only in case', () => {
    const twins = loops.filter((loop) => loop.holdings.some((held) => held.symbol === 'WBTC' || held.symbol === 'wBTC'));
    expect(twins.length).toBeGreaterThan(0);
    for (const loop of twins) expect(titleOf(loop, rates)).toMatch(/[Ww]BTC \(0x(41f9|aafb)…\)/);
    // Without the rates, the plain symbols.
    expect(titleOf(twins[0]!)).not.toContain('(0x');
  });
});

describe('related loops', () => {
  it('lists 5 to 8 other loops, never the page itself, each named by its coins and apps', () => {
    for (const loop of loops) {
      const related = relatedLoops(loop, loops, rates);
      const own = hrefOfLoop(loop, rates);
      expect(related.every((link) => link.href !== own)).toBe(true);
      expect(related.length).toBeLessThanOrEqual(RELATED_MOST);
      expect(new Set(related.map((link) => link.href)).size).toBe(related.length);
      expect(related.length, loop.id).toBeGreaterThanOrEqual(RELATED_LEAST);
      for (const link of related) expect(link.appsText).toMatch(/^on /);
    }
  });

  it('puts the same pair in other apps first and keeps the reverse of a loop across two apps', () => {
    const cross = loops.find((loop) => {
      const [, a, b, c, d] = loop.id.split(':');
      return loop.kind === 'cross-loop' && loops.some((other) => other.id === `cross-loop:${c}:${d}:${a}:${b}`);
    })!;
    const [, a, b, c, d] = cross.id.split(':');
    const reverse = loops.find((other) => other.id === `cross-loop:${c}:${d}:${a}:${b}`)!;
    const related = relatedLoops(cross, loops, rates);
    expect(related.map((link) => link.href)).toContain(hrefOfLoop(reverse, rates));
    expect(related[related.length - 1]!.why).toBe('The other way round');

    const navi = loops.find((loop) => loop.id === 'loop:navi.USDC:navi.USDT');
    if (navi) {
      const first = relatedLoops(navi, loops, rates)[0]!;
      expect(first.why).toBe('Same pair');
      expect(first.title).toBe('USDC / USDT');
    }
  });
});

describe('where the result comes from', () => {
  it('shows a coin’s own growth apart from interest, and the parts add up to the net as printed', () => {
    for (const loop of loops) {
      const parts = resultParts(loop);
      const texts = parts.parts.map((part) => part.text);
      expect(hundredthsOf(texts), loop.id).toBe(hundredthsOf([parts.net.text]));
    }
    const grows = loops.find((loop) => loop.growthEarned > 0.001)!;
    const labels = resultParts(grows).parts.map((part) => part.label);
    expect(labels).toContain('Price growth');
    const interest = resultParts(grows).parts.find((part) => part.label === 'Interest earned');
    expect(interest?.value ?? 0).toBeCloseTo(grows.interestEarned - grows.growthEarned, 10);
  });
});

describe('the size limit', () => {
  it('rounds an upper limit down, never up', () => {
    expect(upToUsd(25_981)).toBe('$25K');
    expect(upToUsd(999)).toBe('$999');
    expect(upToUsd(1_290_000)).toBe('$1.2M');
    expect(upToUsd(26_000)).toBe('$26K');
  });

  it('names a break-even size against a deposit for what it is, and keeps "Fits up to" when room or a swap sets it', () => {
    const atLevel = (loop: Strategy) => strategyAt(loop.id, rates, 1)!;
    const byDeposit = loops.map(atLevel).find((loop) => sizeLimitKind(loop) === 'deposit');
    const byRoom = loops.map(atLevel).find((loop) => sizeLimitKind(loop) === 'room');
    expect(byDeposit).toBeDefined();
    expect(byRoom).toBeDefined();
    expect(loopTiles(byDeposit!, rates)[3]!.label).toBe('Beats a deposit up to');
    expect(sizeNote(byDeposit!)).toMatch(/^Beats a plain deposit for up to about \$/);
    expect(loopTiles(byRoom!, rates)[3]!.label).toBe('Fits up to');
    expect(sizeNote(byRoom!)).toMatch(/^Works for up to about \$/);
    // Next to the limit: what the loop pays with half as much.
    for (const loop of [byDeposit!, byRoom!]) {
      const [apr, size] = [`${(loop.halfSizeApr! * 100).toFixed(2)}%`, upToUsd(loop.maxSizeUsd! / 2)];
      expect(loopTiles(loop, rates)[3]!.note).toBe(`${apr} at ${size}`);
      expect(sizeNote(loop)).toContain(`ith half of that, ${size}, it pays ${apr}`);
    }
  });

  it('says so when the way out sets it', () => {
    const loop = strategyAt(loops[0]!.id, rates, 1)!;
    const swap = { fromSymbol: 'USDSUI', toSymbol: 'USDC', limitUsd: 1_300_000 };
    const exit = (reason: 'route' | 'unpriced' | 'cost') => ({ ...loop, maxSizeUsd: 50_000, exit: { usd: 50_000, reason, swap: reason === 'cost' ? null : swap } });
    expect(sizeLimitKind(exit('route'))).toBe('exit');
    expect(sizeNote({ ...exit('route'), maxSizeUsd: 0, exit: { usd: 0, reason: 'route', swap } })).toBe('A swap that closes it finds no route right now.');
    expect(sizeNote(exit('route'))).toContain('The way out sets this limit: above it the USDSUI → USDC swap that closes it finds no route');
    expect(sizeNote(exit('unpriced'))).toContain('larger than any size we price ($1.3M)');
    expect(sizeNote(exit('cost'))).toContain('cost over 1% of your money more');
    expect(loopTiles(exit('route'), rates)[3]!.label).toBe('Fits up to');
    expect(datedText(loopAsOf(exit('route'), rates))).toMatch(/and it can be closed again with up to \$50K of your own money\.$/);
  });
});

describe('the leverage the calculator opens at', () => {
  const opened = (id: string, picked: number | null) => {
    const view = loopPageView(loopModels(id, rates, picked, null), { id, rates, history: undefined, past: [], range: 180, nowMs: null });
    if (view.status !== 'ready') throw new Error(id);
    return view.position;
  };

  it('is a health factor of 1.25, or the highest leverage where that is as calm', () => {
    let below = 0;
    for (const loop of loops) {
      const position = opened(loop.id, null);
      expect(position.leverage.value, loop.id).toBe(position.leverage.opening);
      expect(position.health.tone, loop.id).toBe('calm');
      if (healthOf(loop) >= 1.25) {
        expect(position.leverage.value).toBe(position.leverage.max);
        expect(position.leverage.note).toBeNull();
        continue;
      }
      below++;
      expect(healthOf(strategyAt(loop.id, rates, openingLevel(loop))!), loop.id).toBeCloseTo(1.25, 6);
      expect(position.leverage.note).toMatch(/^Set to a health factor of 1\.25, not to the most this loop takes, ×/);
      // Picked by hand, the highest leverage is still there, with nothing said under it.
      expect(opened(loop.id, 1).leverage).toMatchObject({ value: position.leverage.max, note: null });
    }
    expect(below).toBeGreaterThan(10);
  });

  it('is what a link to it opens too, and other links open what they ask for', () => {
    for (const loop of loops) {
      const { opening, max } = opened(loop.id, null).leverage;
      expect(levelAsked(loop.id, rates, loop, Number(opening.toFixed(2))), loop.id).toBeNull();
      if (opening === max) continue;
      expect(levelAsked(loop.id, rates, loop, max + 1)).toBe(1);
      const between = Number(((opening + max) / 2).toFixed(2));
      if (between - opening > 0.01) expect(strategyAt(loop.id, rates, levelAsked(loop.id, rates, loop, between)!)!.leverage, loop.id).toBeCloseTo(between, 2);
    }
  });
});

describe('the calculator at ×1', () => {
  const plain = (id: string, typed: string | null) => {
    const view = loopPageView(loopModels(id, rates, 0, typed), { id, rates, history: undefined, past: [], range: 180, nowMs: null });
    if (view.status !== 'ready') throw new Error(id);
    return view;
  };

  it('is the plain deposit: its rate, no loan, no liquidation, no bonus share', () => {
    const id = loops.find((loop) => loop.id.startsWith('loop:scallop.'))!.id;
    const { position, notes } = plain(id, null);
    const deposit = strategyAt(`deposit:${id.split(':')[1]}`, rates, 1, position.amount.usd)!;
    expect(deposit.netApr).toBeGreaterThan(0.001);
    expect(position.netAprValue).toBeCloseTo(deposit.netApr, 12);
    expect(position.plainText).toMatch(/^At ×1 there is no loan: this is a plain \S+ deposit on Scallop\.$/);
    expect(position.liquidations).toEqual([]);
    expect(position.openingCost).toBeNull();
    expect(position.health.text).toBe('∞');
    expect(position.leverage).toMatchObject({ value: 1, fill: 0 });
    expect(position.open).toHaveLength(1);
    const texts = notes.items.filter((item) => typeof item === 'string').join(' ');
    expect(texts).not.toMatch(/liquidated if|bonus rewards, which/);
    // The slide rule reads the same rate off at ×1, and the slider's low end gives this position.
    const top = strategyAt(id, rates, 1)!;
    expect(loopRule(id, rates, top.leverage).scale[0]!.text).toBe(`${(strategyAt(id, rates, 0, 1_000)!.netApr * 100).toFixed(2)}%`);
    expect(levelForSlider(id, rates, top, 1)).toBe(0);
  });

  it('writes an income under a cent in words', () => {
    const id = loops.find((loop) => loop.id.startsWith('loop:scallop.'))!.id;
    expect(plain(id, '0.01').position.earn).toMatchObject({ text: 'less than $0.01', usdText: null });
    expect(plain(id, '0').position.earn.usdText).toBe('$0.00');
  });
});

describe('a bonus that may end before the opening cost is earned back', () => {
  const DAY = 86_400_000;
  const atMs = Date.UTC(2026, 11, 22);
  const loop = {
    netApr: 0.1286,
    openCost: 0.0156,
    swaps: [],
    kind: 'loop',
    amountUsd: 1_000,
    holdings: [
      { side: 'deposit', protocol: 'scallop', symbol: 'USDC', coinType: 'usdc', multiple: 6, rewardApr: 0 },
      { side: 'debt', protocol: 'scallop', coinType: 'usdt', multiple: 5, rewardApr: 0.0684 },
    ],
  } as unknown as Strategy;
  const withEnd = (endsAtMs: number | null) =>
    ({
      updatedAtMs: atMs,
      legs: [{ protocol: 'scallop', coinType: 'usdt', rewards: [{ side: 'borrow', symbol: 'sSCA', todayApr: 0.0684, countedApr: 0.0684, endsAtMs }] }],
    }) as unknown as SiteRates;

  it('is said with both dates of the reckoning', () => {
    expect(paybackCaution(loop, withEnd(atMs + 7 * DAY))).toBe(
      "Opening and closing it costs 1.56% of your money: at today's rates it needs 45 days to beat a plain USDC deposit, and its bonus is funded only until 29 Dec 2026. If it is not renewed, the loop may never get there.",
    );
  });

  it('is not said when the bonus outlasts the cost, has no end, or is a small part of the income', () => {
    expect(paybackCaution(loop, withEnd(atMs + 46 * DAY))).toBeNull();
    expect(paybackCaution(loop, withEnd(null))).toBeNull();
    const mostlyInterest = { ...loop, holdings: [{ ...loop.holdings[1]!, multiple: 0.5 }] } as Strategy;
    expect(paybackCaution(mostlyInterest, withEnd(atMs + 7 * DAY))).toBeNull();
    expect(paybackCaution({ ...loop, openCost: 0 } as Strategy, withEnd(atMs + 7 * DAY))).toBeNull();
  });
});
