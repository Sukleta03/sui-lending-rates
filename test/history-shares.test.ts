import { describe, expect, it } from 'vitest';
import { assembleHistory, dayTokens, type DayRead } from '../src/history/legs.ts';

const DAY = 86_400_000;
const VSUI = '0xc::cert::CERT';
const PPLUS = '0xf::pplus::PPLUS';
const VAULT = '0xvault';
const LEG = `suilend-bitwise|${PPLUS}`;
const share = { coinType: PPLUS, windowEpochs: 30, stateIds: [VAULT] };
/** The share price grows by 0.0003 a day from day 0; a market lists the share from day `LISTED` on. */
const LISTED = 40;
const rateOn = (epoch: number) => 1 + 0.0003 * epoch;

/** Day `epoch` as `readDay` gives it, with the vault the site shows passed or not. */
function readOn(epoch: number, shownVaults: string[]): DayRead {
  const listed = new Set(epoch >= LISTED ? [PPLUS] : []);
  const legs = new Map<string, [number, number, number, number]>(epoch >= LISTED ? [[LEG, [0.01, 0, 0.05, 0]]] : []);
  const rates = [
    { coinType: VSUI, rate: 1.07 },
    { coinType: PPLUS, rate: rateOn(epoch) },
  ];
  return {
    end: { epoch, checkpoint: epoch * 10, atMs: epoch * DAY },
    legs,
    ...dayTokens(rates, [share], listed, shownVaults),
    vaultRates: new Map([[VAULT, Number(rateOn(epoch).toPrecision(8))]]),
    problems: [],
  };
}

const epochs = Array.from({ length: 80 }, (_, i) => i);
const all = new Set(epochs);
const counted = new Set([PPLUS]);
const firstRow = (rows: ReadonlyArray<unknown>) => rows.findIndex((row) => row !== null);

describe('history of a vault share listed later', () => {
  it("keeps the share's rate on days no market lists it when the site shows its vault", () => {
    const { tokenRates, tokenWindows } = dayTokens([{ coinType: PPLUS, rate: 1.02 }], [share], new Set(), [VAULT]);
    expect(Object.fromEntries(tokenRates)).toEqual({ [PPLUS]: 1.02 });
    expect(Object.fromEntries(tokenWindows)).toEqual({ [PPLUS]: 30 });
    // A share of a vault the site does not show stays out of the file until a market lists it.
    expect(dayTokens([{ coinType: PPLUS, rate: 1.02 }], [share], new Set(), ['0xother']).tokenRates.size).toBe(0);
  });

  it('has growth from the first listed day when the rates go back 40 days before it', () => {
    const history = assembleHistory(null, epochs.map((e) => readOn(e, [VAULT])), all, 0, new Map(), counted);
    const rows = history.legs[LEG]!;
    expect(firstRow(rows)).toBe(LISTED);
    expect(rows[LISTED]![4]).toBeCloseTo((rateOn(LISTED) / rateOn(LISTED - 30) - 1) * (365 / 30), 5);
    expect(history.tokenRates[PPLUS]!.every((rate) => rate !== null)).toBe(true);
  });

  it('fills days written without the share from its share prices, given the vault of each share', () => {
    const old = epochs.filter((e) => e < LISTED);
    const fresh = epochs.filter((e) => e >= LISTED).map((e) => readOn(e, [VAULT]));
    // Written before the share was kept on unlisted days: it is missing from days 0 to 39.
    const before = assembleHistory(null, old.map((e) => readOn(e, [])), new Set(old), 0);
    expect(before.tokenRates[PPLUS]).toBeUndefined();
    expect(before.vaultRates![VAULT]).toHaveLength(LISTED);
    // Without the shares the first window starts on the first listed day: growth from day 70.
    expect(firstRow(assembleHistory(before, fresh, all, 1, new Map(), counted).legs[LEG]!)).toBe(LISTED + 30);
    // With them the written days give the window: growth from the first listed day.
    const rebuilt = assembleHistory(before, fresh, all, 1, new Map(), counted, [share]);
    expect(firstRow(rebuilt.legs[LEG]!)).toBe(LISTED);
    expect(rebuilt.legs[LEG]![LISTED]![4]).toBeCloseTo((rateOn(LISTED) / rateOn(LISTED - 30) - 1) * (365 / 30), 5);
    // The rates read stay as read; only the missing days come from the share price.
    expect(rebuilt.tokenRates[PPLUS]!.slice(LISTED)).toEqual(epochs.slice(LISTED).map(rateOn));
    expect(rebuilt.tokenRates[PPLUS]![0]).toBe(Number(rateOn(0).toPrecision(8)));
    expect(rebuilt.tokenWindows).toEqual({ [PPLUS]: 30 });
  });

  it('leaves a day without a rate where the vault had no share price', () => {
    const days = epochs.map((e) => ({ ...readOn(e, []), vaultRates: new Map([[VAULT, e < 5 ? 0 : Number(rateOn(e).toPrecision(8))]]) }));
    const rebuilt = assembleHistory(null, days, all, 0, new Map(), counted, [share]);
    expect(firstRow(rebuilt.tokenRates[PPLUS]!)).toBe(5);
  });
});

describe('history of a share whose price is posted', () => {
  // Posted on days 0, 4, 7, 11, 14, … (Tuesdays and Fridays), each post holding the growth up to it.
  const postOf = (epoch: number) => Math.floor(epoch / 7) * 7 + (epoch % 7 >= 4 ? 4 : 0);
  const posted = { ...share, posted: true as const };
  const days = epochs.map((e): DayRead => ({
    ...readOn(e, [VAULT]),
    tokenRates: new Map([[PPLUS, rateOn(postOf(e))]]),
    vaultRates: new Map([[VAULT, rateOn(postOf(e))]]),
    vaultTimes: new Map([[VAULT, postOf(e) * DAY + 1]]),
  }));

  it('grows from post to post, the same on every day of the week', () => {
    const rows = assembleHistory(null, days, all, 0, new Map(), counted, [posted]).legs[LEG]!;
    for (let e = LISTED; e < epochs.length; e++) expect(rows[e]![4]).toBeCloseTo((0.0003 * 365) / rateOn(postOf(e - 30)), 5);
  });

  it('keeps the times in the file, and measures by the days while they are missing', () => {
    const file = assembleHistory(null, days, all, 0, new Map(), counted, [posted]);
    expect(file.vaultTimes![VAULT]![5]).toBe(4 * DAY + 1);
    const again = assembleHistory(file, [], all, 0, new Map(), counted, [posted]);
    // A run that read no vault still knows from the file which prices are posted.
    expect(assembleHistory(file, [], all, 0, new Map(), counted, []).legs[LEG]).toEqual(again.legs[LEG]);
    expect(again.legs).toEqual(file.legs);
    const { vaultTimes: _, ...old } = file;
    const row = assembleHistory(old, [], all, 0, new Map(), counted, [posted]).legs[LEG]![62]!;
    expect(row[4]).toBeCloseTo((rateOn(60) / rateOn(32) - 1) * (365 / 30), 5);
  });
});
