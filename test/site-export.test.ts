import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ReserveSnapshot, Snapshot } from '../src/model.ts';
import { kindOf } from '../src/site/coin-kind.ts';
import { toSiteRates } from '../src/site/export.ts';
import { dataLicense } from '../src/site/license.ts';
import type { SiteRates } from '../src/site/types.ts';
import { strategiesFor } from '../src/site/loops.ts';
import { publishSiteRates } from '../src/site/write.ts';
import type { SwapQuoter } from '../src/swaps/quotes.ts';

const USDC = '0xdba3::usdc::USDC';
const WUSDC = '0x5d4b::coin::COIN';
const SUI = '0x2::sui::SUI';

/** A reserve as far as the export reads it: 1,000,000 coins at $1, 600,000 lent out, with room for more. */
function reserve(overrides: Partial<ReserveSnapshot>): ReserveSnapshot {
  // One program per side paying the side's reward APR, counted in full, unless given.
  const stream = (side: string, apr: number) => ({
    coinType: SUI,
    apr,
    countedApr: apr,
    endsAtMs: null,
    startsAtMs: null,
    emissionRawPerYear: 1,
    budgetRaw: null,
    line: `navi|0|${side}|${SUI}`,
  });
  const supplyRewardApr = overrides.supplyRewardApr ?? 0.01;
  const borrowRewardApr = overrides.borrowRewardApr ?? 0.02;
  return {
    supplyRewards: supplyRewardApr > 0 ? [stream('supply', supplyRewardApr)] : [],
    borrowRewards: borrowRewardApr > 0 ? [stream('borrow', borrowRewardApr)] : [],
    protocol: 'navi',
    marketLabel: 'MAIN',
    coinType: USDC,
    priceUsd: 1,
    priceTrusted: true,
    supplied: 1_000_000,
    borrowed: 600_000,
    rateModel: {
      points: [
        { utilization: 0, borrowApr: 0.02 },
        { utilization: 0.8, borrowApr: 0.1 },
        { utilization: 1, borrowApr: 1 },
      ],
      reserveFactor: 0.2,
    },
    borrowWeight: 1,
    supplyApr: 0.04,
    supplyRewardApr: 0.01,
    borrowApr: 0.07,
    borrowRewardApr: 0.02,
    borrowCapacity: 300_000,
    depositCapacity: 500_000,
    collateralEarnsInterest: true,
    openLtv: 0.8,
    liquidationThreshold: 0.8499999998603016,
    liquidationPenalty: 0.050000000093,
    borrowFee: 0.003,
    isolated: false,
    ...overrides,
  } as ReserveSnapshot;
}

function snapshot(reserves: ReserveSnapshot[]): Snapshot {
  return {
    takenAtMs: 1_800_000_000_000,
    reserves,
    coins: {
      [USDC]: { symbol: 'USDC', name: 'USDC', decimals: 6, iconUrl: null },
      [WUSDC]: { symbol: 'USDC', name: 'USD Coin (bridged)', decimals: 6, iconUrl: null },
      [SUI]: { symbol: 'SUI', name: 'Sui', decimals: 9, iconUrl: null },
    },
    tokenRates: [],
    markets: [],
    pairModes: [],
    chain: null,
    problems: [],
  };
}

describe('toSiteRates', () => {
  it('lists the offers of a coin, best total rate first', () => {
    const rates = toSiteRates(
      snapshot([
        reserve({ protocol: 'scallop', supplyApr: 0.01, supplyRewardApr: 0 }),
        reserve({ protocol: 'navi', supplyApr: 0.04, supplyRewardApr: 0.01, depositCapacity: null }),
        reserve({ protocol: 'suilend', marketLabel: 'MAIN_POOL', supplyApr: 0.03, supplyRewardApr: 0.03, supplied: 2_000_000 }),
      ]),
    );
    expect(rates.updatedAtMs).toBe(1_800_000_000_000);
    expect(rates.coins).toHaveLength(1);
    const usdc = rates.coins[0]!;
    expect(usdc).toMatchObject({ coinType: USDC, symbol: 'USDC', kind: 'stablecoin', priceUsd: 1, suppliedUsd: 4_000_000 });
    expect(usdc.offers.map((offer) => offer.protocol)).toEqual(['suilend', 'navi', 'scallop']);
    expect(usdc.offers[0]).toEqual({
      protocol: 'suilend',
      interestApr: 0.03,
      rewardApr: 0.03,
      totalApr: 0.06,
      roomUsd: 500_000,
      suppliedUsd: 2_000_000,
    });
    // No cap: room is unknown, not zero.
    expect(usdc.offers[1]!.roomUsd).toBeNull();
  });

  it("leaves out NAVI's unknown markets, untrusted prices, small pools and full pools", () => {
    const rates = toSiteRates(
      snapshot([
        reserve({ protocol: 'navi', marketLabel: 'OTHER' }),
        reserve({ protocol: 'navi', priceTrusted: false }),
        reserve({ protocol: 'scallop', supplied: 200_000 }),
        reserve({ protocol: 'suilend', marketLabel: 'MAIN_POOL', depositCapacity: 500 }),
        reserve({ protocol: 'navi', coinType: SUI, supplyApr: Number.NaN }),
      ]),
    );
    expect(rates.coins).toEqual([]);
  });

  it('values pools in dollars and takes the price of the largest one', () => {
    const rates = toSiteRates(
      snapshot([
        reserve({ protocol: 'navi', coinType: SUI, priceUsd: 0.6, supplied: 1_000_000, depositCapacity: 100_000 }),
        reserve({ protocol: 'scallop', coinType: SUI, priceUsd: 0.59, supplied: 5_000_000 }),
      ]),
    );
    const sui = rates.coins[0]!;
    expect(sui.kind).toBe('sui');
    expect(sui.priceUsd).toBe(0.59);
    expect(sui.suppliedUsd).toBeCloseTo(600_000 + 2_950_000, 6);
    expect(sui.offers.find((offer) => offer.protocol === 'navi')!.roomUsd).toBeCloseTo(60_000, 6);
  });

  it('keeps the larger of two coins with the same symbol', () => {
    const rates = toSiteRates(
      snapshot([
        reserve({ protocol: 'navi', coinType: WUSDC, supplied: 400_000, supplyApr: 0.9 }),
        reserve({ protocol: 'navi', coinType: USDC, supplied: 3_000_000 }),
      ]),
    );
    expect(rates.coins.map((coin) => coin.coinType)).toEqual([USDC]);
  });

  it('describes every listed coin of every app as a leg of a loop', () => {
    const rates = toSiteRates(
      snapshot([
        reserve({ protocol: 'navi' }),
        // Full for deposits: no offer, but still a coin that can be borrowed.
        reserve({ protocol: 'suilend', marketLabel: 'MAIN_POOL', depositCapacity: 0 }),
        reserve({ protocol: 'scallop', coinType: SUI, isolated: true, collateralEarnsInterest: false }),
      ]),
    );
    expect(rates.coins.find((coin) => coin.symbol === 'USDC')!.offers.map((offer) => offer.protocol)).toEqual(['navi']);
    expect(rates.legs.map((leg) => `${leg.protocol} ${leg.symbol}`)).toEqual(['navi USDC', 'suilend USDC', 'scallop SUI']);
    expect(rates.legs[0]).toEqual({
      protocol: 'navi',
      coinType: USDC,
      symbol: 'USDC',
      kind: 'stablecoin',
      priceUsd: 1,
      supplyApr: 0.04,
      supplyRewardApr: 0.01,
      collateralEarns: true,
      borrowApr: 0.07,
      borrowRewardApr: 0.02,
      openLtv: 0.8,
      liquidationThreshold: 0.85,
      liquidationPenalty: 0.05,
      borrowFee: 0.003,
      depositRoomUsd: 500_000,
      borrowRoomUsd: 300_000,
      borrowWeight: 1,
      tokenApr: 0,
      pool: {
        suppliedUsd: 1_000_000,
        borrowedUsd: 600_000,
        curve: [
          [0, 0.02],
          [0.8, 0.1],
          [1, 1],
        ],
        reserveFactor: 0.2,
      },
      rewards: [
        { side: 'supply', symbol: 'SUI', todayApr: 0.01, countedApr: 0.01, endsAtMs: null },
        { side: 'borrow', symbol: 'SUI', todayApr: 0.02, countedApr: 0.02, endsAtMs: null },
      ],
    });
    expect(rates.legs[1]!.depositRoomUsd).toBe(0);
    // An isolated coin cannot back a loop.
    expect(rates.legs[2]).toMatchObject({ openLtv: 0, collateralEarns: false });
  });

  it("gives a staking token its measured yield and a weighted debt its weight", () => {
    const HASUI = '0xbde4::hasui::HASUI';
    const file = snapshot([
      reserve({ protocol: 'suilend', marketLabel: 'MAIN_POOL', coinType: HASUI, borrowWeight: 1.5 }),
      reserve({ protocol: 'navi', coinType: SUI }),
    ]);
    file.coins[HASUI] = { symbol: 'haSUI', name: 'haSUI', decimals: 9, iconUrl: null };
    file.tokenRates = [{ coinType: HASUI, baseCoinType: SUI, rate: 1.05, apr: 0.025 } as Snapshot['tokenRates'][number]];
    const rates = toSiteRates(file);
    expect(rates.legs.find((leg) => leg.symbol === 'haSUI')).toMatchObject({ kind: 'staked-sui', tokenApr: 0.025, borrowWeight: 1.5 });
    expect(rates.legs.find((leg) => leg.symbol === 'SUI')).toMatchObject({ tokenApr: 0, borrowWeight: 1 });
    // A staking token without a measured yield says so by leaving it out.
    file.tokenRates = [];
    expect(toSiteRates(file).legs.find((leg) => leg.symbol === 'haSUI')!.tokenApr).toBeUndefined();
  });

  it('shows the deposit offers of a staking token in market dollars, not at the price the app gives it', () => {
    const HASUI = '0xbde4::hasui::HASUI';
    const file = snapshot([reserve({ protocol: 'suilend', marketLabel: 'MAIN_POOL', coinType: HASUI }), reserve({ protocol: 'navi', coinType: SUI })]);
    file.coins[HASUI] = { symbol: 'haSUI', name: 'haSUI', decimals: 9, iconUrl: null };
    const atAppPrice = toSiteRates(file).coins.find((coin) => coin.symbol === 'haSUI')!;
    // One haSUI is worth 1.05 SUI, but the app prices it as one SUI.
    file.tokenRates = [{ coinType: HASUI, baseCoinType: SUI, rate: 1.05, apr: 0.025 } as Snapshot['tokenRates'][number]];
    const atMarket = toSiteRates(file).coins.find((coin) => coin.symbol === 'haSUI')!;
    expect(atMarket.priceUsd).toBeCloseTo(atAppPrice.priceUsd * 1.05, 9);
    expect(atMarket.suppliedUsd).toBeCloseTo(atAppPrice.suppliedUsd * 1.05, 6);
    expect(atMarket.offers[0]!.suppliedUsd).toBeCloseTo(atAppPrice.offers[0]!.suppliedUsd * 1.05, 6);
    if (atAppPrice.offers[0]!.roomUsd !== null) expect(atMarket.offers[0]!.roomUsd).toBeCloseTo(atAppPrice.offers[0]!.roomUsd * 1.05, 6);
  });

  it('keeps pair modes whose both coins are listed in that app', () => {
    const mode = { protocol: 'navi' as const, marketId: '0x1', modeId: '7', openLtv: 0.9, liquidationThreshold: 0.92, liquidationBonus: 0.01, liquidationPenalty: 0.01 };
    // A pair belongs to the market its reserves are in.
    const taken = snapshot([reserve({ protocol: 'navi', marketId: '0x1' }), reserve({ protocol: 'navi', marketId: '0x1', coinType: SUI })]);
    taken.pairModes = [
      { ...mode, collateralCoinType: USDC, debtCoinType: SUI, active: true },
      { ...mode, collateralCoinType: SUI, debtCoinType: USDC, active: false },
      { ...mode, collateralCoinType: USDC, debtCoinType: WUSDC, active: true },
    ];
    expect(toSiteRates(taken).pairs).toEqual([
      { protocol: 'navi', collateralCoinType: USDC, debtCoinType: SUI, openLtv: 0.9, liquidationThreshold: 0.92, liquidationPenalty: 0.01 },
    ]);
  });

  it('passes what a liquidation takes and where a price comes from to each leg', () => {
    const taken = snapshot([
      reserve({
        protocol: 'navi',
        liquidationPenalty: 0.100000000093,
        liquidationTakes: { share: 0.350000000093, of: 'collateral' },
        priceSource: 'pyth:ab',
      }),
      // Backs no debt: no liquidation takes it, but what it is priced from still matters.
      reserve({ protocol: 'navi', coinType: SUI, liquidationThreshold: 0, liquidationPenalty: 0, liquidationTakes: { share: 0.35, of: 'collateral' }, priceSource: 'pyth:cd' }),
    ]);
    const legs = toSiteRates(taken).legs;
    const usdc = legs.find((leg) => leg.coinType === USDC)!;
    expect(usdc).toMatchObject({ liquidationPenalty: 0.1, liquidationTakes: { share: 0.35, of: 'collateral' }, priceSource: 'pyth:ab' });
    const sui = legs.find((leg) => leg.coinType === SUI)!;
    expect(sui.priceSource).toBe('pyth:cd');
    expect(sui).not.toHaveProperty('liquidationPenalty');
    expect(sui).not.toHaveProperty('liquidationTakes');
  });

  it('orders coins by size', () => {
    const rates = toSiteRates(
      snapshot([reserve({ coinType: SUI, supplied: 9_000_000 }), reserve({ coinType: USDC, supplied: 1_000_000 })]),
    );
    expect(rates.coins.map((coin) => coin.symbol)).toEqual(['SUI', 'USDC']);
  });
});

describe('kindOf', () => {
  it('sorts symbols into plain categories', () => {
    expect(kindOf('SUI')).toBe('sui');
    expect(kindOf('haSUI')).toBe('staked-sui');
    expect(kindOf('USDSUI')).toBe('stablecoin');
    expect(kindOf('suiUSDT')).toBe('stablecoin');
    expect(kindOf('BUCK')).toBe('stablecoin');
    // Its price rises by design: not a stablecoin for loops.
    expect(kindOf('USDY')).toBe('yield-dollar');
    expect(kindOf('xBTC')).toBe('bitcoin');
    expect(kindOf('ETH')).toBe('ether');
    expect(kindOf('DEEP')).toBe('token');
  });
});

/** These snapshots need no swaps quoted. */
const noRoute: SwapQuoter = { quote: async () => null };

describe('publishSiteRates', () => {
  it('writes the file whole and keeps the previous one when there is nothing to offer', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'site-rates-'));
    try {
      const path = join(folder, 'nested', 'rates.json');
      await publishSiteRates(path, snapshot([reserve({})]), noRoute);
      const written = readFileSync(path, 'utf8');
      expect(JSON.parse(written).coins[0].symbol).toBe('USDC');
      expect(readdirSync(join(folder, 'nested'))).toEqual(['rates.json']);

      await expect(publishSiteRates(path, snapshot([]), noRoute)).rejects.toThrow(/previous file is kept/);
      expect(readFileSync(path, 'utf8')).toBe(written);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });
});

describe('the licence of rates.json', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('writes CC BY 4.0 at the top of the file, credited to the site at its address, and keeps every other field', async () => {
    vi.stubEnv('SITE_URL', 'https://rates.example/');
    const folder = mkdtempSync(join(tmpdir(), 'site-rates-'));
    try {
      const path = join(folder, 'rates.json');
      await publishSiteRates(path, snapshot([reserve({})]), noRoute);
      const written = JSON.parse(readFileSync(path, 'utf8')) as SiteRates;
      expect(Object.keys(written)[0]).toBe('license');
      expect(written.license).toEqual({
        name: 'CC BY 4.0',
        url: 'https://creativecommons.org/licenses/by/4.0/',
        attribution: 'Sui APR Compass (https://rates.example)',
        source: 'Read from the Sui blockchain',
      });
      const { license: _license, ...rest } = written;
      expect(Object.keys(rest)).toEqual(['updatedAtMs', 'coins', 'legs', 'pairs', 'vaults', 'markets', 'swaps']);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });

  it('credits the site by its name alone while the writer has no address for it', () => {
    vi.stubEnv('SITE_URL', '');
    expect(toSiteRates(snapshot([reserve({})])).license?.attribution).toBe('Sui APR Compass');
    expect(dataLicense(undefined).attribution).toBe('Sui APR Compass');
    expect(dataLicense(' https://a.example// ').attribution).toBe('Sui APR Compass (https://a.example)');
  });
});

describe('NAVI Prime isolated markets', () => {
  const prime = (overrides: Partial<ReserveSnapshot>) => reserve({ marketId: '0xprime7', marketLabel: 'PRIME_7', ...overrides });

  it('lists each as an app of its own, named by its pair, beside NAVI main', () => {
    const rates = toSiteRates(
      snapshot([
        reserve({ marketId: '0xmain' }),
        prime({ coinType: USDC, openLtv: 0, supplyApr: 0.14 }),
        // Collateral that earns nothing: a loop leg, not a deposit offer.
        prime({ coinType: SUI, borrowed: 0, supplyApr: 0, supplyRewardApr: 0 }),
        // A NAVI market neither main nor Prime stays out.
        reserve({ marketLabel: 'OTHER', marketId: '0xother' }),
      ]),
    );
    const usdc = rates.coins.find((coin) => coin.symbol === 'USDC')!;
    expect(usdc.offers.map((offer) => offer.protocol)).toEqual(['navi-prime-7', 'navi']);
    expect(rates.legs.map((leg) => `${leg.protocol}|${leg.symbol}`)).toEqual(['navi|USDC', 'navi-prime-7|USDC', 'navi-prime-7|SUI']);
    expect(rates.coins.map((coin) => coin.symbol)).toEqual(['USDC']);
    expect(rates.markets).toEqual({ 'navi-prime-7': { name: 'NAVI · SUI/USDC', app: 'navi', backing: ['SUI'] } });
  });

  it('names what backs a market, a coin taken only in a pair mode too, and leaves out the small', () => {
    const mode = { protocol: 'navi' as const, marketId: '0xprime7', modeId: '1', collateralCoinType: SUI, debtCoinType: USDC, openLtv: 0.9, liquidationThreshold: 0.92, liquidationBonus: 0.05, liquidationPenalty: 0.05, active: true };
    const reserves = [prime({ coinType: USDC, openLtv: 0 }), prime({ coinType: SUI, openLtv: 0, borrowed: 0 })];
    const backing = (active: boolean) => toSiteRates({ ...snapshot(reserves), pairModes: [{ ...mode, active }] }).markets!['navi-prime-7']!.backing;
    expect(backing(true)).toEqual(['SUI']);
    expect(backing(false)).toEqual([]);
  });

  it("keeps a market's e-mode pairs inside it", () => {
    const pairMode = { protocol: 'navi' as const, marketId: '0xprime7', modeId: '1', collateralCoinType: SUI, debtCoinType: USDC, openLtv: 0.9, liquidationThreshold: 0.92, liquidationBonus: 0.05, liquidationPenalty: 0.05, active: true };
    const rates = toSiteRates({ ...snapshot([prime({ coinType: USDC }), prime({ coinType: SUI, borrowed: 0 })]), pairModes: [pairMode] });
    expect(rates.pairs).toEqual([{ protocol: 'navi-prime-7', collateralCoinType: SUI, debtCoinType: USDC, openLtv: 0.9, liquidationThreshold: 0.92, liquidationPenalty: 0.05 }]);
  });
});

describe('side markets of other apps', () => {
  const EEARN = '0xe1::eearn::EEARN';
  const USDY = '0x9601::usdy::USDY';
  const HBTC = '0x4b::hbtc::HBTC';
  const coinsOf = (file: Snapshot) => {
    file.coins[EEARN] = { symbol: 'eEARN', name: 'Ember Earn', decimals: 6, iconUrl: null };
    file.coins[USDY] = { symbol: 'USDY', name: 'Ondo USDY', decimals: 6, iconUrl: null };
    file.coins[HBTC] = { symbol: 'hBTC', name: 'hBTC', decimals: 8, iconUrl: null };
    return file;
  };
  /** Suilend's Ember market: eEARN as collateral nobody borrows, USDC to borrow against it. */
  const emberMarket = () => [
    reserve({ protocol: 'suilend', marketLabel: 'MAIN_POOL', marketId: '0xmain' }),
    reserve({
      protocol: 'suilend',
      marketLabel: 'EMBER',
      marketId: '0xember',
      coinType: EEARN,
      priceUsd: 1.05,
      supplied: 5_700_000,
      borrowed: 0,
      supplyApr: 0,
      supplyRewardApr: 0.005,
      borrowRewardApr: 0,
      openLtv: 0.85,
      liquidationThreshold: 0.9,
    }),
    reserve({ protocol: 'suilend', marketLabel: 'EMBER', marketId: '0xember', coinType: USDC, supplyApr: 0.03, borrowApr: 0.05, borrowRewardApr: 0 }),
  ];
  const eearnRate = (apr: number | null) => ({ coinType: EEARN, baseCoinType: USDC, rate: 1.05, apr, aprFromMs: null, aprToMs: null });
  const emberVault = { provider: 'ember', vaultId: '0xvault', name: 'Ember Earn', depositCoinType: USDC, shareCoinType: EEARN, assets: 0 } as NonNullable<Snapshot['vaults']>[number];

  it('lists each Suilend and Current side market as an app of its own, named by its market and linked to its app', () => {
    const rates = toSiteRates(
      snapshot([
        reserve({ protocol: 'suilend', marketLabel: 'MAIN_POOL', marketId: '0xmain' }),
        reserve({ protocol: 'suilend', marketLabel: 'EMBER_MARKET', marketId: '0xember' }),
        reserve({ protocol: 'current', marketLabel: 'MainMarket', marketId: '0xcmain' }),
        reserve({ protocol: 'current', marketLabel: 'Market01', marketId: '0xc01' }),
        reserve({ protocol: 'current', marketLabel: 'MatrixGoldMarket', marketId: '0xgold' }),
        // The same $250k floor and trusted prices as everywhere.
        reserve({ protocol: 'current', marketLabel: 'EmberMarket', marketId: '0xcember', supplied: 200_000 }),
        reserve({ protocol: 'current', marketLabel: 'EthenaMarket', marketId: '0xethena', priceTrusted: false }),
      ]),
    );
    const usdc = rates.coins.find((coin) => coin.symbol === 'USDC')!;
    expect(usdc.offers.map((offer) => offer.protocol).sort()).toEqual(['current', 'current-market01', 'current-matrix-gold', 'suilend', 'suilend-ember']);
    expect(rates.markets).toEqual({
      'suilend-ember': { name: 'Suilend · Ember', app: 'suilend', backing: ['USDC'] },
      'current-market01': { name: 'Current · sUSN', app: 'current', backing: ['USDC'] },
      'current-matrix-gold': { name: 'Current · Matrix Gold', app: 'current', backing: ['USDC'] },
    });
  });

  it("counts an Ember share's growth as its own and loops it against USDC inside its market", () => {
    const file = coinsOf({ ...snapshot(emberMarket()), tokenRates: [eearnRate(0.0964)], vaults: [emberVault] });
    const rates = toSiteRates(file);
    expect(rates.legs.find((leg) => leg.symbol === 'eEARN')).toMatchObject({ protocol: 'suilend-ember', kind: 'yield-dollar', tokenApr: 0.0964, priceByOperator: true });
    const eearn = rates.coins.find((coin) => coin.symbol === 'eEARN')!;
    expect(eearn).toMatchObject({ kind: 'yield-dollar', priceByOperator: true });
    expect(eearn.offers).toEqual([
      expect.objectContaining({ protocol: 'suilend-ember', interestApr: 0, rewardApr: 0.005, tokenApr: 0.0964, totalApr: 0.005 + 0.0964 }),
    ]);

    const loops = strategiesFor(EEARN, rates, 1).filter((strategy) => strategy.kind === 'loop');
    expect(loops.map((loop) => loop.id)).toEqual(['loop:suilend-ember.eEARN:suilend-ember.USDC']);
    expect(loops[0]!.risks[0]!.borrowShare).toBeCloseTo(0.85 * 0.98, 9);
    // Its own growth earns on every round: well above holding it in the market.
    expect(loops[0]!.netApr).toBeGreaterThan(0.2);
    // Never a position across two markets of one app.
    expect(strategiesFor(EEARN, rates, 1).every((strategy) => strategy.risks.every((risk) => risk.protocol === 'suilend-ember'))).toBe(true);

    // Without a measured growth the share is no dollar for loops: its debt would look free of it.
    const unmeasured = toSiteRates({ ...file, tokenRates: [eearnRate(null)] });
    expect(unmeasured.legs.find((leg) => leg.symbol === 'eEARN')!.tokenApr).toBeUndefined();
    expect(strategiesFor(EEARN, unmeasured, 1).filter((strategy) => strategy.kind !== 'deposit')).toEqual([]);
  });

  it("keeps an Ember share a dollar of unknown growth when its rate could not be read, never one that grows by 0", () => {
    const rates = toSiteRates(coinsOf({ ...snapshot(emberMarket()), tokenRates: [], vaults: [emberVault] }));
    const leg = rates.legs.find((candidate) => candidate.symbol === 'eEARN')!;
    expect(leg).toMatchObject({ kind: 'yield-dollar', priceByOperator: true });
    expect(leg.tokenApr).toBeUndefined();
    // The market's own rewards, without a growth nobody measured.
    expect(rates.coins.find((coin) => coin.symbol === 'eEARN')!.offers).toEqual([expect.objectContaining({ rewardApr: 0.005, totalApr: 0.005 })]);
    expect(rates.coins.find((coin) => coin.symbol === 'eEARN')!.offers[0]!.tokenApr).toBeUndefined();
    // No strategy counts its growth as 0.
    expect(strategiesFor(EEARN, rates, 1).filter((strategy) => strategy.kind !== 'deposit')).toEqual([]);
  });

  it("shows a dollar token's deposits with its and a staking token's deposits with its price growth as a part of their own", () => {
    const HASUI = '0xbde4::hasui::HASUI';
    const file = coinsOf(
      snapshot([
        reserve({ coinType: USDY, priceUsd: 1.155, supplyApr: 0.015, supplyRewardApr: 0 }),
        reserve({ protocol: 'scallop', coinType: HASUI, supplyApr: 0.01, supplyRewardApr: 0 }),
      ]),
    );
    file.coins[HASUI] = { symbol: 'haSUI', name: 'haSUI', decimals: 9, iconUrl: null };
    file.tokenRates = [
      { coinType: USDY, baseCoinType: 'USD', rate: 1.155, apr: 0.0409, aprFromMs: null, aprToMs: null },
      { coinType: HASUI, baseCoinType: SUI, rate: 1.05, apr: 0.025, aprFromMs: null, aprToMs: null },
    ];
    const rates = toSiteRates(file);
    expect(rates.coins.find((coin) => coin.symbol === 'USDY')!.offers[0]).toMatchObject({ interestApr: 0.015, rewardApr: 0, tokenApr: 0.0409, totalApr: 0.015 + 0.0409 });
    expect(rates.coins.find((coin) => coin.symbol === 'haSUI')!.offers[0]).toMatchObject({ interestApr: 0.01, tokenApr: 0.025, totalApr: 0.01 + 0.025 });
    // Unmeasured, the offer is the app's rate alone.
    file.tokenRates = [];
    expect(toSiteRates(file).coins.find((coin) => coin.symbol === 'USDY')!.offers[0]).toMatchObject({ totalApr: 0.015 });
  });

  it("keeps a slow dollar token whose stored price is days old while it agrees with the token's own rate", () => {
    const listed = (ageDays: number, priceUsd: number, coinType = USDY, protocol: 'current' | 'suilend' = 'current') => {
      const rate = 1.155;
      const file = coinsOf(snapshot([reserve({ protocol, coinType, priceUsd, priceTrusted: false })]));
      file.reserves[0]!.priceUpdatedAtMs = file.takenAtMs - ageDays * 86_400_000;
      // The growth itself need not be measured: the history reads its days without it.
      file.tokenRates = [{ coinType: USDY, baseCoinType: 'USD', rate, apr: null, aprFromMs: null, aprToMs: null }];
      return toSiteRates(file).legs.length;
    };
    expect(listed(2, 1.154)).toBe(1);
    expect(listed(8, 1.154)).toBe(0);
    expect(listed(2, 1.1)).toBe(0);
    expect(listed(2, 1, USDC)).toBe(0);
    // Only Current leaves a price for days: another app's is untrusted for a reason.
    expect(listed(2, 1.154, USDY, 'suilend')).toBe(0);
  });

  it('offers no deposit where the app pays nothing, but keeps the coin as a loop leg', () => {
    const rates = toSiteRates(
      coinsOf(
        snapshot([
          reserve({ protocol: 'fluid', marketLabel: 'Liquidity', coinType: HBTC, supplyApr: 0, supplyRewardApr: 0 }),
          // Shown as 0.00%: as good as nothing.
          reserve({ protocol: 'navi', coinType: HBTC, supplyApr: 0.00003, supplyRewardApr: 0 }),
          reserve({ protocol: 'suilend', marketLabel: 'MAIN_POOL', coinType: HBTC, supplyApr: 0.0018, supplyRewardApr: 0 }),
          // Bonus rewards alone are a reason to deposit.
          reserve({ protocol: 'scallop', coinType: HBTC, supplyApr: 0, supplyRewardApr: 0.01 }),
        ]),
      ),
    );
    expect(rates.coins.find((coin) => coin.symbol === 'hBTC')!.offers.map((offer) => offer.protocol)).toEqual(['scallop', 'suilend']);
    expect(rates.legs.map((leg) => leg.protocol)).toEqual(['fluid', 'navi', 'suilend', 'scallop']);
  });
});
