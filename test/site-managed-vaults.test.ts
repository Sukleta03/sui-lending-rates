import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ReserveSnapshot, RewardStream, Snapshot } from '../src/model.ts';
import { toSiteRates } from '../src/site/export.ts';
import { managedMarkets } from '../src/site/managed.ts';
import type { SiteRates } from '../src/site/types.ts';
import { vaultCardView, vaultGroups, vaultMapView, vaultsAsOf } from '../site/src/core/views/vaults.ts';

/**
 * A market where Current itself draws the coin against a receipt it issued is a managed vault: it
 * is listed with the vaults, never among the deposits.
 */

const USDC = '0xdba34672e30cb065b1f93e3ab55318768fd6fef66c15942c9f7cb846e2f900e7::usdc::USDC';
const EARN = '0x47::usdcearn::USDCEARN';
const SUSN = '0x0a::susn::SUSN';
const ENDS = Date.UTC(2027, 0, 4, 7);
const NOW = Date.UTC(2026, 11, 22);

const flat = (apr: number) => ({ points: [{ utilization: 0, borrowApr: apr }, { utilization: 1, borrowApr: apr }], reserveFactor: 0 });
const curve = { points: [{ utilization: 0, borrowApr: 0.005 }, { utilization: 1, borrowApr: 0.2 }], reserveFactor: 0.1 };

function reserve(overrides: Partial<ReserveSnapshot>): ReserveSnapshot {
  return {
    protocol: 'current',
    marketId: '0x2',
    marketLabel: 'Market02',
    coinType: USDC,
    priceUsd: 1,
    priceTrusted: true,
    priceUpdatedAtMs: NOW,
    supplied: 3_600_000,
    borrowed: 2_430_000,
    available: 1_170_000,
    utilization: 0.675,
    borrowApr: 0.0941,
    supplyApr: 0.0635,
    rateModel: flat(0.0941),
    supplyRewards: [],
    borrowRewards: [],
    supplyRewardApr: 0,
    borrowRewardApr: 0,
    depositCapacity: 400_000,
    borrowCapacity: 0,
    supplyCap: 4_000_000,
    borrowCap: 4_000_000,
    supplyCapUsd: null,
    borrowCapUsd: null,
    outflowLimit: 150_000,
    outflowUsed: 15_000,
    outflowWindowSeconds: 86_400,
    openLtv: 0,
    liquidationThreshold: 0.0001,
    liquidationBonus: 0,
    liquidationPenalty: 0,
    borrowWeight: 1,
    borrowFee: 0,
    ...overrides,
  } as ReserveSnapshot;
}

const bonus = { coinType: USDC, apr: 0.0666, countedApr: 0.03, countedShare: 0.45, startsAtMs: null, endsAtMs: ENDS, emissionRawPerYear: 1, budgetRaw: null, line: 'x' } as RewardStream;
const receipt = reserve({ coinType: EARN, supplied: 10_000_000, borrowed: 0, available: 10_000_000, borrowApr: 0, supplyApr: 0, rateModel: flat(0), depositCapacity: 0, outflowLimit: null, outflowUsed: null });
const vault = [reserve({ supplyRewards: [bonus], supplyRewardApr: 0.0666 }), receipt];
const main = [reserve({ marketId: '0x1', marketLabel: 'MainMarket', rateModel: curve, openLtv: 0.8, liquidationThreshold: 0.85 })];

function snapshot(reserves: ReserveSnapshot[]): Snapshot {
  const coins = Object.fromEntries([[USDC, 'USDC'], [EARN, 'USDC_EARN'], [SUSN, 'sUSN']].map(([type, symbol]) => [type, { symbol, decimals: 6 }]));
  return { takenAtMs: NOW, reserves, coins, tokenRates: [], markets: [], pairModes: [], problems: [], vaults: [] } as unknown as Snapshot;
}

describe("Current's managed vaults", () => {
  it('are told from lending markets by their receipt and the rate set by hand', () => {
    expect([...managedMarkets([...main, ...vault])]).toEqual(['0x2']);
    // A side market with a real collateral token and a real curve: Current's sUSN market.
    const susn = [reserve({ marketId: '0x3', marketLabel: 'Market01', rateModel: curve }), reserve({ ...receipt, marketId: '0x3', marketLabel: 'Market01', coinType: SUSN })];
    expect(managedMarkets(susn).size).toBe(0);
    // A curve that moves with demand is a market, whatever its collateral is called.
    expect(managedMarkets([reserve({ rateModel: curve }), receipt]).size).toBe(0);
    // Current's Ember market: its collateral is called eEARN, and visitors deposit it.
    expect(managedMarkets([vault[0]!, reserve({ ...receipt, depositCapacity: 1_570_000 })]).size).toBe(0);
    // A pass that failed to read the receipt does not turn the vault into a deposit.
    expect([...managedMarkets([vault[0]!])]).toEqual(['0x2']);
  });

  it('leave the deposits and join the vaults, with what they pay now and what can leave', () => {
    const rates = toSiteRates(snapshot([...main, ...vault]));
    expect(rates.legs.every((leg) => leg.protocol === 'current')).toBe(true);
    expect(Object.keys(rates.markets ?? {})).toEqual([]);
    expect(rates.coins.flatMap((coin) => coin.offers.map((offer) => offer.protocol))).toEqual(['current']);
    expect(rates.vaults).toHaveLength(1);
    const shown = rates.vaults![0]!;
    expect(shown).toMatchObject({ provider: 'current', id: '0x2', name: 'Current USDC Vault', symbol: 'USDC', assetsUsd: 3_600_000, roomUsd: 400_000, availableUsd: 135_000, dayLimitUsd: 150_000 });
    expect(shown.apr).toBeCloseTo(0.0935);
    expect(shown.interest).toEqual({ interestApr: 0.0635, rewardApr: 0.03, todayRewardApr: 0.0666, rewardsEndAtMs: ENDS });
    expect(shown.allocations!.map(({ app, share }) => [app, Number(share.toFixed(3))])).toEqual([['drawn', 0.675], ['idle', 0.325]]);
  });

  it('say when they are closed', () => {
    const [closed] = toSiteRates(snapshot([...main, reserve({ depositCapacity: 0, withdrawPaused: true }), receipt])).vaults!;
    expect(closed).toMatchObject({ paused: true, availableUsd: 0 });
    // At its cap is full, not paused.
    const [full] = toSiteRates(snapshot([...main, reserve({ depositCapacity: 0, supplied: 4_000_000 }), receipt])).vaults!;
    expect(full).toMatchObject({ paused: false, roomUsd: 0 });
  });

  it('say on the card that the rate is paid, not measured, and stay off the growth map', () => {
    const rates = toSiteRates(snapshot([...main, ...vault]));
    const card = vaultCardView(rates.vaults![0]!, NOW);
    expect(card.paysInterest).toBe(true);
    expect(card.rateLine).toBe('a year: 6.35% interest + 3.00% bonus until 4 Jan 2027; 13.01% today');
    expect(card.facts.map((fact) => fact.key)).not.toContain('priceMoved');
    expect(card.facts.find((fact) => fact.key === 'withdrawals')!.text).toContain('$135K of $3.6M can leave now');
    const map = vaultMapView(vaultGroups(rates, NOW));
    expect(map.plotted).toEqual([]);
    expect(map.unmeasured).toEqual(['Current USDC Vault']);
    const asOf = vaultsAsOf(rates);
    expect(asOf.after).toBe(', one vault is listed: Current USDC Vault (USDC) holds $3.6M on Sui; it pays 9.35% a year, set by its manager.');
  });

  it('are never read as a vault with a share price', () => {
    const rates = JSON.parse(readFileSync(resolve(__dirname, '../site/public/rates.json'), 'utf8')) as SiteRates;
    for (const listed of rates.vaults ?? []) expect(listed.interest === undefined || listed.provider === 'current').toBe(true);
  });
});
