import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { SiteRates, SiteVault } from '../src/site/types.ts';
import { VAULT_MAP_NAMED_MAX, nearestLogStep, vaultGroups, vaultMapView } from '../site/src/core/views/vaults.ts';
import { VAULT_MAP_WORDS, vaultMapKey, vaultMapPoints } from '../site/src/ui/vaults/mapData.ts';
import { markBox, overlaps, placeCaptions, placeNames, twoLines, type Box } from '../site/src/viz/YieldMap.layout.ts';

const rates = JSON.parse(readFileSync(resolve(__dirname, '../site/public/rates.json'), 'utf8')) as SiteRates;
const base = rates.vaults![0]!;
const FROM = Date.UTC(2026, 10, 10);
const TO = Date.UTC(2026, 11, 10);

function vault(id: string, symbol: string, name: string, assetsUsd: number, apr: number | null, window: [number, number] | null = [FROM, TO]): SiteVault {
  return { ...base, id, symbol, coinType: `0x${id}::c::${symbol}`, name, assetsUsd, apr, aprFromMs: window?.[0] ?? null, aprToMs: window?.[1] ?? null };
}

const mapOf = (vaults: SiteVault[]) => vaultMapView(vaultGroups({ ...rates, vaults }, TO));

/** The 10 Dec 2026 vaults in short: three coins, the best rate in a small USDC vault. */
const DEC_10 = [
  vault('a1', 'USDC', 'Ember Earn', 9_931_014, 0.0964),
  vault('a2', 'USDC', 'R25 rcUSD Vault', 8_496_695, 0.0799),
  vault('a3', 'USDC', 'Bitwise Premium+', 7_200_934, 0.1065),
  vault('a4', 'USDC', 'Haedal USDC', 1_923_763, 0.0612),
  vault('a5', 'USDC', 'Gamma USDC', 745_434, 0.1183),
  vault('a6', 'USDC', 'Ember Basis', 261_998, 0.067),
  vault('b1', 'SUI', 'Ember SUI', 2_324_616, 0.0501),
  vault('b2', 'SUI', 'Haedal SUI', 1_221_059, 0.0237),
  vault('b3', 'SUI', 'NAVI SUI vault', 343_715, 0.0154),
  vault('c1', 'USDB', 'Bucket savings (sUSDB)', 1_123_322, 0.0295),
  vault('x1', 'USDC', 'Not measured', 500_000, null),
];

describe('the vaults map: where it is split', () => {
  it('rounds the median size to the nearest step of the log scale and the median rate to a whole percent', () => {
    expect(nearestLogStep(1_600_000)).toBe(1_000_000);
    expect(nearestLogStep(2_200_000)).toBe(3_000_000);
    expect(nearestLogStep(7_000_000)).toBe(10_000_000);
    expect(nearestLogStep(400_000)).toBe(300_000);
    const map = mapOf(DEC_10);
    // Sizes: median of ten is (1.22M + 1.92M) / 2 = 1.57M → $1M; rates: (6.12% + 6.70%) / 2 = 6.41% → 6%.
    expect(map.splitUsd).toBe(1_000_000);
    expect(map.splitApr).toBeCloseTo(0.06, 12);
  });

  it('leaves the vaults without a measured growth off the map and names them', () => {
    const map = mapOf(DEC_10);
    expect(map.plotted.map(({ vault }) => vault.id)).not.toContain('x1');
    expect(map.unmeasured).toEqual(['Not measured']);
  });
});

describe('the vaults map: which vaults are named', () => {
  it('names the best rate, then each coin’s largest and best, without repeats', () => {
    // Best overall: Gamma USDC; USDC: Ember Earn (largest), Gamma (best, already named);
    // SUI: Ember SUI (largest and best); USDB: Bucket.
    expect(mapOf(DEC_10).named).toEqual(['a5', 'a1', 'b1', 'c1']);
  });

  it(`names at most ${VAULT_MAP_NAMED_MAX}`, () => {
    const many = ['A', 'B', 'C', 'D', 'E'].flatMap((coin, i) => [
      vault(`${coin}1`, coin, `${coin} big`, 5_000_000 - i, 0.02),
      vault(`${coin}2`, coin, `${coin} best`, 100_000, 0.05 + i / 100),
    ]);
    const named = mapOf(many).named;
    expect(named).toHaveLength(VAULT_MAP_NAMED_MAX);
    expect(named[0]).toBe('E2');
  });
});

describe('the vaults map: its sentence', () => {
  it('says whether the two biggest pay well and where the best rate is, dated by the window', () => {
    expect(mapOf(DEC_10).sentence).toBe(
      'From 10 Nov to 10 Dec 2026, the two biggest vaults, Ember Earn ($9.9M) and R25 rcUSD Vault ($8.5M), are also among the better payers, at 9.64% and 7.99% a year. The best rate on the map, 11.83% a year, is Gamma USDC, which holds $745K.',
    );
  });

  it('tells the two biggest apart when one pays less, and says so when the biggest also pays best', () => {
    const vaults = [
      vault('a', 'USDC', 'Big Best', 9_000_000, 0.12),
      vault('b', 'USDC', 'Big Less', 8_000_000, 0.01),
      vault('c', 'USDC', 'Small', 100_000, 0.07),
      vault('d', 'USDC', 'Smaller', 90_000, 0.03),
    ];
    expect(mapOf(vaults).sentence).toBe(
      'From 10 Nov to 10 Dec 2026, of the two biggest vaults, Big Best ($9.0M) is among the better payers at 12.00% a year; Big Less ($8.0M) pays less, 1.00%. Big Best also pays the best rate on the map.',
    );
  });

  it('dates by the latest end when the windows differ, and stays true with one vault or none', () => {
    const vaults = [
      vault('a', 'USDC', 'One', 2_000_000, 0.015, [FROM, TO]),
      vault('b', 'USDC', 'Two', 1_000_000, 0.01, [FROM, Date.UTC(2026, 11, 9)]),
      vault('c', 'USDC', 'Three', 100_000, 0.09, [FROM, TO]),
    ];
    expect(mapOf(vaults).sentence).toMatch(/^In the month to 10 Dec 2026, the two biggest vaults, One \(\$2\.0M\) and Two \(\$1\.0M\), pay less than most/);
    expect(mapOf([vault('a', 'USDC', 'Only', 2_000_000, 0.05)]).sentence).toBe(
      'From 10 Nov to 10 Dec 2026, the only vault on the map, Only, earned 5.00% a year and holds $2.0M.',
    );
    expect(mapOf([vault('a', 'USDC', 'Only', 2_000_000, 0.05, null)]).sentence).toMatch(/^Over the last month, /);
    expect(mapOf([]).sentence).toBe('');
  });

  it('prints no broken figure on the build’s rates', () => {
    const map = vaultMapView(vaultGroups(rates, rates.updatedAtMs));
    expect(map.sentence).not.toMatch(/NaN|undefined|null|Infinity/);
    expect(map.named.length).toBeGreaterThan(0);
    expect(map.named.length).toBeLessThanOrEqual(VAULT_MAP_NAMED_MAX);
  });
});

describe('the vaults map: four inks', () => {
  const coins = (symbols: string[]) => vaultGroups({ ...rates, vaults: symbols.map((symbol, i) => vault(`v${i}`, symbol, symbol, 1_000_000 * (symbols.length - i), 0.05)) }, TO);

  it('keys each coin by its own ink while there are four or fewer', () => {
    const groups = coins(['USDC', 'SUI', 'wBTC', 'WAL']);
    expect(vaultMapKey(groups)).toEqual(groups.map((group) => group.heading));
  });

  it('gives the fourth ink to every coin past the third, and says so in the key', () => {
    const groups = coins(['USDC', 'SUI', 'wBTC', 'WAL', 'DEEP']);
    expect(vaultMapKey(groups)).toEqual([...groups.slice(0, 3).map((group) => group.heading), VAULT_MAP_WORDS.otherCoins]);
    expect(vaultMapPoints(vaultMapView(groups)).map((point) => point.group).sort()).toEqual([0, 1, 2, 3, 3]);
  });
});

describe('the vaults map: captions and names never sit on a mark or on each other', () => {
  const plot: Box = { x0: 44, y0: 30, x1: 378, y1: 282 };
  const captions = { tl: 'small but paying well', tr: 'big and paying well', bl: 'small, paying less', br: 'big, paying less' };

  it('breaks a caption after its comma, or at the space nearest its middle', () => {
    expect(twoLines('small but paying well')).toEqual(['small but', 'paying well']);
    expect(twoLines('big, paying less')).toEqual(['big,', 'paying less']);
    expect(twoLines('word')).toEqual(['word']);
  });

  it('puts each caption in its own quarter, the outer corner first, large when there is room', () => {
    const placed = placeCaptions(captions, { x: 211, y: 156 }, plot, [], [18, 16]);
    expect(placed.map((caption) => caption.corner).sort()).toEqual(['bl', 'br', 'tl', 'tr']);
    const tr = placed.find((caption) => caption.corner === 'tr')!;
    expect(tr.anchor).toBe('end');
    expect(tr.size).toBe(18);
    expect(tr.box.y0).toBe(plot.y0 + 6);
    for (const caption of placed) for (const other of placed) if (caption !== other) expect(overlaps(caption.box, other.box)).toBe(false);
  });

  it('moves a caption off a mark, to two lines or a smaller size, or leaves it out', () => {
    const marks = [markBox(360, 45, 3), markBox(230, 45, 3), markBox(360, 140, 3), markBox(230, 140, 3)];
    const placed = placeCaptions(captions, { x: 211, y: 156 }, plot, marks, [18, 16]);
    for (const caption of placed) for (const mark of marks) expect(overlaps(caption.box, mark)).toBe(false);
    // A quarter filled with marks gets no caption.
    const full: Box[] = [];
    for (let x = 211; x < 378; x += 12) for (let y = 30; y < 156; y += 12) full.push(markBox(x, y, 3));
    expect(placeCaptions(captions, { x: 211, y: 156 }, plot, full, [18, 16]).map((caption) => caption.corner)).not.toContain('tr');
  });

  it('places names in the given order, clear of marks, captions and each other', () => {
    const marks = [
      { key: 'a', label: 'Gamma USDC 11.83%', cx: 180, cy: 60 },
      { key: 'b', label: 'Ember Atomic 11.79%', cx: 182, cy: 61 },
      { key: 'c', label: 'Ember Earn 9.64%', cx: 370, cy: 90 },
    ];
    const caption: Box = { x0: 50, y0: 36, x1: 140, y1: 70 };
    const names = placeNames(marks, plot, [...marks.map((mark) => markBox(mark.cx, mark.cy)), caption]);
    const boxes = [...names.values()].filter((name) => name !== null).map((name) => name!.box);
    expect(names.get('a')).not.toBeNull();
    for (const box of boxes) {
      expect(overlaps(box, caption)).toBe(false);
      for (const mark of marks) expect(overlaps(box, markBox(mark.cx, mark.cy))).toBe(false);
      for (const other of boxes) if (other !== box) expect(overlaps(box, other)).toBe(false);
    }
    // Ember Earn sits by the right edge: its name goes to the left.
    expect(names.get('c')?.anchor).toBe('end');
  });
});
