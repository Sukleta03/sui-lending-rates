import { describe, expect, it } from 'vitest';
import { chainTvlOf, profileOf } from '../src/profiles/defillama.ts';
import type { SiteControl, SiteProfile, SiteSigners } from '../src/profiles/types.ts';
import { changeOver, tvlAt } from '../src/site/series.ts';
import { levelOf, trustScoreOf, type TrustScore } from '../src/site/trust.ts';
import type { SiteLeg } from '../src/site/types.ts';

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 10);

function profile(overrides: Partial<SiteProfile> = {}): SiteProfile {
  return {
    id: 'navi',
    name: 'Test',
    sourceUrl: '',
    websiteUrl: null,
    twitter: null,
    token: null,
    liveSinceMs: NOW - 4 * 365 * DAY,
    tvlUsd: 100_000_000,
    borrowedUsd: 50_000_000,
    tvl: [
      [NOW - 100 * DAY, 100_000_000],
      [NOW, 100_000_000],
    ],
    fees30dUsd: 2_000_000,
    revenue30dUsd: 1_000_000,
    audits: ['A', 'B', 'C', 'D'].map((firm) => ({ firm, date: null, scope: null, url: null })),
    bugBounty: { platform: 'P', maxUsd: 100_000, url: null },
    incidents: [],
    oracles: ['X', 'Y', 'Z'],
    raises: [],
    notes: [],
    category: 'lending',
    control: null,
    changes: [],
    ...overrides,
  };
}

function pool(supplied: number, borrowed: number): SiteLeg {
  return { protocol: 'navi', symbol: 'C', pool: { suppliedUsd: supplied, borrowedUsd: borrowed, curve: [], reserveFactor: 0 } } as unknown as SiteLeg;
}

const flatChain: Array<[number, number]> = [
  [NOW - 100 * DAY, 1e9],
  [NOW, 1e9],
];

function signers(kind: SiteSigners['kind'], threshold: number | null, keys: number | null, role?: string): SiteSigners {
  return { address: '0x1', kind, threshold, keys, digest: '', atMs: 0, ...(role === undefined ? {} : { role }) };
}

function controlOf(settings: SiteSigners[], upgrades: SiteSigners | null): SiteControl {
  return { settings, upgrades, codeVersion: 1, readAtMs: NOW };
}

const factorOf = (score: TrustScore, key: string) => score.factors.find((f) => f.key === key)!;

describe('trustScoreOf', () => {
  it('gives every point to an old, large, steady, liquid, reviewed, multisig-and-timelock app with several price sources', () => {
    const big = profile({
      tvlUsd: 1e9,
      tvl: [[NOW - 100 * DAY, 1e9], [NOW, 1e9]],
      control: controlOf([signers('multisig', 3, 5)], signers('multisig', 4, 7)),
      timelock: { settings: true, upgrades: true, url: '' },
      sourceCode: { public: true, url: '' },
    });
    const score = trustScoreOf(big, flatChain, { legs: [pool(100, 50)] }, NOW);
    expect(score.total).toBe(100);
    expect(score.losses).toEqual([]);
    expect(score.factors.map((f) => f.max).reduce((a, b) => a + b)).toBe(100);
    expect(score.factors.map((f) => f.key)).toEqual(['control', 'record', 'reviews', 'liquidity', 'size', 'oracles', 'income']);
  });

  it('scores admin keys by the weakest signer of settings and of the code, with a timelock adding 2', () => {
    const keys = (overrides: Partial<SiteProfile>) => factorOf(trustScoreOf(profile(overrides), flatChain, { legs: [] }, NOW), 'control');
    const single = keys({ control: controlOf([signers('multisig', 3, 5), signers('single', null, null)], signers('single', null, null)) });
    expect(single.points).toBe(0);
    expect(single.losses.map((loss) => [loss.points, loss.text])).toEqual([
      [10, 'Only one key controls its settings, and changes apply at once'],
      [10, 'Only one key can replace its code, and changes apply at once'],
    ]);
    // A key that can only pause or keep balances in step does not set the settings' signer.
    const keeper = keys({ control: controlOf([signers('multisig', 3, 5), signers('single', null, null, 'Pool keeper, Emergency pauser')], signers('multisig', 2, 3)) });
    expect(keeper.points).toBe(8 + 5);
    expect(keeper.losses.map((loss) => loss.text)).toEqual(['Only two signatures can replace its code, and changes apply at once', 'No timelock: settings changes apply at once']);
    // Upgrade rights inside a timelocked governance object: signed as the settings are.
    const governed = keys({ control: controlOf([signers('multisig', 3, 5)], null), timelock: { settings: true, upgrades: true, url: '' } });
    expect(governed.points).toBe(20);
    // A holder not read might sign alone: half at most, the rest lost as not known.
    const unread = keys({ control: controlOf([signers('multisig', 3, 5), signers('unknown', null, null)], signers('multisig', 3, 5)) });
    expect(unread.points).toBe(5 + 8);
    expect(unread.losses.map((loss) => [loss.points, loss.text, loss.unknown])).toEqual([
      [3, 'Who else can change its settings: 1 key holder not read', true],
      [2, 'No timelock: settings changes apply at once', false],
      [2, 'No timelock: code upgrades apply at once', false],
    ]);
    // A known single key scores lower anyway: no unknown loss.
    expect(keys({ control: controlOf([signers('single', null, null), signers('unknown', null, null)], signers('multisig', 3, 5)) }).losses.some((loss) => loss.unknown)).toBe(false);
    // A pauser not read is left out with the rest of its role.
    expect(keys({ control: controlOf([signers('multisig', 3, 5), signers('unknown', null, null, 'Emergency pauser')], signers('multisig', 3, 5)) }).points).toBe(16);
    // Two multisigs: the page shows both, and the rating says which one it counts.
    const two = keys({ control: controlOf([signers('multisig', 4, 6), signers('multisig', 3, 6)], signers('multisig', 3, 6)) });
    expect(two.why.slice(0, 2)).toEqual(['Settings: 3 of 6 keys, at once', 'Its admin keys need different numbers of signatures; the rating counts the one that needs the fewest']);
    expect(keys({ control: controlOf([signers('multisig', 3, 6), signers('multisig', 3, 6)], signers('multisig', 3, 6)) }).why).toHaveLength(2);
    // Not known: half, marked as such.
    const unknown = keys({ control: null });
    expect(unknown.points).toBe(10);
    expect(unknown.losses.every((loss) => loss.unknown && loss.points === 5)).toBe(true);
  });

  it('counts a team that ran an earlier product at half its years, and incidents by their size', () => {
    const young = profile({ liveSinceMs: NOW - 0.5 * 365 * DAY, teamSinceMs: NOW - 4 * 365 * DAY });
    const record = (overrides: Partial<SiteProfile> = {}) => factorOf(trustScoreOf({ ...young, ...overrides }, flatChain, { legs: [] }, NOW), 'record');
    // Half of the team's four years is two, more than its own half year: 2 of 3 years.
    expect(record().points).toBeCloseTo((10 * 2) / 3 + 10, 9);
    expect(record({ teamSinceMs: null }).points).toBeCloseTo((10 * 0.5) / 3 + 10, 9);
    const at = NOW - 200 * DAY;
    const incident = { atMs: at, product: 'P', returnedUsd: null, what: '', description: '' };
    // 4 for the incident and 2 for 2% of the TVL.
    const own = record({ incidents: [{ ...incident, inLending: true, lossUsd: 2_000_000 }] });
    expect(own.points).toBeCloseTo((10 * 2) / 3 + 10 - 6, 9);
    expect(own.losses.some((loss) => loss.text.startsWith('Incident in') && Math.abs(loss.points - 6) < 1e-9)).toBe(true);
    // Covered in full: 4 for the incident only.
    expect(record({ incidents: [{ ...incident, inLending: true, lossUsd: 2_000_000, returnedUsd: 2_000_000 }] }).points).toBeCloseTo((10 * 2) / 3 + 10 - 4, 9);
    // Another product or chain of the team: a flat 2, whatever its size.
    expect(record({ incidents: [{ ...incident, inLending: false, lossUsd: 90_000_000 }] }).points).toBeCloseTo((10 * 2) / 3 + 10 - 2, 9);
    // Older than three years: no longer counted.
    expect(record({ incidents: [{ ...incident, atMs: NOW - 4 * 365 * DAY, inLending: true, lossUsd: 2_000_000 }] }).points).toBeCloseTo((10 * 2) / 3 + 10, 9);
    // Incidents cost at most their 10, and their losses add up to it.
    const many = record({ incidents: [1, 2, 3].map((n) => ({ ...incident, atMs: at - n * DAY, inLending: true, lossUsd: 5_000_000 })) });
    expect(many.points).toBeCloseTo((10 * 2) / 3, 9);
    expect(many.losses.filter((loss) => loss.text.startsWith('Incident')).reduce((sum, loss) => sum + loss.points, 0)).toBeCloseTo(10, 9);
  });

  it('scores reviews by distinct firms, the bounty and public source code', () => {
    const reviews = (overrides: Partial<SiteProfile>) => factorOf(trustScoreOf(profile(overrides), flatChain, { legs: [] }, NOW), 'reviews');
    const audit = (firm: string) => ({ firm, date: null, scope: null, url: null });
    // One firm twice: 3; a $50K bounty: 2; source not known: 1.5.
    const thin = reviews({ audits: [audit('A'), audit('A')], bugBounty: { platform: 'P', maxUsd: 50_000, url: null } });
    expect(thin.points).toBeCloseTo(3 + 2 + 1.5, 9);
    expect(thin.losses.map((loss) => [loss.text, loss.unknown])).toEqual([
      ['Audited by only one firm', false],
      ['Bug bounty only up to $50K', false],
      ['Whether its source code is public', true],
    ]);
    // Reports that name no firm count as one firm together; a bounty with no stated top reward: 2.
    const unnamed = reviews({ audits: [audit('A'), audit('Not named'), audit('Not named')], bugBounty: { platform: 'P', maxUsd: null, url: null }, sourceCode: { public: false, url: '' } });
    expect(unnamed.points).toBe(6 + 2 + 0);
    expect(unnamed.why[0]).toBe('1 audit firm (A), plus 2 reports that name no firm');
    expect(reviews({ audits: [audit('Not named')] }).why[0]).toBe('Audits: 1 report that names no firm');
    expect(reviews({ audits: [], bugBounty: null, sourceCode: { public: true, url: '' } }).points).toBe(3);
  });

  it('counts liquidity pool by pool, so one tight large pool costs points', () => {
    const liquidity = (legs: SiteLeg[], id = 'navi') => factorOf(trustScoreOf(profile({ id }), flatChain, { legs }, NOW), 'liquidity');
    expect(liquidity([pool(100, 50), pool(100, 70)]).points).toBe(15);
    // A pool with 5% free counts for a fifth of a full one.
    const tight = liquidity([pool(100, 50), pool(100, 95)]);
    expect(tight.points).toBeCloseTo((15 * (1 + 0.2)) / 2, 9);
    expect(tight.why.some((line) => line.includes('5% of'))).toBe(true);
    expect(tight.losses[0]!.text).toContain('Little free to withdraw');
    // Another app's pools do not count: not known, half.
    const none = liquidity([pool(100, 95)], 'suilend');
    expect(none.points).toBe(7.5);
    expect(none.losses[0]!.unknown).toBe(true);
  });

  it('gives an app with under 90 days of TVL half the stability points, whatever all of Sui did', () => {
    const young = profile({ tvlUsd: 1e9, tvl: [[NOW - 30 * DAY, 1e9], [NOW, 1e9]] });
    const sizeOf = (chain: Array<[number, number]>) => factorOf(trustScoreOf(young, chain, { legs: [] }, NOW), 'size');
    const doubled: Array<[number, number]> = [[NOW - 100 * DAY, 1e9], [NOW, 2e9]];
    const halved: Array<[number, number]> = [[NOW - 100 * DAY, 1e9], [NOW, 5e8]];
    expect(sizeOf(doubled).points).toBe(9 + 3);
    expect(sizeOf(halved).points).toBe(9 + 3);
    expect(sizeOf(flatChain).why).toContain('Under 90 days of its TVL known: its change is not judged yet');
    expect(sizeOf(flatChain).losses).toEqual([expect.objectContaining({ points: 3, unknown: true })]);
  });

  it('judges a fall in TVL against the fall of all of Sui', () => {
    const halved = profile({ tvlUsd: 50_000_000, tvl: [[NOW - 100 * DAY, 100_000_000], [NOW, 50_000_000]] });
    const stability = (chain: Array<[number, number]>) => factorOf(trustScoreOf(halved, chain, { legs: [] }, NOW), 'size');
    const scale = 9 * ((Math.log10(5e7) - 6) / 3);
    // The chain held: the app fell to half of where it would be, no stability points.
    expect(stability(flatChain).points).toBeCloseTo(scale, 9);
    // The whole chain halved too: the app kept up, all 6.
    expect(stability([[NOW - 100 * DAY, 1e9], [NOW, 5e8]]).points).toBeCloseTo(scale + 6, 9);
  });

  it('scores price sources by count and income on a log scale, half when not reported', () => {
    const score = trustScoreOf(profile({ oracles: ['X'], revenue30dUsd: 100_000 }), flatChain, { legs: [] }, NOW);
    expect(factorOf(score, 'oracles').points).toBe(5);
    expect(factorOf(score, 'oracles').losses[0]!.text).toBe('Only one price source (X)');
    expect(factorOf(score, 'income').points).toBeCloseTo(2.5, 9);
    const unreported = factorOf(trustScoreOf(profile({ revenue30dUsd: null }), flatChain, { legs: [] }, NOW), 'income');
    expect(unreported.points).toBe(2.5);
    expect(unreported.losses[0]!.unknown).toBe(true);
  });

  it('lists every loss, the most first, and they account for every point not given', () => {
    const score = trustScoreOf(profile({ oracles: ['X'], bugBounty: null, revenue30dUsd: null }), flatChain, { legs: [pool(100, 95)] }, NOW);
    const lost = score.losses.reduce((sum, loss) => sum + loss.points, 0);
    const given = score.factors.reduce((sum, factor) => sum + factor.points, 0);
    expect(lost + given).toBeCloseTo(100, 9);
    expect(score.losses.map((loss) => loss.points)).toEqual([...score.losses.map((loss) => loss.points)].sort((a, b) => b - a));
    expect(levelOf(75)).toBe(3);
    expect(levelOf(74)).toBe(2);
    expect(levelOf(55)).toBe(2);
    expect(levelOf(54)).toBe(1);
  });
});

describe('profileOf', () => {
  it('reads DefiLlama answers and keeps incidents of the app and of its team apart', () => {
    const listing = {
      id: '42',
      name: 'App Lending',
      url: 'https://app.example',
      twitter: 'app',
      symbol: 'APP',
      parentProtocol: 'parent#app',
      tvl: [
        { date: 1_700_000_000, totalLiquidityUSD: 10 },
        { date: 1_700_086_400, totalLiquidityUSD: 20 },
      ],
      currentChainTvls: { Sui: 20, borrowed: 7 },
      audits: '2',
      audit_links: ['https://audit.example/1'],
      oracles: ['Pyth'],
      oraclesBreakdown: [{ name: 'Pyth' }, { name: 'Supra' }],
    };
    const parent = {
      raises: [{ date: 1_690_000_000, amount: 3, round: 'Seed', leadInvestors: ['L'], otherInvestors: ['O'] }],
      tvl: [
        { date: 1_600_000_000, totalLiquidityUSD: 0 },
        { date: 1_650_000_000, totalLiquidityUSD: 5 },
      ],
    };
    const hacks = [
      { date: 1_750_000_000, name: 'App Lending', defillamaId: '42', parentProtocolId: 'parent#app', amount: 100, classification: 'Logic', technique: 'Bug' },
      { date: 1_760_000_000, name: 'App Vault', defillamaId: '43', parentProtocolId: 'parent#app', amount: 50 },
      { date: 1_760_000_000, name: 'Other', defillamaId: '9', parentProtocolId: 'parent#other', amount: 1 },
      // The app itself, on another chain: counted as elsewhere.
      { date: 1_740_000_000, name: 'App Lending', defillamaId: '42', parentProtocolId: 'parent#app', amount: 10, chain: ['Ethereum'] },
    ];
    const result = profileOf('zzz', { slug: 'app-lending', parent: 'app' }, listing, parent, { total30d: 12.4 }, null, hacks);
    expect(result.tvlUsd).toBe(20);
    expect(result.borrowedUsd).toBe(7);
    expect(result.liveSinceMs).toBe(1_700_000_000_000);
    expect(result.oracles).toEqual(['Pyth', 'Supra']);
    // No named audits for this id: DefiLlama's count, with its link.
    expect(result.audits).toHaveLength(2);
    expect(result.audits[0]!.url).toBe('https://audit.example/1');
    expect(result.incidents.map((incident) => [incident.product, incident.inLending])).toEqual([
      ['App Vault', false],
      ['App Lending', true],
      ['App Lending', false],
    ]);
    // The team's first day with money, from the parent listing.
    expect(result.teamSinceMs).toBe(1_650_000_000_000);
    expect(result.raises[0]).toEqual({ atMs: 1_690_000_000_000, amountUsd: 3_000_000, round: 'Seed', investors: ['L', 'O'] });
    expect(result.fees30dUsd).toBe(12);
    expect(result.revenue30dUsd).toBeNull();
    expect(tvlAt(result, 1_700_050_000_000)).toBe(10);
  });

  it('shows an app on several chains by its Sui part', () => {
    const listing = {
      name: 'Multi Lending',
      chains: ['Ethereum', 'Sui'],
      tvl: [
        { date: 1_600_000_000, totalLiquidityUSD: 900 },
        { date: 1_700_086_400, totalLiquidityUSD: 1_000 },
      ],
      chainTvls: { Sui: { tvl: [{ date: 1_700_000_000, totalLiquidityUSD: 30 }, { date: 1_700_086_400, totalLiquidityUSD: 40 }] } },
      currentChainTvls: { Sui: 40, 'Sui-borrowed': 5, Ethereum: 960, borrowed: 500 },
    };
    const fees = {
      total30d: 10_000,
      totalDataChartBreakdown: [
        [1_699_000_000, { Ethereum: { 'Multi Lending': 300 }, Sui: { 'Multi Lending': 2 } }],
        [1_700_000_000, { Ethereum: { 'Multi Lending': 310 }, Sui: { 'Multi Lending': 3.4 } }],
      ],
    };
    const result = profileOf('zzz', { slug: 'multi-lending', parent: 'multi' }, listing, null, fees, null, []);
    expect(result.tvl).toEqual([
      [1_700_000_000_000, 30],
      [1_700_086_400_000, 40],
    ]);
    expect(result.liveSinceMs).toBe(1_700_000_000_000);
    expect([result.tvlUsd, result.borrowedUsd, result.fees30dUsd]).toEqual([40, 5, 5]);
  });

  it('gives no fees for an app on several chains without a Sui part, and counts 30 days by date', () => {
    const listing = { name: 'Multi Lending', chains: ['Ethereum', 'Sui'] };
    const fees30d = (fees: unknown) => profileOf('zzz', { slug: 'multi-lending', parent: 'multi' }, listing, null, fees, null, []).fees30dUsd;
    // No breakdown, or no Sui in it: unknown, not every chain's total or 0.
    expect(fees30d({ total30d: 10_000 })).toBeNull();
    expect(fees30d({ total30d: 10_000, totalDataChartBreakdown: [[1_700_000_000, { Ethereum: { 'Multi Lending': 300 } }]] })).toBeNull();
    // A day 30 or more days before the last one is left out, however few days there are.
    const day = 86_400;
    const breakdown = [
      [1_700_000_000 - 30 * day, { Sui: { 'Multi Lending': 100 } }],
      [1_700_000_000 - 29 * day, { Sui: { 'Multi Lending': 2 } }],
      [1_700_000_000, { Sui: { 'Multi Lending': 3 } }],
    ];
    expect(fees30d({ total30d: 10_000, totalDataChartBreakdown: breakdown })).toBe(5);
  });

  it('keeps the chain TVL of the last 400 days', () => {
    const now = 1_800_000_000_000;
    const series = chainTvlOf([{ date: (now - 500 * DAY) / 1000, tvl: 1 }, { date: (now - DAY) / 1000, tvl: 2.4 }], now);
    expect(series).toEqual([[now - DAY, 2]]);
  });
});

describe('changeOver', () => {
  it('has no change over a window longer than the series', () => {
    const series: Array<[number, number]> = [
      [NOW - 30 * DAY, 46],
      [NOW, 27_000_000],
    ];
    expect(changeOver(series, 90)).toBeNull();
    expect(changeOver(series, 30)).toBeCloseTo(27_000_000 / 46 - 1, 3);
    // All of it, whatever its length.
    expect(changeOver(series, Infinity)).toBeCloseTo(27_000_000 / 46 - 1, 3);
  });
});
