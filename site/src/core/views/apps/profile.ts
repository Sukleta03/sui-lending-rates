import { PROFILE_SOURCES, changeOver, monthText, pointsText, shortUsd, trustScoreOf, type SiteProfiles, type SiteRates } from '../../backend.ts';
import { lookOf } from '../../data/apps.ts';
import { withSite } from '../../data/seo.ts';
import type { HistoryChartView } from '../../data/series-chart.ts';
import { appIconSrc } from '../../icons.ts';
import { vaultGroups } from '../vaults.ts';
import { RATING_METHOD_LINK, type BatteryView, batteryOf, BATTERY_LEGEND, scoreText, lossesOf } from './battery.ts';
import { type ExternalLink, DEFILLAMA_CREDIT, CREDIT_WORDS, APP_PAGE_INDEX, APP_MISSING, APP_PAGE_COPY } from './copy.ts';
import {
  type FactorsPanelView,
  type LossesPanelView,
  type ChangesPanelView,
  type PoolsPanelView,
  type SecurityPanelView,
  type ControlPanelView,
  type IncidentsPanelView,
  type AppLeadView,
  type MoneyRowView,
  type NoteView,
  type VaultFactsView,
  vaultFactsView,
  changesPanelView,
  poolsPanelView,
  securityPanelView,
  controlPanelView,
  incidentsPanelView,
  appLeadView,
  moneyRows,
} from './panels.ts';
import { changeText, lastDays, seriesSince, CHAIN_DAYS, tvlChartView } from './series.ts';

/**
 * One app's profile: size and its history, the facts the rating looks at, who controls the
 * contracts, what the admins changed, audits, incidents, price sources, money and team. Words and
 * rules only, no markup.
 */

/** The title of an app's profile page; the page sets it again once the profile is found. */
export function appPageTitle(name: string): string {
  return withSite(`${name} on Sui: TVL, audits and risks`);
}

/** True for a vault provider's profile ("a vault app" in its description). */
export function isVaultApp(id: string): boolean {
  return PROFILE_SOURCES[id]?.vault !== undefined;
}

/** The meta description of an app's profile page (at most 155 characters); `vault` for a vault provider ("a vault app"). */
export function appPageDescription(name: string, vault = false): string {
  return `${name}, ${vault ? 'a vault app' : 'a lending app'} on Sui: money held and how it moved, how fast you can withdraw, audits, incidents, admin keys and what they changed.`;
}

/** The call to action at the end of the profile: "Open NAVI", leading to the app itself. */
export function openAppText(name: string): string {
  return `Open ${name}`;
}

/** Whether an app's profile page may be indexed: only with a profile to show. */
export function appPageIndexed(view: AppProfileView | null): boolean {
  return APP_PAGE_INDEX && view !== null;
}

/** One step of the breadcrumb trail. */
export interface CrumbView {
  /** The step's text. */
  label: string;
  /** Where it leads; null for the page itself. */
  href: string | null;
}

/** One headline number of the profile. */
export interface TileView {
  /** Which tile: 'tvl', 'borrowed' ('vaults' for a vault provider), 'change90' or 'liveSince'. */
  key: 'tvl' | 'borrowed' | 'vaults' | 'change90' | 'liveSince';
  /** The tile's label: "Held (TVL)". */
  label: string;
  /** The raw value: dollars for tvl and borrowed, a count for vaults, a fraction (0.1 is +10%) or null for change90, ms or null for liveSince. */
  value: number | null;
  /** The value as shown: "$1.2B", "+12%", "—", "Mar 2023", "Unknown". */
  text: string;
}

/** A range of the TVL chart, as a button showing the change over it. */
export interface TvlRangeView {
  /** Days back; Infinity for all time. Pass it to `setRange`. */
  days: number;
  /** The button label: "90 days", "1 year", "All time". */
  label: string;
  /** True for the range shown (aria-pressed). */
  active: boolean;
  /** The change over the range as a fraction (null when it cannot be told), or the peak in dollars for all time. */
  value: number | null;
  /** True when `value` is the all-time peak rather than a change. */
  isPeak: boolean;
  /** What the button shows: "+12%", "—" or "Peak $1.4B". */
  text: string;
}

/** The ranges of the TVL chart. */
export const TVL_RANGES: ReadonlyArray<{
  /** Days back; Infinity for all time. */
  days: number;
  /** The button label. */
  label: string;
}> = [
  { days: 90, label: '90 days' },
  { days: 365, label: '1 year' },
  { days: Infinity, label: 'All time' },
];

/** The range shown first, in days. */
export const DEFAULT_TVL_RANGE = 365;

/** The panel of money held: the change over each range, the chain's change, and the chart. */
export interface TvlPanelView {
  /** "Money held in NAVI". */
  title: string;
  /** "TVL by day, DefiLlama" or "TVL by day, our own reads of the chain". */
  hint: string;
  /** The ranges as buttons, in order. */
  ranges: TvlRangeView[];
  /** All of Sui's change over 90 days, for comparison. */
  chain: {
    /** "All of Sui, 90 days". */
    label: string;
    /** The change as a fraction; null when it cannot be told. */
    value: number | null;
    /** "+5%" or "—". */
    text: string;
  };
  /** The chart of the range shown; null when fewer than two days fall in it. */
  chart: HistoryChartView | null;
}

/** One app's profile, everything the page shows. */
export interface AppProfileView {
  /** True: the app has a profile. */
  found: true;
  /** The protocol id. */
  id: string;
  /** The app's name: "NAVI". */
  name: string;
  /** The app's colour (CSS colour). */
  color: string;
  /** The app's logo file, or null. */
  iconSrc: string | null;
  /** The document title the page sets. */
  documentTitle: string;
  /** The breadcrumb trail: Apps, then the app. */
  crumbs: CrumbView[];
  /** Website, X and the data source, those that exist, in this order. */
  links: ExternalLink[];
  /** Its rating. */
  battery: BatteryView;
  /** Four headline numbers. */
  tiles: TileView[];
  /** Money held and how it moved. */
  tvl: TvlPanelView;
  /** What the rating looks at. */
  factors: FactorsPanelView;
  /** What costs it points. */
  losses: LossesPanelView;
  /** Its score out of 100: 79. */
  score: number;
  /** "79 of 100". */
  scoreText: string;
  /** Recent admin changes. */
  changes: ChangesPanelView;
  /** Whether a deposit can be withdrawn; null when no pool is listed (the panel is left out). */
  pools: PoolsPanelView | null;
  /** Security reviews. */
  security: SecurityPanelView;
  /** Who can change it. */
  control: ControlPanelView;
  /** Incidents. */
  incidents: IncidentsPanelView;
  /** Price sources; null for a vault provider, which has `vaultFacts` in its place. */
  oracles: {
    /** "Price sources". */
    title: string;
    /** The sources named. */
    sources: string[];
    /** "Pyth, Supra." or "Not stated.". */
    text: string;
    /** Where the sources are stated when they are kept by hand ("Source"); null otherwise. */
    source: ExternalLink | null;
  } | null;
  /** A vault provider's share price and withdrawals, as its rating reads them; null for a lending app. */
  vaultFacts: VaultFactsView | null;
  /** Money and team. */
  money: {
    /** "Money and team". */
    title: string;
    /** Fees, kept, the token where there is one, each raise. */
    rows: MoneyRowView[];
  };
  /** Also worth knowing; null when there is no note (the panel is left out). */
  notes: {
    /** "Also worth knowing". */
    title: string;
    /** The notes as listed in the profile. */
    items: NoteView[];
  } | null;
  /** The button to the app itself: "Open NAVI", to the app's own site (new tab). */
  open: ExternalLink;
  /** The answer-first sentences the page prints under the headline. */
  lead: AppLeadView;
  /** "Logo: " and DefiLlama's link, where the app is drawn with a logo file; null otherwise. */
  logoCredit: { before: string; link: ExternalLink } | null;
}

/** The profile page of an app with no profile. */
export interface AppMissingView {
  /** False: no profile. */
  found: false;
  /** What to say, and the link to the list. */
  missing: typeof APP_MISSING;
}

/**
 * One app's profile; null when the app has no profile. `range` is the TVL chart's range in days
 * (Infinity for all time); `allChanges` shows every row of the changes feed. `nowMs` is the
 * profiles' date on the server.
 */
export function appProfileView(
  id: string,
  profiles: SiteProfiles,
  rates: SiteRates,
  nowMs: number,
  range: number,
  allChanges: boolean,
): AppProfileView | null {
  const profile = profiles.protocols.find((candidate) => candidate.id === id);
  if (!profile) return null;
  const score = trustScoreOf(profile, profiles.suiTvl, rates, nowMs);
  const app = lookOf(id, profile);
  const vault = profile.vault;
  const listedVaults = vault === undefined ? [] : (rates.vaults ?? []).filter((candidate) => candidate.provider === vault.provider);
  const shown = lastDays(profile.tvl, range);
  const links: ExternalLink[] = [];
  if (profile.websiteUrl) links.push({ label: 'Website', href: profile.websiteUrl });
  if (profile.twitter) links.push({ label: 'X', href: `https://x.com/${profile.twitter}` });
  links.push({ label: profile.sourceName ?? 'DefiLlama', href: profile.sourceUrl });
  const peak = Math.max(...profile.tvl.map(([, usd]) => usd));
  const chainChange = changeOver(profiles.suiTvl, 90);
  const battery = batteryOf(score.total);
  return {
    found: true,
    id,
    name: app.name,
    color: app.color,
    iconSrc: appIconSrc(app.icon),
    documentTitle: appPageTitle(app.name),
    crumbs: [
      { label: 'Apps', href: '/apps' },
      { label: app.name, href: null },
    ],
    links,
    battery,
    tiles: [
      { key: 'tvl', label: 'Held (TVL)', value: profile.tvlUsd, text: shortUsd(profile.tvlUsd) },
      vault === undefined
        ? { key: 'borrowed', label: 'Lent out', value: profile.borrowedUsd, text: shortUsd(profile.borrowedUsd) }
        : { key: 'vaults', label: 'Vaults on this site', value: listedVaults.length, text: String(listedVaults.length) },
      { key: 'change90', label: '90 days', value: changeOver(profile.tvl, 90, profile.tvlUsd), text: changeText(profile.tvl, 90, profile.tvlUsd) ?? '—' },
      { key: 'liveSince', label: 'Live since', value: profile.liveSinceMs, text: profile.liveSinceMs === null ? 'Unknown' : monthText(profile.liveSinceMs) },
    ],
    tvl: {
      title: `Money held in ${app.name}`,
      hint: `TVL by day, ${profile.sourceName === undefined ? 'DefiLlama' : 'our own reads of the chain'}`,
      ranges: TVL_RANGES.map(({ days, label }) => {
        const finite = Number.isFinite(days);
        return {
          days,
          label,
          active: range === days,
          value: finite ? changeOver(profile.tvl, days, profile.tvlUsd) : peak,
          isPeak: !finite,
          text: finite ? (changeText(profile.tvl, days, profile.tvlUsd) ?? '—') : `Peak ${shortUsd(peak)}`,
        };
      }),
      chain: { label: APP_PAGE_COPY.chainLabel, value: chainChange, text: changeText(profiles.suiTvl, 90) ?? '—' },
      chart: tvlChartView(shown, `Money held in ${app.name}`),
    },
    factors: {
      title: APP_PAGE_COPY.factorsTitle,
      factors: score.factors.map((factor) => ({ key: factor.key, label: factor.label, pointsText: `${pointsText(factor.points)} of ${factor.max}`, why: factor.why })),
      legend: BATTERY_LEGEND,
      fine: vault === undefined ? APP_PAGE_COPY.factorsFine : APP_PAGE_COPY.vaultFactorsFine,
      method: RATING_METHOD_LINK,
    },
    losses: {
      title: APP_PAGE_COPY.lossesTitle,
      scoreText: scoreText(score.total),
      items: lossesOf(score),
      unknownWord: APP_PAGE_COPY.unknownWord,
      empty: APP_PAGE_COPY.lossesEmpty,
    },
    score: score.total,
    scoreText: scoreText(score.total),
    changes: changesPanelView(profile.changes, rates, allChanges),
    pools: poolsPanelView(id, rates),
    security: securityPanelView(profile),
    control: controlPanelView(profile.control),
    incidents: incidentsPanelView(profile),
    oracles:
      vault === undefined
        ? {
            title: APP_PAGE_COPY.oraclesTitle,
            sources: profile.oracles,
            text: profile.oracles.length === 0 ? 'Not stated.' : `${profile.oracles.join(', ')}.`,
            source: profile.oraclesUrl ? { label: 'Source', href: profile.oraclesUrl } : null,
          }
        : null,
    vaultFacts:
      vault === undefined
        ? null
        : vaultFactsView(
            score,
            listedVaults.length,
            vaultGroups(rates, rates.updatedAtMs)
              .flatMap((group) => group.vaults)
              .find((card) => card.provider === vault.provider)?.id,
          ),
    money: { title: APP_PAGE_COPY.moneyTitle, rows: moneyRows(profile) },
    notes:
      profile.notes.length > 0
        ? { title: APP_PAGE_COPY.notesTitle, items: profile.notes.map((note) => ({ text: note.text, href: note.url ? note.url : null, linkText: 'Source' })) }
        : null,
    open: { label: openAppText(app.name), href: app.url },
    lead: appLeadView(profile, app.name, battery, score.total, profiles.updatedAtMs),
    logoCredit: appIconSrc(app.icon) === null ? null : { before: CREDIT_WORDS.logo, link: DEFILLAMA_CREDIT },
  };
}

/**
 * What an app's profile island is given to start from: its own profile and the chain's last 90
 * days, the only number from outside it the page reads.
 */
export function appProfileProps(profiles: SiteProfiles, id: string): SiteProfiles {
  return {
    updatedAtMs: profiles.updatedAtMs,
    suiTvl: seriesSince(profiles.suiTvl, CHAIN_DAYS),
    protocols: profiles.protocols.filter((profile) => profile.id === id),
  };
}
