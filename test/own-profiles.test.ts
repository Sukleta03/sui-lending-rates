import { describe, expect, it } from 'vitest';
import type { ReserveSnapshot } from '../src/model.ts';
import { appTotals, ownProfile } from '../src/profiles/own.ts';
import type { SiteProfile } from '../src/profiles/types.ts';
import { VOLO_MULTIPLY_ID, VOLO_PRIME_ID } from '../src/tokens/volo-vault.ts';

const DAY = 86_400_000;
const reserve = (protocol: string, supplied: number, borrowed: number, priceUsd: number, priceTrusted = true) =>
  ({ protocol, supplied, borrowed, priceUsd, priceTrusted }) as ReserveSnapshot;

describe('profiles from our own reads', () => {
  it('sizes an app by what its trusted reserves hold net of loans, and what they lend', () => {
    const totals = appTotals([
      reserve('deepbook-margin', 160_000, 84_000, 1),
      reserve('deepbook-margin', 150_000, 2_000, 0.6),
      reserve('deepbook-margin', 1_000_000, 0, 0.01, false),
      reserve('navi', 10, 5, 1),
    ], []);
    expect(totals.get('deepbook-margin')).toEqual({ tvlUsd: 76_000 + 148_000 * 0.6, borrowedUsd: 84_000 + 2_000 * 0.6 });
    expect(totals.get('navi')).toEqual({ tvlUsd: 5, borrowedUsd: 5 });
  });

  it("continues the size series one point a day and keeps the admins' facts read before", () => {
    const now = Date.UTC(2026, 11, 10, 15);
    const today = Date.UTC(2026, 11, 10);
    const before = { sourceUrl: 'https://docs.sui.io/standards/deepbook-margin', tvl: [[today - DAY, 200_000], [today, 1]], control: { settings: [] }, changes: [{ digest: 'x' }] } as unknown as SiteProfile;
    const profile = ownProfile('deepbook-margin', { tvlUsd: 213_265.4, borrowedUsd: 85_327 }, before, now);
    expect(profile.tvl).toEqual([
      [today - DAY, 200_000],
      [today, 213_265],
    ]);
    expect(profile).toMatchObject({
      name: 'DeepBook Margin',
      sourceName: 'Docs',
      tvlUsd: 213_265,
      borrowedUsd: 85_327,
      liveSinceMs: Date.UTC(2026, 0, 13),
      teamSinceMs: Date.UTC(2023, 6, 21),
      audits: [],
      control: { settings: [] },
      changes: [{ digest: 'x' }],
    });
    expect(profile.bugBounty?.platform).toContain('HackenProof');
    // The bad debt of May 2026, kept by hand: covered by the insurance fund.
    expect(profile.incidents).toEqual([expect.objectContaining({ product: 'DeepBook Margin', inLending: true, lossUsd: 240_000, returnedUsd: 240_000 })]);
    expect(profile.sourceCode?.public).toBe(true);
  });

  it('sizes Volo by its vaults on the site and does not continue a series of DefiLlama’s', () => {
    const vaults = [{ id: VOLO_MULTIPLY_ID, assetsUsd: 1_500_000 }, { id: VOLO_PRIME_ID, assetsUsd: 1_250_000 }, { id: '0xember', assetsUsd: 9 }];
    const totals = appTotals([], vaults);
    expect([...totals]).toEqual([['volo', { tvlUsd: 2_750_000, borrowedUsd: 0 }]]);
    // One vault not read: no size, so the last profile stays, rather than half of it.
    expect(appTotals([], vaults.slice(1)).has('volo')).toBe(false);
    const today = Date.UTC(2026, 11, 24);
    const listed = { sourceUrl: 'https://defillama.com/protocol/volo-vault', tvl: [[today - DAY, 206_996]], control: null, changes: [] } as unknown as SiteProfile;
    const first = ownProfile('volo', totals.get('volo')!, listed, today + 1);
    expect(first).toMatchObject({ name: 'Volo Vaults', category: 'vaults', vault: { provider: 'volo', sharePrice: 'mixed' }, tvl: [[today, 2_750_000]] });
    expect(ownProfile('volo', { tvlUsd: 3, borrowedUsd: 0 }, first, today + DAY).tvl).toEqual([[today, 2_750_000], [today + DAY, 3]]);
  });

  it('refuses an app that is not profiled from our reads', () => {
    expect(() => ownProfile('navi', { tvlUsd: 1, borrowedUsd: 0 }, undefined, 0)).toThrow('not an app profiled');
  });
});
