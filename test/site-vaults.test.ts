import { describe, expect, it } from 'vitest';
import type { ReserveSnapshot, Snapshot, VaultAllocation, VaultSnapshot } from '../src/model.ts';
import { NAVI_STORAGE_ID } from '../src/protocols/navi/constants.ts';
import { toSiteVaults } from '../src/site/vaults.ts';

const USDC = '0xdba34672e30cb065b1f93e3ab55318768fd6fef66c15942c9f7cb846e2f900e7::usdc::USDC';
const SUI = '0x0000000000000000000000000000000000000000000000000000000000000002::sui::SUI';
const EEARN = '0xe::eearn::EEARN';
const XAUM = '0xa::xaum::XAUM';
const WBTC = '0xb::wbtc::WBTC';
/** Storage ids of two NAVI Prime markets: eEARN collateral (11) and XAUM collateral (2). */
const EARN_MARKET = '0x11';
const GOLD_MARKET = '0x02';

/** A NAVI reserve: collateral when it lends against the coin and nobody borrows it. */
function reserve(coinType: string, marketId: string, marketLabel: string, supplied: number, borrowed: number): ReserveSnapshot {
  return { protocol: 'navi', coinType, marketId, marketLabel, supplied, borrowed, available: supplied - borrowed, openLtv: 0.7, priceUsd: 1, priceTrusted: true } as ReserveSnapshot;
}

function naviVault(vaultId: string, depositCoinType: string, allocations: Array<[string, number]>): VaultSnapshot {
  const parts: VaultAllocation[] = allocations.map(([app, coins]) => ({ app, coins, target: 0 }));
  return {
    provider: 'navi',
    vaultId,
    name: `NAVI vault ${vaultId}`,
    depositCoinType,
    shareCoinType: vaultId,
    assets: parts.reduce((sum, part) => sum + part.coins, 0),
    depositRoom: null,
    paused: false,
    priceUpdatedAtMs: null,
    queue: null,
    performanceFee: 0.05,
    allocations: parts,
    exit: { freeCoins: 0, fee: 0.02 },
  };
}

const prime = (storage: string) => `navi-prime:${storage}`;

function snapshot(vaults: VaultSnapshot[]): Snapshot {
  return {
    reserves: [
      reserve(USDC, NAVI_STORAGE_ID, 'MAIN', 9_000_000, 5_000_000),
      reserve(SUI, NAVI_STORAGE_ID, 'MAIN', 9_000_000, 5_000_000),
      reserve(USDC, EARN_MARKET, 'PRIME_11', 3_000_000, 2_000_000),
      reserve(EEARN, EARN_MARKET, 'PRIME_11', 4_000_000, 0),
      reserve(USDC, GOLD_MARKET, 'PRIME_2', 1_000_000, 500_000),
      reserve(XAUM, GOLD_MARKET, 'PRIME_2', 2_000_000, 0),
      reserve(WBTC, GOLD_MARKET, 'PRIME_2', 500_000, 0),
    ],
    coins: { [USDC]: { symbol: 'USDC' }, [SUI]: { symbol: 'SUI' }, [EEARN]: { symbol: 'eEARN' }, [XAUM]: { symbol: 'XAUM' }, [WBTC]: { symbol: 'WBTC' } },
    tokenRates: [],
    vaults,
  } as unknown as Snapshot;
}

describe('NAVI vaults on the site', () => {
  it('names a vault by its coin and the market holding most of its money, as the site names that market', () => {
    const shown = toSiteVaults(
      snapshot([
        naviVault('0xaaaa000000000001', USDC, [[prime(EARN_MARKET), 2_000_000], [prime(GOLD_MARKET), 400_000], ['navi', 1]]),
        naviVault('0xbbbb000000000002', SUI, [['navi', 550_000], [prime(EARN_MARKET), 30_000], ['idle', 5_000]]),
      ]),
    );
    expect(shown.map((vault) => vault.name)).toEqual(['NAVI USDC vault · eEARN/USDC', 'NAVI SUI vault · Main market']);
    // Where the money is: each Prime market as the site lists it, by the name the site gives it.
    expect(shown[0]!.allocations!.map(({ app, name }) => [app, name])).toEqual([
      ['navi-prime-11', 'NAVI · eEARN/USDC'],
      ['navi-prime-2', 'NAVI · RWA'],
    ]);
    expect(shown[0]!.allocations![0]!.share).toBeCloseTo(2_000_000 / 2_400_001, 9);
  });

  it('tells two vaults of one coin in the same place apart by their next market, then by their id', () => {
    const shown = toSiteVaults(
      snapshot([
        naviVault('0x5435000000ae4c', USDC, [[prime(EARN_MARKET), 2_000_000], [prime(GOLD_MARKET), 400_000]]),
        naviVault('0x908c000000f062', USDC, [[prime(EARN_MARKET), 1_800_000]]),
        naviVault('0x8645000000aaaa', SUI, [['navi', 550_000]]),
        naviVault('0x0123000000d1e7', SUI, [['navi', 300_000]]),
      ]),
    );
    expect(Object.fromEntries(shown.map((vault) => [vault.id, vault.name]))).toEqual({
      '0x5435000000ae4c': 'NAVI USDC vault · eEARN/USDC, RWA',
      '0x908c000000f062': 'NAVI USDC vault · eEARN/USDC',
      '0x8645000000aaaa': 'NAVI SUI vault · Main market · 0x8645…aaaa',
      '0x0123000000d1e7': 'NAVI SUI vault · Main market · 0x0123…d1e7',
    });
  });

  it('calls the vaults NAVI\u2019s app names as the app does', () => {
    const prime7 = '0x908c978d1a007aec4bcdc8233a0273de27ab059b9e6611bdad083457abb7f062';
    const shown = toSiteVaults(snapshot([naviVault(prime7, USDC, [[prime(EARN_MARKET), 1_800_000]]), naviVault('0xcc', USDC, [[prime(EARN_MARKET), 300_000]])]));
    expect(shown.map((vault) => vault.name)).toEqual(['NAVI USDC Prime', 'NAVI USDC vault · eEARN/USDC']);
  });

  it('says what can leave now: idle money and what each market has not lent out', () => {
    const lent = naviVault('0xaaaa000000000001', USDC, [[prime(EARN_MARKET), 2_000_000], [prime(GOLD_MARKET), 400_000], ['idle', 1_000]]);
    const free: VaultSnapshot = { ...lent, vaultId: '0xbbbb000000000002', exit: { freeCoins: 1_000, freeMarket: { app: prime(EARN_MARKET), coins: 2_000_000 }, fee: 0.02 } };
    const unread = naviVault('0xcccc000000000003', USDC, [[prime('0x77'), 300_000]]);
    const [a, b, c] = toSiteVaults(snapshot([lent, free, unread]));
    // The eEARN market has 1,000,000 left of the 2,000,000 the vault put there.
    expect([a!.availableUsd, b!.availableUsd, c!.availableUsd]).toEqual([1_401_000, 1_401_000, null]);
    expect(b!.exit).toEqual({ freeUsd: 1_001_000, fee: 0.02 });
  });

  it('adds up the money in Prime markets it cannot name, and keeps the names of other vaults', () => {
    const ember: VaultSnapshot = { ...naviVault('0xe1', USDC, []), provider: 'ember', name: 'Ember Earn', allocations: null, assets: 500_000 };
    const shown = toSiteVaults(snapshot([naviVault('0xcc', USDC, [[prime('0x77'), 300_000], [prime('0x78'), 100_000]]), ember]));
    expect(shown.map((vault) => vault.name)).toEqual(['Ember Earn', 'NAVI USDC vault · Isolated market']);
    expect(shown[1]!.allocations).toEqual([{ app: 'navi-prime', share: 1, target: 0 }]);
  });
});
