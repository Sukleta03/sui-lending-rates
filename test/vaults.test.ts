import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { ReserveSnapshot, Snapshot, VaultSnapshot } from '../src/model.ts';
import { toSiteVaults } from '../src/site/vaults.ts';
import { emberVault } from '../src/tokens/ember.ts';
import { haedalVault, haedalVaultApps } from '../src/tokens/haedal-vault.ts';

const read = (name: string) => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'));
const USDC = '0xdba34672e30cb065b1f93e3ab55318768fd6fef66c15942c9f7cb846e2f900e7::usdc::USDC';

describe('vault facts', () => {
  it('reads what an Ember vault holds, its cap and its withdrawal queue in deposit coins', () => {
    const { earn } = read('ember-vaults.json');
    const vault = emberVault(earn.objectId, { deposit: USDC, share: 'eEARN' }, earn.json, 6);
    // 9,316,490.032905 eEARN at 1 / 0.938055374 USDC each.
    expect(vault.assets).toBeCloseTo(9_931_705.83, 1);
    expect(vault.depositRoom).toBeCloseTo(15_000_000 - 9_931_705.83, 1);
    expect(vault.queue).toEqual({ requests: 16, coins: expect.closeTo(137_659.795699 / 0.938055374, 2) });
    expect(vault).toMatchObject({ provider: 'ember', name: 'Ember Earn', paused: false, priceUpdatedAtMs: 1_796_764_508_965, performanceFee: null, allocations: null });
  });

  it('names the apps of a Haedal pool from the types it lends with', () => {
    const { json } = read('haedal-vault-usdc.json');
    expect(Object.fromEntries(haedalVaultApps(json))).toEqual({ 2: 'suilend', 4: 'navi', 5: 'alphalend', 6: 'current' });
  });

  it('reads where a Haedal pool has its deposits, the largest first', () => {
    const { objectId, json } = read('haedal-vault-usdc.json');
    const vault = haedalVault(objectId, { deposit: USDC, share: 'LP' }, json, 6);
    expect(vault.assets).toBeCloseTo(1_931_704.621529, 6);
    expect(vault.allocations!.map((part) => [part.app, Math.round(part.coins), part.target])).toEqual([
      ['current', 1_352_193, 0.7],
      ['navi', 378_800, 0.2],
      ['suilend', 104_126, 0.05],
      ['idle', 96_585, 0.05],
      ['alphalend', 0, 0],
    ]);
    expect(vault).toMatchObject({ name: 'Haedal USDC', depositRoom: expect.closeTo(5_000_000 - 1_931_704.62, 1), performanceFee: 0.1, queue: null });
  });
});

describe('vaults on the site', () => {
  const reserve = (coinType: string, priceUsd: number, priceTrusted = true) => ({ coinType, priceUsd, priceTrusted }) as ReserveSnapshot;
  const vault = (name: string, depositCoinType: string, assets: number): VaultSnapshot => ({
    provider: 'ember',
    vaultId: name,
    name,
    depositCoinType,
    shareCoinType: `${name}-share`,
    assets,
    depositRoom: null,
    paused: false,
    priceUpdatedAtMs: null,
    queue: { requests: 2, coins: 1_500 },
    performanceFee: null,
    allocations: null,
  });

  it('shows vaults as large as a listed pool at a trusted price, the largest first, with their measured yield', () => {
    const snapshot = {
      reserves: [reserve(USDC, 1), reserve(USDC, 0.999), reserve(USDC, 1.001), reserve('BLUE', 0.05, false)],
      coins: { [USDC]: { symbol: 'USDC' } },
      tokenRates: [{ coinType: 'big-share', baseCoinType: USDC, rate: 1.1, apr: 0.09, aprFromMs: 1, aprToMs: 2 }],
      vaults: [vault('small', USDC, 249_000), vault('big', USDC, 9_000_000), vault('mid', USDC, 300_000), vault('blue', 'BLUE', 50_000_000)],
    } as unknown as Snapshot;
    const shown = toSiteVaults(snapshot);
    expect(shown.map((site) => site.name)).toEqual(['big', 'mid']);
    expect(shown[0]).toMatchObject({ symbol: 'USDC', priceUsd: 1, assetsUsd: 9_000_000, apr: 0.09, aprFromMs: 1, queue: { requests: 2, usd: 1_500 } });
    expect(shown[1]!.apr).toBeNull();
  });
});
