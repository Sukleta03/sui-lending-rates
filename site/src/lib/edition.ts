import type { SiteHistory, SiteRates } from '../core/backend.ts';
import { dataOf } from '../core/data/same-data.ts';
import { GROUPS, historyOf, shownGroups, soloCoinOf, type Group } from '../core/data/strategy.ts';
import { loopRow, type LoopRow } from '../core/views/loop-table.ts';
import { depositId, depositSeries } from './charts.ts';

/**
 * What the edition derives from the view models and core's own functions: the edition line, the
 * loops behind each family's figure, the ticker's lines and each family's history. Nothing here
 * invents a number: every figure is a core function applied to rates.json or history.json.
 */

// ---------- the edition line ----------

const DATE = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const TIME = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'UTC' });

/** "Thursday 10 December 2026", the day of the rates in UTC. */
export function editionDate(atMs: number): string {
  const part = (type: Intl.DateTimeFormatPartTypes) => DATE.formatToParts(new Date(atMs)).find((p) => p.type === type)?.value ?? '';
  return `${part('weekday')} ${part('day')} ${part('month')} ${part('year')}`;
}

/** "17:01", the time of the rates in UTC. */
export function editionTime(atMs: number): string {
  return TIME.format(new Date(atMs));
}

// ---------- the loops behind the families ----------

/** The loop behind a family's figure: its best loop at the highest leverage, as a table row. */
export interface FamilyLead {
  groupId: Group['id'];
  loopId: string;
  row: LoopRow;
}

/** Each shown family's best loop, by family id. */
export function familyLeads(rates: SiteRates): Map<Group['id'], FamilyLead> {
  const leads = new Map<Group['id'], FamilyLead>();
  for (const summary of shownGroups(rates)) {
    const best = summary.best;
    if (best) leads.set(summary.group.id, { groupId: summary.group.id, loopId: best.id, row: loopRow(best, rates) });
  }
  return leads;
}

/** One family's part of the ticker tape: its best loops, best first. */
export interface TickerFamily {
  group: Group;
  rows: LoopRow[];
}

/** The tape: the top `perFamily` loops of every shown family, families in the order of the blocks. */
export function tickerFamilies(rates: SiteRates, perFamily = 3): TickerFamily[] {
  return shownGroups(rates).map((summary) => ({
    group: summary.group,
    rows: summary.loops.slice(0, perFamily).map((loop) => loopRow(loop, rates)),
  }));
}

// ---------- history ----------

/** A day of a series: [time, APR as a fraction]. Kept small for the island props. */
export type SeriesPoint = [atMs: number, apr: number];

/** The daily APR of one family's best loop, worked out by core's `historyOf` at the highest leverage; a family of one coin has its best deposit's. */
export interface FamilySeries {
  /** The loop's id, or the deposit's (`depositId`). */
  loopId: string;
  points: SeriesPoint[];
}

/** The stories chart the last 90 days: a page carries a few days more than that, no more. */
const CHART_BUILD_DAYS = 95;

/** A family's series as a page carries it from the build. */
export function builtFamilySeries(series: FamilySeries): FamilySeries {
  return { loopId: series.loopId, points: series.points.slice(-CHART_BUILD_DAYS) };
}

/** The series worked out for each history file and rates file (keyed as `loopsOf`: by `dataOf(rates)`). */
const seriesBy = new WeakMap<SiteHistory, WeakMap<SiteRates, Map<Group['id'], FamilySeries | null>>>();

/** One family's series from `history`; null when the family has no block. Worked out once per file. */
export function familySeriesOf(rates: SiteRates, history: SiteHistory, groupId: Group['id']): FamilySeries | null {
  const data = dataOf(rates);
  let byData = seriesBy.get(history);
  if (byData === undefined) seriesBy.set(history, (byData = new WeakMap()));
  let byGroup = byData.get(data);
  if (byGroup === undefined) byData.set(data, (byGroup = new Map()));
  let found = byGroup.get(groupId);
  if (found === undefined) {
    const lead = familyLeads(data).get(groupId);
    found = lead
      ? { loopId: lead.loopId, points: historyOf(lead.loopId, data, history, 1).map((point): SeriesPoint => [point.atMs, Math.round(point.netApr * 1e6) / 1e6]) }
      : null;
    byGroup.set(groupId, found);
  }
  return found;
}

/** Every shown family's series from `history` (history.json), by family id. */
export function familySeries(rates: SiteRates, history: SiteHistory): Record<string, FamilySeries> {
  const out: Record<string, FamilySeries> = {};
  for (const groupId of familyLeads(rates).keys()) out[groupId] = familySeriesOf(rates, history, groupId)!;
  return out;
}

/** The daily APR of the best plain deposit of every family of one coin, by family id. */
export function soloSeries(rates: SiteRates, history: SiteHistory): Record<string, FamilySeries> {
  const out: Record<string, FamilySeries> = {};
  for (const group of GROUPS) {
    const solo = soloCoinOf(group, rates);
    if (solo !== null) out[group.id] = { loopId: depositId(solo.protocol, solo.symbol), points: depositSeries(rates, history, solo.protocol, solo.symbol, CHART_BUILD_DAYS) };
  }
  return out;
}
