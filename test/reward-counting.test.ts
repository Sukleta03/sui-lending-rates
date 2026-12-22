import { describe, expect, it } from 'vitest';
import type { ChainHistory, EpochEnd } from '../src/chain/history.ts';
import type { ProtocolId, ReserveSnapshot, RewardHistorySource, RewardStream } from '../src/model.ts';
import { typeArguments } from '../src/chain/coin-type.ts';
import { assembleDiscovery } from '../src/protocols/scallop/discovery.ts';
import { aheadShare, backShare, countRewards, countRewardsUnread, countedAprOf, lineShares } from '../src/rewards/counted.ts';

const DAY = 24 * 60 * 60 * 1000;
const NOW = 1_800_000_000_000;

function stream(line: string, overrides: Partial<RewardStream> = {}): RewardStream {
  return { coinType: '0x2::sui::SUI', apr: 0.3, endsAtMs: null, startsAtMs: null, emissionRawPerYear: 100, budgetRaw: null, line, ...overrides };
}

function reserveWith(streams: RewardStream[]): ReserveSnapshot {
  return { supplyRewards: streams, borrowRewards: [] } as unknown as ReserveSnapshot;
}

/** 30 epochs, one a day, ending at the checkpoint numbered like the epoch. */
function history(): ChainHistory {
  return {
    async epochEnds(epochs) {
      return epochs.map((epoch, i): EpochEnd => ({ epoch, checkpoint: epoch, atMs: NOW - (epochs.length - i) * DAY }));
    },
    async objectsAt(keys) {
      return keys.map(({ checkpoint }) => ({ checkpoint }));
    },
  };
}

/** A source whose lines paid `byDay(daysAgo)` per year at each past epoch end. */
function source(protocol: string, byDay: (daysAgo: number, checkpoint: number) => Map<string, number>): RewardHistorySource {
  return {
    // Made-up ids: each test keeps its own lines apart.
    protocol: protocol as ProtocolId,
    objectIds: [`0x${protocol}`],
    emissionsAt(objects, atMs) {
      const { checkpoint } = objects.get(`0x${protocol}`) as { checkpoint: number };
      return byDay(Math.round((NOW - atMs) / DAY), checkpoint);
    },
  };
}

describe('backShare and aheadShare', () => {
  it('counts each past day up to today’s rate, over the days read', () => {
    expect(backShare([100, 100, 100], 100)).toBe(1);
    expect(backShare([0, 0, 100], 100)).toBeCloseTo(1 / 3, 12);
    // A day that paid more than today counts as a full day, not more.
    expect(backShare([300, 0], 100)).toBe(0.5);
    // A day that could not be read is left out, not counted as unpaid.
    expect(backShare([null, 100], 100)).toBe(1);
    expect(backShare(undefined, 100)).toBe(0);
  });

  it('counts the funded part of the next 30 days', () => {
    expect(aheadShare({ endsAtMs: null }, NOW)).toBe(0);
    expect(aheadShare({ endsAtMs: NOW + 3 * DAY }, NOW)).toBeCloseTo(0.1, 12);
    expect(aheadShare({ endsAtMs: NOW + 400 * DAY }, NOW)).toBe(1);
    expect(aheadShare({ endsAtMs: NOW - DAY }, NOW)).toBe(0);
  });
});

describe('lineShares', () => {
  it('gives the backed emission to the program funded longest, and what is left to a promotion on the same line', () => {
    // A standing program of 10 a year and a promotion of 10 ending in 3 days; the past paid 10 a day.
    const shares = lineShares([{ emissionRawPerYear: 10, endsAtMs: NOW + 3 * DAY }, { emissionRawPerYear: 10, endsAtMs: null }], 0.5, NOW);
    expect(shares[1]).toBe(1);
    expect(shares[0]).toBeCloseTo(0.1, 12);
    // Two programs both with ends: the later one is served first.
    expect(lineShares([{ emissionRawPerYear: 6, endsAtMs: NOW + DAY }, { emissionRawPerYear: 6, endsAtMs: NOW + 9 * DAY }], 0.75, NOW)).toEqual([0.5, 1]);
  });

  it('is max(back, ahead) for a line of one program', () => {
    expect(lineShares([{ emissionRawPerYear: 10, endsAtMs: null }], 0.4, NOW)).toEqual([0.4]);
    expect(lineShares([{ emissionRawPerYear: 10, endsAtMs: NOW + 15 * DAY }], 0.2, NOW)[0]).toBeCloseTo(0.5, 12);
  });
});

describe('countRewards', () => {
  it('counts a standing program in full and a new one-day promotion for about a thirtieth', async () => {
    const standing = stream('a|standing');
    const promo = stream('a|promo', { endsAtMs: NOW + DAY });
    const renewed = stream('a|renewed', { endsAtMs: NOW + 12 * DAY, startsAtMs: NOW - 2 * DAY });
    const sources = [
      source('a', () =>
        new Map([
          ['a|standing', 100],
          // The promotion started today: nothing at any past epoch end.
          // The renewed one: the previous program of the line paid the whole month.
          ['a|renewed', 100],
        ]),
      ),
    ];
    const problems = await countRewards([reserveWith([standing, promo, renewed])], sources, history(), 1000, NOW);
    expect(problems).toEqual([]);
    expect(standing.countedShare).toBe(1);
    expect(standing.countedApr).toBeCloseTo(0.3, 12);
    // One day left out of 30, and no past.
    expect(promo.countedShare).toBeCloseTo(1 / 30, 12);
    expect(promo.countedApr).toBeCloseTo(0.01, 12);
    expect(renewed.countedShare).toBe(1);
  });

  it('counts a program for the days of the month it paid, or the days it is funded for, whichever is more', async () => {
    const newThisWeek = stream('b|new', { endsAtMs: null });
    const longFunded = stream('b|long', { endsAtMs: NOW + 90 * DAY });
    const sources = [source('b', (daysAgo) => new Map(daysAgo <= 6 ? [['b|new', 100], ['b|long', 100]] : []))];
    await countRewards([reserveWith([newThisWeek, longFunded])], sources, history(), 2000, NOW);
    // Days 1 to 6 ago of the 30 paid.
    expect(newThisWeek.countedShare).toBeCloseTo(6 / 30, 12);
    expect(longFunded.countedShare).toBe(1);
  });

  it('keeps the last counted share when the history cannot be read', async () => {
    const line = stream('c|line');
    await countRewards([reserveWith([line])], [source('c', () => new Map([['c|line', 50]]))], history(), 3000, NOW);
    expect(line.countedShare).toBe(0.5);

    const again = stream('c|line');
    const broken: ChainHistory = {
      epochEnds: async () => {
        throw new Error('service down');
      },
      objectsAt: async () => [],
    };
    const problems = await countRewards([reserveWith([again])], [], broken, 3001, NOW);
    expect(problems).toEqual(['reward history unread, last counted shares kept: service down']);
    expect(again.countedShare).toBe(0.5);
  });

  it('without a last share, counts a program with an end for the days it is funded and a standing one in full', async () => {
    const promo = stream('e|promo', { endsAtMs: NOW + DAY });
    const standing = stream('e|standing');
    const broken: ChainHistory = {
      epochEnds: async () => {
        throw new Error('HTTP 429');
      },
      objectsAt: async () => [],
    };
    await countRewards([reserveWith([promo, standing])], [], broken, 5000, NOW);
    expect(promo.countedShare).toBeCloseTo(1 / 30, 12);
    expect(standing.countedShare).toBe(1);

    const unknown = stream('e|promo2', { endsAtMs: NOW + 3 * DAY });
    countRewardsUnread([reserveWith([unknown])], NOW);
    expect(unknown.countedShare).toBeCloseTo(0.1, 12);
  });

  it('keeps one protocol counted when another fails, and gives a line with no readable day its fallback', async () => {
    const good = stream('f|line');
    const failing = stream('g|promo', { endsAtMs: NOW + 3 * DAY });
    const dark = stream('h|promo', { endsAtMs: NOW + 6 * DAY });
    const sources = [
      source('f', () => new Map([['f|line', 50]])),
      { protocol: 'g' as ProtocolId, objectIds: ['0xg'], emissionsAt: () => new Map() } as RewardHistorySource,
      source('h', () => {
        throw new Error('older layout');
      }),
    ];
    const flaky: ChainHistory = {
      epochEnds: history().epochEnds,
      async objectsAt(keys) {
        if (keys.some((key) => key.objectId === '0xg')) throw new Error('HTTP 429');
        return keys.map(({ checkpoint }) => ({ checkpoint }));
      },
    };
    const problems = await countRewards([reserveWith([good, failing, dark])], sources, flaky, 6000, NOW);
    expect(good.countedShare).toBe(0.5);
    expect(failing.countedShare).toBeCloseTo(0.1, 12);
    expect(dark.countedShare).toBeCloseTo(0.2, 12);
    expect(problems).toContain('g reward history unread, last counted shares kept: HTTP 429');
  });

  it('leaves out days whose states cannot be read and says so', async () => {
    const line = stream('d|line');
    const sources = [
      source('d', (daysAgo) => {
        if (daysAgo > 10) throw new Error('older layout');
        return new Map([['d|line', 100]]);
      }),
    ];
    const problems = await countRewards([reserveWith([line])], sources, history(), 4000, NOW);
    expect(problems).toEqual(['d reward history: 20 of 30 days unreadable, left out']);
    expect(line.countedShare).toBe(1);
  });

  it('sums counted APRs, using today’s where no history was applied', () => {
    expect(countedAprOf([stream('x', { countedApr: 0.01 }), stream('y'), stream('z', { apr: null, countedApr: null })])).toBeCloseTo(0.31, 12);
  });
});

describe('Scallop discovery', () => {
  it('reads type arguments at the top level only', () => {
    expect(typeArguments('0x1::m::T<0x2::a::A, 0x3::b::B<0x4::c::C>>')).toEqual(['0x2::a::A', '0x3::b::B<0x4::c::C>']);
    expect(typeArguments('0x1::m::T')).toEqual([]);
  });

  it('pairs spools with their rewards pools and sCoins with their coins', () => {
    const { discovery, problems } = assembleDiscovery(
      [{ address: '0xspool1' }, { address: '0xspool2' }],
      [{ address: '0xpool1', type: '0xp::rewards_pool::RewardsPool<0x2::sui::SUI>', json: { spool_id: '0xspool1' } }],
      [{ type: '0xs::s_coin_converter::SCoinTreasury<0xa::scallop_sui::SCALLOP_SUI, 0x2::sui::SUI>' }],
    );
    expect(discovery.spools).toEqual([
      { spoolId: '0xspool1', rewardsPoolId: '0xpool1', rewardsPoolType: '0xp::rewards_pool::RewardsPool<0x2::sui::SUI>' },
    ]);
    expect(problems).toEqual(['scallop spool 0xspool2: no rewards pool found for it']);
    expect([...discovery.sCoinUnderlying.values()]).toHaveLength(1);
  });
});
