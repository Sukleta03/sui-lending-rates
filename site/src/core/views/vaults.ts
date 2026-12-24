import { useEffect, useMemo, useState } from 'react';
import { vaultGrowthOf, exitFeeText, shortUsd, SMALLEST_SHOWN_APR, TODAY_GAP_APR, upToUsd, type SiteHistory, type SiteRates, type SiteVault } from '../backend.ts';
import { vaultFactsOf } from '../data/vault-facts.ts';
import { appHrefOf, appOf, NEUTRAL_APP_COLOR, VAULT_APPS, vaultUrlOf } from '../data/apps.ts';
import { coinHrefOf } from '../data/coins.ts';
import { untilText } from '../data/ends.ts';
import { percent, type DatedText, dayText, DAY_MS } from '../data/format.ts';
import { partsAddingUp } from '../data/parts.ts';
import { seriesChart, type HistoryChartView } from '../data/series-chart.ts';
import { useRatesData } from '../data/store.ts';
import { withSite } from '../data/seo.ts';

/**
 * The vaults page (/vaults): every vault the site shows, grouped by the coin it takes, with its
 * share price's growth, who sets that price, how withdrawals work and where the money goes.
 * Words, numbers and rules only, no markup.
 */

// ---------- page copy ----------

/** The page's head tags. */
export const VAULTS_PAGE = {
  /** The document title. */
  title: withSite('Sui yield vaults compared: Ember, Haedal, NAVI'),
  /** The meta description. */
  description:
    'Ember, Haedal, NAVI, Volo, Bucket and Current vaults on Sui: what each pays, who sets its price or rate, how withdrawals work and what can go wrong.',
  /** True: search engines may list the page (every date on it carries its year). */
  index: true,
  /** The page heading. */
  heading: 'Vaults',
  /** The paragraph under the heading: what a vault is and what its rate means. Factual, keep it. */
  lead: 'A vault takes your coins and someone else decides where they go. You hold a share whose price grows with what the vault earns. The rate on each card is how much that price grew over the last month, as a yearly figure: what it earned, not what it promises. The line under it is the share price day by day over the last six months, so you can see whether it grows evenly. A vault that pays interest set by its manager says so on its card. Vaults are kept apart from lending rates because the facts differ: who sets the share price, and how you get your coins back.',
} as const;

/** Shown instead of the vaults when the rates carry none. */
export const VAULTS_EMPTY = 'No vault data yet.';

/** The labels of a vault card's facts, in the order the card lists them. */
export const VAULT_FACT_LABELS = {
  /** The dollars in the vault. */
  holds: 'Holds',
  /** Who or what sets the share price. */
  priceSource: 'Share price from',
  /** Who sets the rate, for a vault that pays interest and has no share price. */
  rateSource: 'Rate set by',
  /** When the share price last changed. */
  priceMoved: 'Price last moved',
  /** How withdrawals work, with fees and the queue. */
  withdrawals: 'Withdrawals',
  /** Whom the provider's terms exclude; listed only when known. */
  notFor: 'Not offered to',
  /** Who runs the vault, where that is not the provider alone. */
  manager: 'Run by',
  /** How much the vault still takes. */
  room: 'Room for deposits',
  /** The part of the earnings the vault keeps; listed only when known. */
  fee: 'Fee on earnings',
  /** Said in its place where the size of the fees is not read. */
  managerFees: 'Manager fees',
} as const;

/** What stands before each note after a fact's value: "3 Dec · not moved for 7 days". */
export const VAULT_NOTE_SEPARATOR = ' · ';

/** The line above a vault's allocations. */
export const ALLOCATIONS_LABEL = 'Where the deposits are';

/** A share price that has not moved for this many whole days or more is pointed out. */
export const VAULT_STILL_DAYS = 7;

/** Names of places a vault lends to that are not apps on this site. */
export const VAULT_PLACES: Record<string, string> = {
  idle: 'Not lent (idle)',
  drawn: 'Drawn by the manager',
  cetus: 'Cetus',
  alphalend: 'AlphaLend',
  'navi-prime': 'NAVI isolated markets',
};

/** What can leave a vault now is said when it is less than this share of what it holds. */
const AVAILABLE_SHOWN_BELOW = 0.95;
/** An exit fee is described as "a fee on withdrawals now" when the fee-free part is below this many dollars. */
export const EXIT_FREE_SHOWN_FROM_USD = 1_000;

/** The dollars of a withdrawal queue are named only from this many dollars up. */
export const QUEUE_USD_SHOWN_FROM = 1_000;

/** The window a growth was measured over: "from 10 Nov to 10 Dec 2026", the first year only when it differs. */
export function vaultWindowText(fromMs: number, toMs: number): string {
  const sameYear = new Date(fromMs).getUTCFullYear() === new Date(toMs).getUTCFullYear();
  return `from ${dayText(fromMs, !sameYear)} to ${dayText(toMs, true)}`;
}

/** A share of 1 in percent: "70%", "5.4%", "0.3%": whole percents from ten up. */
export function shareText(share: number): string {
  return `${(share * 100).toFixed(share >= 0.1 ? 0 : 1)}%`;
}

// ---------- views ----------

/** One place a vault's deposits are. */
export interface AllocationView {
  /** The place's id: an app id, `idle`, or the vault's own name for an app the site does not list. */
  app: string;
  /** The place's name: "Suilend", "Not lent (idle)", "Cetus". */
  name: string;
  /** The app's profile page ("/apps/suilend"); null for a place that is not an app on this site. */
  href: string | null;
  /** The app's colour in diagrams; null for `idle`, which is drawn in the neutral line colour. */
  color: string | null;
  /** The part of the deposits there, a fraction of 1 (the width of its part of the bar). */
  share: number;
  /** The part in percent: "70%", "5.4%". */
  shareText: string;
  /** The part the vault aims at, a fraction of 1 (not shown). */
  target: number;
  /**
   * True for a NAVI Prime market: told about on NAVI's page, and drawn in a secondary tone beside
   * NAVI's own (grey beside NAVI's blue).
   */
  secondary: boolean;
}

/** One fact of a vault card: a label, its value and short notes after it. */
export interface VaultFactView {
  /** Which fact it is. */
  key: keyof typeof VAULT_FACT_LABELS;
  /** The label: "Holds". */
  label: string;
  /** The value: "$9.9M", "Paused", "On request; the operator pays it out". */
  value: string;
  /** Notes after the value, each shown small after `VAULT_NOTE_SEPARATOR`: "not moved for 9 days", "3 waiting, $12K". */
  notes: string[];
  /** The value and its notes as one text, joined with `VAULT_NOTE_SEPARATOR`. */
  text: string;
  /** True where the value is set in tabular numbers. */
  numeric: boolean;
}

/** A vault card. */
export interface VaultCardView {
  /** The vault's object id. */
  id: string;
  /** The provider's id. */
  provider: SiteVault['provider'];
  /** The provider's name: "Ember". */
  providerName: string;
  /** The provider's profile on this site: "/apps/ember", "/apps/navi-vaults"; null for a provider without one. */
  providerHref: string | null;
  /** The id of the profile whose rating covers the vault; null for Current's, whose profile rates its lending markets. */
  ratedBy: string | null;
  /** The vault's name: "Ember Earn". */
  name: string;
  /** The coin it takes. */
  symbol: string;
  /** What the money goes into; null for a vault nobody has read up on. */
  aboutText: string | null;
  /** What can go wrong with it, in plain words. */
  riskText: string;
  /** Yearly growth of the share price over its window, a fraction per year; null when not measured. */
  apr: number | null;
  /** The growth in percent with two decimals and the % sign, "9.64%", or "—" when not measured. */
  aprText: string;
  /** Start of the window the growth was measured over, ms; null when not known. */
  aprFromMs: number | null;
  /** End of that window, ms; null when not known. */
  aprToMs: number | null;
  /** " from 10 Nov to 10 Dec 2026" with its leading space, or "" when the window is not known. */
  windowText: string;
  /** True for a vault that pays interest its manager sets: `apr` is what it pays now, not measured growth. */
  paysInterest: boolean;
  /** Beside the rate: "a year, from 10 Nov to 10 Dec 2026", "a year: 6.19% interest + 2.85% bonus until 3 Jan 2027; 12.68% today", or why there is no rate. */
  rateLine: string;
  /** The line under the rate: "a year: how much the share price grew from 10 Nov to 10 Dec 2026. Past growth, not a promise." or why there is none. */
  yieldText: string;
  /** Dollars in the vault. */
  assetsUsd: number;
  /** Dollars in the vault, short: "$9.9M". */
  assetsText: string;
  /** Where the share price comes from, in words. */
  priceSource: string;
  /** When the share price last changed, ms; null when it never did. */
  priceUpdatedAtMs: number | null;
  /** "10 Dec 2026", or "Never". */
  priceMovedText: string;
  /** Whole days since the price last moved, at the page's clock; null when it never did. */
  stillDays: number | null;
  /** "not moved for 9 days" when `stillDays` is at least `VAULT_STILL_DAYS`; null otherwise. */
  stillText: string | null;
  /** How withdrawals are paid, in words. */
  withdrawText: string;
  /** What leaving costs (NAVI): fee-free dollars and the highest fee on the rest; null when not known. */
  exit: {
    /** Dollars that can be withdrawn without a fee. */
    freeUsd: number;
    /** The highest fee on the rest, a fraction of 1. */
    fee: number;
  } | null;
  /** "a 0.3% fee on withdrawals now", "free up to $50K, a 0.3% fee above that" or (Ember, Volo) "a 0.05% fee on every withdrawal"; null when there is no fee. */
  exitText: string | null;
  /** "$489k of $2.2M can leave now", when a good part of the vault is lent out; else `null`. */
  availableText: string | null;
  /** Withdrawals waiting for the operator (Ember, Volo); null when not known. */
  queue: {
    /** Withdrawal requests waiting. */
    requests: number;
    /** Dollars they ask for; null when only their number is known. */
    usd: number | null;
  } | null;
  /** "3 waiting" or "3 waiting, $12K"; null when nothing waits. */
  queueText: string | null;
  /** True when the vault takes no deposits now. */
  paused: boolean;
  /** Dollars it still takes before its cap; null when it has none. */
  roomUsd: number | null;
  /** "Paused", "No cap" or the room, short: "$1.2M". */
  roomText: string;
  /** Part of the earnings the vault keeps, a fraction of 1, already out of `apr`; null when not known. */
  performanceFee: number | null;
  /** "20%, already out of the yield"; null when the fee is not known (the fact is then left out). */
  feeText: string | null;
  /** The facts in the card's order; "Fee on earnings" only when the fee is known. */
  facts: VaultFactView[];
  /** Where the deposits are, in the vault's order; null when not known. */
  allocations: AllocationView[] | null;
  /** The link to the provider: "Open Ember ↗". Opens in a new tab (rel noopener noreferrer). */
  linkLabel: string;
  /** The vault's own page in the provider's app, or the app itself. */
  linkHref: string;
}

function fact(key: VaultFactView['key'], value: string, notes: Array<string | null>, numeric: boolean): VaultFactView {
  const shown = notes.filter((note): note is string => note !== null);
  return { key, label: VAULT_FACT_LABELS[key], value, notes: shown, text: [value, ...shown].join(VAULT_NOTE_SEPARATOR), numeric };
}

function allocationView(part: { app: string; share: number; target: number; name?: string }): AllocationView {
  // A NAVI Prime market is told about on NAVI's page, in a tone beside NAVI's own.
  const prime = part.app.startsWith('navi-prime');
  return {
    app: part.app,
    name: part.name ?? VAULT_PLACES[part.app] ?? appOf(part.app).name,
    href: appHrefOf(prime ? 'navi' : part.app),
    color: part.app === 'idle' ? null : prime ? NEUTRAL_APP_COLOR : appOf(part.app).color,
    share: part.share,
    shareText: shareText(part.share),
    target: part.target,
    secondary: prime,
  };
}

/** "6.19% interest + 2.85% bonus until 3 Jan 2027". */
function interestText({ interestApr, rewardApr, todayRewardApr, rewardsEndAtMs }: NonNullable<SiteVault['interest']>, nowMs: number): string {
  const today = todayRewardApr - rewardApr < TODAY_GAP_APR ? '' : `; ${percent(interestApr + todayRewardApr)}% today`;
  const [interest, reward] = partsAddingUp([interestApr, rewardApr], interestApr + rewardApr) as [number, number];
  if (rewardApr < SMALLEST_SHOWN_APR) return `${percent(interestApr + rewardApr)}% interest${today}`;
  return `${percent(interest)}% interest + ${percent(reward)}% bonus${rewardsEndAtMs === null ? '' : ` ${untilText(rewardsEndAtMs, nowMs)}`}${today}`;
}

/** The card of `vault` at the clock `nowMs` (the rates' time on the server and before the page is live). */
export function vaultCardView(vault: SiteVault, nowMs: number): VaultCardView {
  const provider = VAULT_APPS[vault.provider];
  const known = vaultFactsOf(vault.id);
  const priceSource = known?.price ?? provider.price;
  const stillDays = vault.priceUpdatedAtMs === null ? null : Math.floor((nowMs - vault.priceUpdatedAtMs) / DAY_MS);
  const windowText =
    vault.aprFromMs === null || vault.aprToMs === null ? '' : ` ${vaultWindowText(vault.aprFromMs, vault.aprToMs)}`;
  const assetsText = shortUsd(vault.assetsUsd);
  const priceMovedText = vault.priceUpdatedAtMs === null ? 'Never' : dayText(vault.priceUpdatedAtMs, true);
  const stillText = stillDays !== null && stillDays >= VAULT_STILL_DAYS ? `not moved for ${stillDays} days` : null;
  const exitText =
    vault.exit !== null && vault.exit.fee > 0
      ? provider.fixedExitFee
        ? // The fee is fixed and every withdrawal pays it.
          `a ${exitFeeText(vault.exit.fee)} fee on every withdrawal`
        : vault.exit.freeUsd < EXIT_FREE_SHOWN_FROM_USD
          ? `a ${exitFeeText(vault.exit.fee)} fee on withdrawals now`
          : `free up to ${upToUsd(vault.exit.freeUsd)}, a ${exitFeeText(vault.exit.fee)} fee above that`
      : null;
  const availableText =
    vault.availableUsd != null && vault.availableUsd < vault.assetsUsd * AVAILABLE_SHOWN_BELOW ? `${shortUsd(vault.availableUsd)} of ${assetsText} can leave now` : null;
  const limitText = vault.dayLimitUsd === undefined ? null : `at most ${shortUsd(vault.dayLimitUsd)} a day for all depositors together`;
  const queueText =
    vault.queue !== null && vault.queue.requests > 0
      ? `${vault.queue.requests} waiting${vault.queue.usd !== null && vault.queue.usd >= QUEUE_USD_SHOWN_FROM ? `, ${shortUsd(vault.queue.usd)}` : ''}`
      : null;
  const roomText = vault.paused ? 'Paused' : vault.roomUsd === null ? 'No cap' : upToUsd(vault.roomUsd);
  const feeText = vault.performanceFee === null ? null : `${shareText(vault.performanceFee)}, already out of the yield`;
  const facts = [
    fact('holds', assetsText, [], true),
    ...(known?.manager === undefined ? [] : [fact('manager', known.manager, [], false)]),
    ...(vault.interest === undefined
      ? [fact('priceSource', priceSource, [], false), fact('priceMoved', priceMovedText, [stillText], true)]
      : [fact('rateSource', provider.price, [], false)]),
    fact('withdrawals', provider.withdraw, [known?.exitTime ?? null, availableText, limitText, exitText, exitText === null ? null : (known?.feeSeen ?? null), queueText], false),
    fact('room', roomText, [], true),
    ...(feeText !== null ? [fact('fee', feeText, [], true)] : provider.managerFees !== undefined ? [fact('managerFees', provider.managerFees, [], false)] : []),
    ...(provider.notFor === undefined ? [] : [fact('notFor', provider.notFor, [], false)]),
  ];
  const yieldText =
    vault.apr === null
      ? 'Growth of the share price could not be measured.'
      : vault.interest !== undefined
        ? `a year: ${interestText(vault.interest, nowMs)}`
        : `a year: how much the share price grew${windowText}. Past growth, not a promise.`;
  return {
    id: vault.id,
    provider: vault.provider,
    providerName: provider.name,
    providerHref: appHrefOf(vault.provider, true),
    ratedBy: vault.interest === undefined ? provider.profileId : null,
    name: vault.name,
    symbol: vault.symbol,
    aboutText: known?.invests ?? null,
    riskText: known?.risk ?? provider.risk,
    apr: vault.apr,
    aprText: vault.apr === null ? '—' : `${percent(vault.apr)}%`,
    aprFromMs: vault.aprFromMs,
    aprToMs: vault.aprToMs,
    windowText,
    paysInterest: vault.interest !== undefined,
    rateLine: vault.apr === null || vault.interest !== undefined ? yieldText : `a year${windowText ? `,${windowText}` : ''}`,
    yieldText,
    assetsUsd: vault.assetsUsd,
    assetsText,
    priceSource,
    priceUpdatedAtMs: vault.priceUpdatedAtMs,
    priceMovedText,
    stillDays,
    stillText,
    withdrawText: provider.withdraw,
    exit: vault.exit,
    exitText,
    availableText,
    queue: vault.queue,
    queueText,
    paused: vault.paused,
    roomUsd: vault.roomUsd,
    roomText,
    performanceFee: vault.performanceFee,
    feeText,
    facts,
    allocations: vault.allocations === null ? null : vault.allocations.map(allocationView),
    linkLabel: `Open ${provider.name} ↗`,
    linkHref: vaultUrlOf(vault),
  };
}

/** A vault's share price day by day, as growth since the first day it was read. */
export interface VaultGrowthView {
  /** The line over the chart: "Share price since 14 Jun 2026". */
  sinceText: string;
  /** The growth as the history chart draws it: "+0.41%" a day, grid lines "+0.5%", "+0.02%". */
  chart: HistoryChartView;
}

/** "+0.41%", "-0.02%", "0.00%": growth with its sign and `digits` decimals. */
export function signedGrowth(growth: number, digits: number): string {
  return `${growth > 0 ? '+' : ''}${(growth * 100).toFixed(digits)}%`;
}

/** What the growth charts read of the history: the days' dates and the vaults' share prices by day. */
export interface VaultHistory {
  days: Array<{ atMs: number }>;
  vaultRates?: SiteHistory['vaultRates'];
}

/** The growth chart of `vault` over the history (the last six months); null with fewer than two days read. */
export function vaultGrowthView(vault: Pick<SiteVault, 'id' | 'name'>, history: VaultHistory): VaultGrowthView | null {
  // vaultGrowthOf reads no more of a day than its date.
  const points = vaultGrowthOf(vault.id, history as Pick<SiteHistory, 'days' | 'vaultRates'>);
  if (points.length < 2) return null;
  return {
    sinceText: `Share price since ${dayText(points[0]!.atMs, true)}`,
    chart: seriesChart(
      points.map((point) => ({ atMs: point.atMs, value: point.growth })),
      `Growth of the ${vault.name} share price`,
      (growth) => signedGrowth(growth, 2),
      // As many decimals as the step between grid lines needs: 0.5%, 0.02%.
      (growth, step) => signedGrowth(growth, Math.max(0, -Math.floor(Math.log10(step * 100) + 1e-9))),
    ),
  };
}

/** The vaults that take one coin. */
export interface VaultGroupView {
  /** The coin's symbol. */
  symbol: string;
  /** The group's heading: "USDC vaults" (the symbol, then `headingAfter`). */
  heading: string;
  /** The heading's words after the coin's symbol: " vaults". */
  headingAfter: string;
  /** The coin's deposit rates page ("/earn/usdc"); null when it has none. */
  coinHref: string | null;
  /** Dollars in all of the group's vaults: the groups are ordered by it, largest first. */
  assetsUsd: number;
  /** The group's vaults in the order of the rates file. */
  vaults: VaultCardView[];
}

/** Every vault in `rates`, by the coin it takes, the coin with the most dollars in vaults first. */
export function vaultGroups(rates: SiteRates, nowMs: number): VaultGroupView[] {
  const bySymbol = new Map<string, SiteVault[]>();
  for (const vault of rates.vaults ?? []) bySymbol.set(vault.symbol, [...(bySymbol.get(vault.symbol) ?? []), vault]);
  const total = (vaults: SiteVault[]) => vaults.reduce((sum, vault) => sum + vault.assetsUsd, 0);
  return [...bySymbol]
    .sort((a, b) => total(b[1]) - total(a[1]))
    .map(([symbol, vaults]) => ({
      symbol,
      heading: `${symbol} vaults`,
      headingAfter: ' vaults',
      // Only a group of one coin (not two coins that share a symbol) leads to that coin's page.
      coinHref: new Set(vaults.map((vault) => vault.coinType)).size === 1 ? coinHrefOf(vaults[0]!.coinType, rates) : null,
      assetsUsd: total(vaults),
      vaults: vaults.map((vault) => vaultCardView(vault, nowMs)),
    }));
}

/**
 * The vaults page's dated answer-first sentence, from the figures the page shows (the totals box
 * and the largest vault's entry): "As of 10 Dec 2026, 20:02 UTC, 14 vaults from 4 providers hold
 * $52M on Sui. The largest, Ember Earn (USDC), holds $9.9M; its share price grew 9.64% a year from
 * 10 Nov to 10 Dec 2026."
 */
export function vaultsAsOf(rates: SiteRates): DatedText {
  const vaults = vaultGroups(rates, rates.updatedAtMs).flatMap((group) => group.vaults);
  const dated = (after: string): DatedText => ({ before: 'As of ', atMs: rates.updatedAtMs, after });
  if (vaults.length === 0) return dated(', there is no vault data yet.');
  const total = vaults.reduce((sum, vault) => sum + vault.assetsUsd, 0);
  const providers = new Set(vaults.map((vault) => vault.provider)).size;
  const largest = vaults.reduce((most, vault) => (vault.assetsUsd > most.assetsUsd ? vault : most));
  const counted = `${vaults.length} vaults from ${providers} ${providers === 1 ? 'provider' : 'providers'} hold ${shortUsd(total)} on Sui`;
  const growth =
    largest.apr === null
      ? 'the growth of its share price could not be measured'
      : largest.paysInterest
        ? `it pays ${largest.aprText} a year, set by its manager`
      : `its share price ${largest.apr < 0 ? 'fell' : 'grew'} ${percent(Math.abs(largest.apr))}% a year${largest.windowText}`;
  if (vaults.length === 1) return dated(`, one vault is listed: ${largest.name} (${largest.symbol}) holds ${largest.assetsText} on Sui; ${growth}.`);
  return dated(`, ${counted}. The largest, ${largest.name} (${largest.symbol}), holds ${largest.assetsText}; ${growth}.`);
}

/** At most this many vaults are named on the map; every other shows its name on hover and focus. */
export const VAULT_MAP_NAMED_MAX = 6;

/** The map of every vault: what it earned (up) against the dollars it holds (across). */
export interface VaultMapView {
  /** The vaults on the map (a measured growth and dollars held), with the index of their group (for the group's ink). */
  plotted: Array<{ vault: VaultCardView; group: number }>;
  /** The names of the vaults left off the map: their growth is not measured, or they pay interest instead. */
  unmeasured: string[];
  /**
   * Where the map is split into "big" and "small": the median of the dollars held, rounded to the
   * nearest step of the map's log scale ($300K, $1M, $3M…), so the line falls on a printed tick.
   */
  splitUsd: number;
  /** Where it is split into "paying well" and "paying less": the median rate, rounded to a whole percent (a fraction: 0.06). */
  splitApr: number;
  /**
   * The ids of the vaults named on the map, most notable first: the best rate on the map, then for
   * each coin (largest group first) its largest vault and its best rate; at most `VAULT_MAP_NAMED_MAX`.
   */
  named: string[];
  /** What the map shows in words, dated by the window the growth was measured over; "" with no vault on the map. */
  sentence: string;
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** The step of a 1-3-10 log scale nearest to `value` (above 0): 1.6M → 1M, 2.2M → 3M. */
export function nearestLogStep(value: number): number {
  const decade = Math.pow(10, Math.floor(Math.log10(value)));
  const steps = [decade, decade * 3, decade * 10];
  const distance = (step: number) => Math.abs(Math.log10(step / value));
  return steps.reduce((best, step) => (distance(step) < distance(best) ? step : best));
}

const largestOf = (vaults: VaultCardView[]) => vaults.reduce((most, vault) => (vault.assetsUsd > most.assetsUsd ? vault : most));
const bestOf = (vaults: VaultCardView[]) => vaults.reduce((best, vault) => (vault.apr! > best.apr! ? vault : best));

/** The words that date the map's sentence: the shared window ("From 10 Nov to 10 Dec 2026, "), or the latest end of one. */
function mapLead(vaults: VaultCardView[]): string {
  const windows = new Set(vaults.map((vault) => vault.windowText.trim()).filter((text) => text !== ''));
  const [only] = windows;
  if (windows.size === 1 && only !== undefined) return `${only[0]!.toUpperCase()}${only.slice(1)}, `;
  const ends = vaults.map((vault) => vault.aprToMs).filter((atMs): atMs is number => atMs !== null);
  return ends.length > 0 ? `In the month to ${dayText(Math.max(...ends), true)}, ` : 'Over the last month, ';
}

/** The map's sentence: whether the two biggest vaults are among the better payers, and the best rate with its size. */
function mapSentence(vaults: VaultCardView[], splitApr: number): string {
  const lead = mapLead(vaults);
  const [a, b] = [...vaults].sort((x, y) => y.assetsUsd - x.assetsUsd);
  if (a === undefined) return '';
  if (b === undefined) return `${lead}the only vault on the map, ${a.name}, earned ${a.aprText} a year and holds ${a.assetsText}.`;
  const well = (vault: VaultCardView) => vault.apr! >= splitApr;
  const both = `${a.name} (${a.assetsText}) and ${b.name} (${b.assetsText})`;
  const biggest =
    well(a) && well(b)
      ? `the two biggest vaults, ${both}, are also among the better payers, at ${a.aprText} and ${b.aprText} a year.`
      : !well(a) && !well(b)
        ? `the two biggest vaults, ${both}, pay less than most, at ${a.aprText} and ${b.aprText} a year.`
        : (() => {
            const [good, less] = well(a) ? [a, b] : [b, a];
            return `of the two biggest vaults, ${good.name} (${good.assetsText}) is among the better payers at ${good.aprText} a year; ${less.name} (${less.assetsText}) pays less, ${less.aprText}.`;
          })();
  const best = bestOf(vaults);
  const bestText =
    best === a || best === b
      ? `${best.name} also pays the best rate on the map.`
      : `The best rate on the map, ${best.aprText} a year, is ${best.name}, which holds ${best.assetsText}.`;
  return `${lead}${biggest} ${bestText}`;
}

/** The map of the vaults in `groups` (as `vaultGroups` orders them). */
export function vaultMapView(groups: VaultGroupView[]): VaultMapView {
  const all = groups.flatMap((group, g) => group.vaults.map((vault) => ({ vault, group: g })));
  const onMap = (vault: VaultCardView) => vault.apr !== null && !vault.paysInterest && vault.assetsUsd > 0;
  const plotted = all.filter(({ vault }) => onMap(vault));
  const unmeasured = all.filter(({ vault }) => !onMap(vault)).map(({ vault }) => vault.name);
  const vaults = plotted.map(({ vault }) => vault);
  if (vaults.length === 0) return { plotted, unmeasured, splitUsd: 0, splitApr: 0, named: [], sentence: '' };
  const splitUsd = nearestLogStep(median(vaults.map((vault) => vault.assetsUsd)));
  const splitApr = Math.round(median(vaults.map((vault) => vault.apr!)) * 100) / 100;
  const candidates = [bestOf(vaults)];
  for (const group of groups) {
    const own = group.vaults.filter((vault) => vaults.includes(vault));
    if (own.length > 0) candidates.push(largestOf(own), bestOf(own));
  }
  const named = [...new Set(candidates.map((vault) => vault.id))].slice(0, VAULT_MAP_NAMED_MAX);
  return { plotted, unmeasured, splitUsd, splitApr, named, sentence: mapSentence(vaults, splitApr) };
}

/** The vaults page's view. */
export interface VaultsView {
  /** The groups, largest first; empty when the rates carry no vaults. */
  groups: VaultGroupView[];
  /** `VAULTS_EMPTY` when there are no groups, otherwise null. */
  emptyText: string | null;
}

/**
 * What the clock changes on the vault cards at `nowMs`: each vault's whole days since its share
 * price last moved ("not moved for N days"), as one text. Two clocks with the same text print the
 * same cards.
 */
export function stillDaysKey(rates: SiteRates, nowMs: number): string {
  return (rates.vaults ?? [])
    .map((vault) => (vault.priceUpdatedAtMs === null ? '' : String(Math.floor((nowMs - vault.priceUpdatedAtMs) / DAY_MS))))
    .join();
}

/**
 * The page's clock for the vault cards, ticking every 60 s but moving only when a vault's
 * "not moved for N days" would change; null on the server and before the page is live.
 */
function useVaultClock(rates: SiteRates): number | null {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const tick = () => {
      const next = Date.now();
      setNow((shown) => (shown !== null && stillDaysKey(rates, shown) === stillDaysKey(rates, next) ? shown : next));
    };
    tick();
    const timer = window.setInterval(tick, 60_000);
    return () => window.clearInterval(timer);
  }, [rates]);
  return now;
}

/**
 * The vaults as the page shows them: the rates refresh every 60 s and the clock behind "not moved for
 * N days" ticks every 60 s; on the server and before the page is live the clock is the rates' time.
 * The cards print no time of the rates, so a refresh that changes only the time leaves them be, and
 * a tick redraws them only when a day count changes.
 */
export function useVaults(initialRates: SiteRates): VaultsView {
  const rates = useRatesData(initialRates);
  const now = useVaultClock(rates) ?? rates.updatedAtMs;
  const groups = useMemo(() => vaultGroups(rates, now), [rates, now]);
  return useMemo(() => ({ groups, emptyText: groups.length === 0 ? VAULTS_EMPTY : null }), [groups]);
}
