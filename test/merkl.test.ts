import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { ReserveSnapshot } from '../src/model.ts';
import { fallbackShare } from '../src/rewards/counted.ts';
import { attachMerklRewards, MERKL_REFRESH_MS, MerklSource, merklRewards } from '../src/rewards/merkl.ts';

const campaigns = JSON.parse(readFileSync(new URL('./fixtures/merkl-sui-campaigns.json', import.meta.url), 'utf8'));
const USDC = '0xdba34672e30cb065b1f93e3ab55318768fd6fef66c15942c9f7cb846e2f900e7::usdc::USDC';
const SUI = '0x0000000000000000000000000000000000000000000000000000000000000002::sui::SUI';
/** 2026-12-10 12:00 UTC, inside the campaign of 19 Nov to 21 Dec. */
const NOW = Date.UTC(2026, 11, 10, 12);

const reserve = (protocol: string, marketLabel: string, coinType: string) =>
  ({ protocol, marketLabel, coinType, supplyRewards: [], borrowRewards: [], supplyRewardApr: 0, borrowRewardApr: 0 }) as unknown as ReserveSnapshot;

describe('merkl rewards', () => {
  it("reads Fluid's USDC lending campaign and skips kinds the site does not know", () => {
    const problems: string[] = [];
    const rewards = merklRewards(campaigns, problems, NOW);
    expect(problems).toEqual([]);
    expect(rewards).toHaveLength(1);
    expect(rewards[0]).toMatchObject({ protocol: 'fluid', marketLabel: 'Liquidity', coinType: USDC, side: 'supply' });
    expect(rewards[0]!.stream).toMatchObject({
      coinType: SUI,
      apr: expect.closeTo(0.0916, 4),
      startsAtMs: Date.UTC(2026, 10, 19, 14),
      endsAtMs: Date.UTC(2026, 11, 21, 14),
      paidSinceMs: Date.UTC(2026, 10, 19, 14),
      // 7,367.1 SUI a day, out of a budget of 370,000 SUI.
      emissionRawPerYear: 7_367_102_554_552 * 365,
      budgetRaw: 370_000e9,
    });
  });

  it('leaves out a campaign whose target is not the coin it names', () => {
    const problems: string[] = [];
    const odd = structuredClone(campaigns[0]);
    odd.params.targetToken = odd.params.targetToken.replace('::usdc::USDC>', '::usdt::USDT>');
    expect(merklRewards([odd], problems, NOW)).toEqual([]);
    expect(problems).toEqual([expect.stringContaining('target not understood')]);
  });

  it('leaves the emission of a campaign with no usable daily amount unknown, not 0, and says so', () => {
    const problems: string[] = [];
    const odd = structuredClone(campaigns[0]);
    odd.campaignId = 'odd';
    odd.dailyRewardsBreakdown = [{ token: odd.rewardToken, amount: 'many' }];
    const [reward] = merklRewards([odd], problems, NOW);
    expect(reward!.stream.emissionRawPerYear).toBeNull();
    expect(reward!.stream.apr).toBeCloseTo(0.0916, 4);
    expect(problems).toEqual(['merkl campaign odd: daily reward amount not understood, its emission is left unknown']);
  });

  it('leaves out only the campaign with an odd coin address', () => {
    const problems: string[] = [];
    const odd = structuredClone(campaigns[0]);
    odd.campaignId = 'odd';
    odd.rewardToken.address = 'not a coin';
    expect(merklRewards([odd, ...campaigns], problems, NOW)).toHaveLength(1);
    expect(problems).toEqual(['merkl campaign odd: coin types not understood, left out']);
  });

  it('keeps saying what a kept read left out, and when a read may be cut short', async () => {
    const odd = structuredClone(campaigns[0]);
    odd.campaignId = 'odd';
    odd.rewardToken.address = 'not a coin';
    const full = [odd, ...Array.from({ length: 99 }, () => ({ type: 'UNKNOWN' }))];
    let fail = false;
    const source = new MerklSource('https://merkl.test/v4', async () => (fail ? new Response('', { status: 503 }) : Response.json([null, ...full])));
    const first = await source.read(NOW);
    expect(first.problems).toEqual([
      'merkl: 101 campaigns, the most one read takes: some may be left out',
      'merkl: a campaign that is not an object, left out',
      'merkl campaign odd: coin types not understood, left out',
    ]);
    expect((await source.read(NOW + 1_000)).problems).toEqual(first.problems);
    fail = true;
    expect((await source.read(NOW + MERKL_REFRESH_MS)).problems).toEqual(['merkl rewards not read: HTTP 503', ...first.problems]);
  });

  it('adds a live campaign to the reserve it pays and nothing else', () => {
    const fluid = reserve('fluid', 'Liquidity', USDC);
    const other = reserve('navi', 'MAIN', USDC);
    const rewards = merklRewards(campaigns, [], NOW);
    attachMerklRewards([other, fluid], rewards, NOW);
    expect(fluid.supplyRewards).toHaveLength(1);
    expect(fluid.supplyRewardApr).toBeCloseTo(0.0916, 4);
    expect(other.supplyRewards).toEqual([]);
    // After the campaign ends, nothing is added.
    const later = reserve('fluid', 'Liquidity', USDC);
    attachMerklRewards([later], rewards, Date.UTC(2026, 11, 21, 14));
    expect(later.supplyRewards).toEqual([]);
  });

  it('counts the days the campaign has paid, not only those it is funded for', () => {
    const [reward] = merklRewards(campaigns, [], NOW);
    // 21 days paid of the last 30, 11 funded of the next 30.
    expect(fallbackShare(reward!.stream, NOW)).toBeCloseTo((NOW - Date.UTC(2026, 10, 19, 14)) / (30 * 86_400_000), 6);
  });

  it('counts a renewed campaign from the start of the one it goes on from, on the same terms only', () => {
    const first = campaigns.find((campaign: { type: string }) => campaign.type === 'FLUID_SUI_LENDING');
    const end = first.endTimestamp;
    const renewed = { ...structuredClone(first), campaignId: 'renewed', startTimestamp: end, endTimestamp: end + 28 * 3600 };
    const later = (end + 3600) * 1000;
    const since = (list: unknown[]) => merklRewards(list, [], later).map((reward) => reward.stream.paidSinceMs);
    // The ended one gives no reward of its own.
    expect(since([renewed, first])).toEqual([first.startTimestamp * 1000]);
    // Other terms, a break of more than an hour, or a split budget: a campaign of its own.
    const other = structuredClone(first);
    other.params.distributionMethodParameters.distributionSettings = { apr: '0.05' };
    expect(since([renewed, other])).toEqual([end * 1000]);
    expect(since([renewed, { ...first, endTimestamp: end - 7200 }])).toEqual([end * 1000]);
    const split = (campaign: typeof first) => {
      const copy = structuredClone(campaign);
      copy.params.distributionMethodParameters.distributionMethod = 'DUTCH_AUCTION';
      return copy;
    };
    expect(since([split(renewed), split(first)])).toEqual([end * 1000]);
  });

  it('reads the API once per refresh and keeps the last read when it fails', async () => {
    let calls = 0;
    let fail = false;
    const source = new MerklSource('https://merkl.test/v4', async (url) => {
      calls += 1;
      expect(url).toBe('https://merkl.test/v4/campaigns?chainId=5&type=FLUID_SUI_LENDING&items=100');
      return fail ? new Response('', { status: 503 }) : Response.json(campaigns);
    });
    expect((await source.read(NOW)).rewards).toHaveLength(1);
    expect((await source.read(NOW + 1_000)).rewards).toHaveLength(1);
    expect(calls).toBe(1);
    fail = true;
    const kept = await source.read(NOW + MERKL_REFRESH_MS);
    expect(kept.rewards).toHaveLength(1);
    expect(kept.problems).toEqual(['merkl rewards not read, last read kept: HTTP 503']);
    expect((await source.read(NOW + 7 * 60 * 60_000)).rewards).toEqual([]);
  });
});
