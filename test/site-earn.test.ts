import { describe, expect, it } from 'vitest';
import { strategiesFor } from '../src/site/loops.ts';
import type { SiteLeg, SiteOffer } from '../src/site/types.ts';
import { coinNotes, operatorNotes, splitText } from '../site/src/core/data/words.ts';

const offer = (overrides: Partial<SiteOffer>): SiteOffer => ({
  protocol: 'navi',
  interestApr: 0.015,
  rewardApr: 0,
  totalApr: 0.015,
  roomUsd: null,
  suppliedUsd: 1_000_000,
  ...overrides,
});

describe('deposit offers on /earn', () => {
  it("shows a dollar token's price growth as its own part of the rate", () => {
    expect(splitText(offer({ tokenApr: 0.0409, totalApr: 0.0559 }))).toBe('Interest 1.50% + price growth 4.09%');
    expect(splitText(offer({ rewardApr: 0.01, tokenApr: 0.0409, totalApr: 0.0659 }))).toBe('Interest 1.50% + bonus rewards 1.00% + price growth 4.09%');
    expect(splitText(offer({}))).toBe('All of it is regular interest, no bonus rewards.');
  });

  it("says who sets an Ember share's price and whom Ondo does not sell USDY to", () => {
    expect(coinNotes({ symbol: 'eEARN', priceByOperator: true })).toEqual([
      "eEARN's price growth is the growth of its share price, which the vault's operator posts.",
      'Ember does not offer its vaults to US persons and restricts them in the UK, China and North Korea.',
    ]);
    expect(coinNotes({ symbol: 'PPLUS' })[0]).toMatch(/leveraged credit .+ can lose part or all of its value/);
    expect(coinNotes({ symbol: 'USDY' })).toEqual(['Ondo does not sell USDY to US persons or to residents of some other countries.']);
    expect(coinNotes({ symbol: 'USDC' })).toEqual([]);
  });
});

describe('notes of a loop', () => {
  it("says that a loop counts an Ember share's growth, which its operator posts", () => {
    const base = {
      protocol: 'suilend-ember',
      priceUsd: 1,
      supplyApr: 0.03,
      supplyRewardApr: 0,
      collateralEarns: true,
      borrowApr: 0.05,
      borrowRewardApr: 0,
      openLtv: 0.8,
      liquidationThreshold: 0.85,
      borrowFee: 0,
      depositRoomUsd: null,
      borrowRoomUsd: 1_000_000,
    } as const;
    const legs: SiteLeg[] = [
      { ...base, coinType: '0xe::eearn::EEARN', symbol: 'eEARN', kind: 'yield-dollar', supplyApr: 0, tokenApr: 0.0964, priceByOperator: true },
      { ...base, coinType: '0xa::usdc::USDC', symbol: 'USDC', kind: 'stablecoin', tokenApr: 0 },
    ];
    const loop = strategiesFor('0xe::eearn::EEARN', { legs, pairs: [] }, 1).find((strategy) => strategy.kind === 'loop')!;
    expect(operatorNotes(loop, legs)).toEqual([
      "The numbers count eEARN's price growth of 9.64% a year: the growth of its share price, which the vault's operator posts.",
    ]);
  });
});
