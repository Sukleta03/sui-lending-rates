import { describe, expect, it } from 'vitest';
import { trailingAverages } from '../site/src/core/data/history.ts';
import type { SiteCoin, SiteOffer, SiteRates } from '../src/site/types.ts';
import { finderEarnings, finderOffersView, finderStartingAmount, finderView, offerSplit, pickOffer } from '../site/src/core/views/earn/finder.ts';

const offer = (overrides: Partial<SiteOffer>): SiteOffer => ({
  protocol: 'navi',
  interestApr: 0.01,
  rewardApr: 0,
  totalApr: 0.01,
  roomUsd: null,
  suppliedUsd: 1_000_000,
  ...overrides,
});

const coin = (symbol: string, priceUsd: number, offers: SiteOffer[]): SiteCoin => ({
  coinType: `0x1::${symbol.toLowerCase()}::${symbol}`,
  symbol,
  kind: 'token',
  priceUsd,
  suppliedUsd: 10_000_000,
  offers,
});

// xBTC: Current pays most but has $19K of room; NAVI has $9.2M.
const xbtc = coin('xBTC', 95_000, [
  offer({ protocol: 'current', interestApr: 0.0196, totalApr: 0.0196, roomUsd: 19_000 }),
  offer({ protocol: 'navi', interestApr: 0.0019, totalApr: 0.0019, roomUsd: 9_200_000 }),
  offer({ protocol: 'suilend', interestApr: 0.001, totalApr: 0.001, roomUsd: null }),
]);
const usdc = coin('USDC', 1, [
  offer({ protocol: 'navi', interestApr: 0.11, totalApr: 0.11, roomUsd: 33_000_000 }),
  offer({ protocol: 'suilend', interestApr: 0.03, totalApr: 0.03, roomUsd: null }),
]);
const rates = { updatedAtMs: Date.UTC(2026, 11, 10, 17, 1), coins: [usdc, xbtc], legs: [], pairs: [] } as unknown as SiteRates;

describe('the deposit finder', () => {
  it('picks the first offer with room for the amount held, and says which higher rate it passed over', () => {
    const view = finderView(rates, 'xBTC', '1')!;
    expect(view.heldUsd).toBe(95_000);
    expect(view.bestProtocol).toBe('navi');
    expect(view.aprText).toBe('0.19');
    expect(view.fits).toBe(true);
    expect(view.roomText).toBe('Room left there: $9.2M.');
    expect(view.skippedText).toBe('Current pays 1.96%, but only $19K of room is left there.');
    expect(view.earnings.earnedUsd).toBeCloseTo(95_000 * 0.0019);
  });

  it('keeps the top rate when it has room, with nothing passed over', () => {
    const view = finderView(rates, 'xBTC', '0.1')!;
    expect(view.bestProtocol).toBe('current');
    expect(view.skippedText).toBeNull();
    expect(view.roomText).toBe('Room left there: $19K.');
  });

  it('keeps the top offer and says plainly how little room is left when no offer has room', () => {
    const full = coin('xBTC', 95_000, [
      offer({ protocol: 'current', interestApr: 0.0196, totalApr: 0.0196, roomUsd: 19_000 }),
      offer({ protocol: 'navi', interestApr: 0.0019, totalApr: 0.0019, roomUsd: 50_000 }),
    ]);
    const view = finderView({ ...rates, coins: [full] }, 'xBTC', '2')!;
    expect(view.bestProtocol).toBe('current');
    expect(view.fits).toBe(false);
    expect(view.skippedText).toBeNull();
    expect(view.roomText).toBe('Only $19K of room left there, less than your $190K.');
  });

  it('counts an uncapped pool as room for any amount, and nothing held as fitting anywhere', () => {
    expect(pickOffer(xbtc.offers, 50_000_000)?.protocol).toBe('suilend');
    expect(pickOffer(xbtc.offers, 0)?.protocol).toBe('current');
    expect(pickOffer(xbtc.offers.slice(0, 2), 50_000_000)).toBeNull();
  });

  it('starts the amount at about $1,000 of the picked coin', () => {
    expect(finderStartingAmount(usdc)).toBe('1000');
    expect(finderStartingAmount(xbtc)).toBe('0.01');
    expect(finderStartingAmount(undefined)).toBe('1000');
    expect(finderView(rates, 'xBTC', finderStartingAmount(xbtc))!.earnings.earnedUsd).toBeLessThan(25);
  });

  it('prints a small yearly earning in significant digits, not as 0.00', () => {
    expect(finderEarnings(0.021, 0.0196, 47_800).earnedText).toBe('0.0004116');
    expect(finderEarnings(1000, 0.1506, 1).earnedText).toBe('150.60');
  });
});

describe('the split of a deposit rate', () => {
  it('prints parts that add up to the printed total', () => {
    // USDC on Current · Market01: 11.69% + 3.36% would not make 15.06%.
    const split = offerSplit(
      offer({ protocol: 'current', interestApr: 0.11694638248642514, rewardApr: 0.033627105054218405, totalApr: 0.15057348754064354 }),
    );
    expect([split.interestAprText, split.rewardAprText]).toEqual(['11.70', '3.36']);
    expect(split.text).toBe('Interest 11.70% + bonus rewards 3.36%');
    expect(split.interestApr).toBe(0.11694638248642514);
  });

  it('adds up with price growth, and counts a reward too small to show in the interest', () => {
    const usdy = offerSplit(offer({ interestApr: 0.015144472730324807, rewardApr: 0, tokenApr: 0.040918312692903344, totalApr: 0.05606278542322815 }));
    expect(Number(usdy.interestAprText) + Number(usdy.tokenAprText)).toBeCloseTo(5.61, 6);
    expect(usdy.text).toBe(`Interest ${usdy.interestAprText}% + price growth ${usdy.tokenAprText}%`);
    const tiny = offerSplit(offer({ interestApr: 0.012345, rewardApr: 0.00004, totalApr: 0.012385 }));
    expect(tiny.hasRewards).toBe(false);
    expect(tiny.interestAprText).toBe('1.24');
    expect(tiny.text).toBe('All of it is regular interest, no bonus rewards.');
  });

  it('marks an offer whose bonus is paid off the chain, so its history line is interest only', () => {
    const view = finderOffersView({
      ...rates,
      coins: [
        coin('USDC', 1, [
          offer({ protocol: 'fluid', interestApr: 0.0087, rewardApr: 0.0646, totalApr: 0.0733 }),
          offer({ protocol: 'navi', interestApr: 0.03, totalApr: 0.03 }),
        ]),
      ],
    }, null);
    expect(view!.offers.map((bar) => bar.rewardsOffRecord)).toEqual([true, false]);
  });
});

describe('the rate history lines on /earn', () => {
  const DAY = 86_400_000;
  // Epochs end a few minutes later each day: the week's window must still hold seven of them.
  const at = (day: number) => Date.UTC(2026, 8, 1) + day * DAY + day * 4 * 60_000;

  it("averages each day's rate over the week ending that day", () => {
    const points = Array.from({ length: 10 }, (_, day): [number, number] => [at(day), day % 2 === 0 ? 0.1 : 0.2]);
    const lines = trailingAverages(points, 7);
    expect(lines.map(([atMs]) => atMs)).toEqual(points.map(([atMs]) => atMs));
    // The first days average the fewer days there are.
    expect(lines[0]![1]).toBeCloseTo(0.1, 12);
    expect(lines[1]![1]).toBeCloseTo(0.15, 12);
    // Day 6 on: seven days each, days 0-6 hold four 0.1 and three 0.2, days 1-7 the reverse.
    expect(lines[6]![1]).toBeCloseTo((4 * 0.1 + 3 * 0.2) / 7, 12);
    expect(lines[7]![1]).toBeCloseTo((3 * 0.1 + 4 * 0.2) / 7, 12);
    expect(lines[9]![1]).toBeCloseTo((3 * 0.1 + 4 * 0.2) / 7, 12);
  });

  it('counts a missing day as missing, not as zero', () => {
    const points: Array<[number, number]> = [
      [at(0), 0.1],
      [at(1), 0.1],
      [at(5), 0.4],
      [at(9), 0.4],
    ];
    expect(trailingAverages(points, 7).map(([, apr]) => Math.round(apr * 1000) / 1000)).toEqual([0.1, 0.1, 0.2, 0.4]);
    expect(trailingAverages([], 7)).toEqual([]);
  });
});
