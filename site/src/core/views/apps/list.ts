import { incidentsWithinWindow, namedFirmsOf, shortUsd, trustScoreOf, type SiteProfile, type SiteProfiles, type SiteRates, type TrustScore } from '../../backend.ts';
import { appPageIds, lookOf } from '../../data/apps.ts';
import { dayText } from '../../data/format.ts';
import { appIconSrc } from '../../icons.ts';
import { type BatteryView, batteryOf, lossShown } from './battery.ts';
import { APP_CATEGORIES, APP_PAGE_COPY } from './copy.ts';
import { signersText } from './panels.ts';
import { seriesSince, CHAIN_DAYS } from './series.ts';

/**
 * The list of apps by kind with their three-block rating, the bar of their shares of the money held,
 * and what the two islands are given to start from. Words and rules only, no markup.
 */

/** How many losses an app card names. */
export const CARD_LOSSES = 3;

/** One fact of an app card, as a term and its value. */
export interface AppCardFact {
  /** Which fact: 'tvl', 'auditFirms', 'incidents', 'signers' or 'lastChange'. */
  key: 'tvl' | 'auditFirms' | 'incidents' | 'signers' | 'lastChange';
  /** The term: "Held (TVL)"; "Audits" in place of "Audit firms" when the reports name no firm. */
  label: string;
  /** The value as shown: "$1.2B", "4", "Multisig, 3 of 5 keys", "8 Dec 2026". */
  text: string;
  /** True for a number set in tabular figures (all but the signers). */
  numeric: boolean;
}

/** One app in the list: its name, rating and a few facts, leading to its profile. */
export interface AppCardView {
  /** The protocol id: 'navi'. */
  id: string;
  /** The app's name: "NAVI". */
  name: string;
  /** The profile page: "/apps/navi". */
  href: string;
  /** The app's colour (CSS colour), used for the card's hover accent. */
  color: string;
  /** The app's logo file, or null when it has none (see appMark in ../icons.ts). */
  iconSrc: string | null;
  /** The id the app is drawn with: its own, or a vault provider's (`navi` for NAVI's vaults). */
  icon: string;
  /** Its rating. */
  battery: BatteryView;
  /** What costs it the most points, in words, the most first (at most `CARD_LOSSES`); one lost to a fact not known ends in ": not known". */
  losses: string[];
  /** Money held (TVL), in dollars. */
  tvlUsd: number;
  /** Distinct audit firms named in its audits; the number of reports when none names its firm. */
  auditFirms: number;
  /** Incidents in the last three years (to now). */
  incidents3y: number;
  /** The distinct signer setups of its settings keys, joined by "; "; null when not read or none. */
  settingsSignedBy: string | null;
  /** When its admins last changed something (ms); null when no change is read. */
  lastChangeMs: number | null;
  /** The facts in the order shown; the signers and last-change rows only where they exist. */
  facts: AppCardFact[];
}

/** A kind of app with its apps. */
export interface AppGroupView {
  /** The kind: 'lending'. */
  category: SiteProfile['category'];
  /** The section title: "Lending". */
  title: string;
  /** The section text under the title. */
  text: string;
  /** Its apps, the largest TVL first. */
  cards: AppCardView[];
}

/** The apps list: groups by kind in the order of APP_CATEGORIES, empty kinds left out. */
export interface AppListView {
  /** The groups to show. */
  groups: AppGroupView[];
}

/** The apps by kind, the largest first within each. `nowMs` is the profiles' date on the server. */
export function appListView(profiles: SiteProfiles, rates: Pick<SiteRates, 'legs'>, nowMs: number): AppListView {
  const cards = profiles.protocols
    .map((profile) => ({ profile, score: trustScoreOf(profile, profiles.suiTvl, rates, nowMs) }))
    .sort((a, b) => b.profile.tvlUsd - a.profile.tvlUsd);
  const groups = (Object.keys(APP_CATEGORIES) as Array<SiteProfile['category']>)
    .map((category) => ({ category, cards: cards.filter(({ profile }) => (profile.category ?? 'lending') === category) }))
    .filter((group) => group.cards.length > 0)
    .map(({ category, cards: inGroup }) => ({
      category,
      title: APP_CATEGORIES[category].title,
      text: APP_CATEGORIES[category].text,
      cards: inGroup.map(({ profile, score }) => cardOf(profile, score, nowMs)),
    }));
  return { groups };
}

function cardOf(profile: SiteProfile, score: TrustScore, nowMs: number): AppCardView {
  const settings = profile.control?.settings ?? [];
  const lastChange = profile.changes?.[0];
  // Reports without a named firm are counted as reports.
  const firms = namedFirmsOf(profile.audits).length;
  const auditFirms = firms > 0 ? firms : profile.audits.length;
  const incidents3y = incidentsWithinWindow(profile, nowMs).length;
  const settingsSignedBy = settings.length > 0 ? [...new Set(settings.map(signersText))].join('; ') : null;
  const facts: AppCardFact[] = [
    { key: 'tvl', label: 'Held (TVL)', text: shortUsd(profile.tvlUsd), numeric: true },
    { key: 'auditFirms', label: firms > 0 || profile.audits.length === 0 ? 'Audit firms' : 'Audits', text: String(auditFirms), numeric: true },
    { key: 'incidents', label: 'Incidents, 3 years', text: String(incidents3y), numeric: true },
  ];
  if (settingsSignedBy !== null) facts.push({ key: 'signers', label: 'Settings signed by', text: settingsSignedBy, numeric: false });
  if (lastChange) facts.push({ key: 'lastChange', label: 'Last admin change', text: dayText(lastChange.atMs, true), numeric: true });
  const app = lookOf(profile.id, profile);
  return {
    id: profile.id,
    name: app.name,
    href: `/apps/${profile.id}`,
    color: app.color,
    iconSrc: appIconSrc(app.icon),
    icon: app.icon,
    battery: batteryOf(score.total),
    losses: score.losses.filter(lossShown).slice(0, CARD_LOSSES).map((loss) => (loss.unknown ? `${loss.short ?? loss.text}: ${APP_PAGE_COPY.unknownWord}` : loss.text)),
    tvlUsd: profile.tvlUsd,
    auditFirms,
    incidents3y,
    settingsSignedBy,
    lastChangeMs: lastChange ? lastChange.atMs : null,
    facts,
  };
}

/** One lending app's part of the money held, as the apps page's bar of shares draws it. */
export type AppShareView = Pick<AppCardView, 'id' | 'name' | 'href' | 'color' | 'tvlUsd'>;

/**
 * The lending apps by money held, the largest first, as the apps list orders them. Vault apps are
 * left out: much of what they hold is lent on in those same apps, so adding them would count it twice.
 */
export function appSharesView(profiles: Pick<SiteProfiles, 'protocols'>): AppShareView[] {
  return profiles.protocols
    .filter((profile) => (profile.category ?? 'lending') === 'lending')
    .sort((a, b) => b.tvlUsd - a.tvlUsd)
    .map((profile) => {
      const app = lookOf(profile.id, profile);
      return { id: profile.id, name: app.name, href: `/apps/${profile.id}`, color: app.color, tvlUsd: profile.tvlUsd };
    });
}

/** Days of an app's TVL the apps list draws and reads its change over. */
const LIST_TVL_DAYS = 365;

/**
 * An app's TVL as the apps list reads it: the year it draws (from the day at or before its start),
 * the first day, and the day at or before each incident, which the rating weighs the loss against.
 * Every value the list reads comes out the same as from the whole series, at any date.
 */
function listTvl(profile: Pick<SiteProfile, 'tvl' | 'incidents'>): Array<[number, number]> {
  const from = profile.tvl.length - seriesSince(profile.tvl, LIST_TVL_DAYS).length;
  const kept = new Set([0, ...profile.incidents.map((incident) => profile.tvl.findLastIndex(([atMs]) => atMs <= incident.atMs))]);
  return profile.tvl.filter((_, i) => i >= from || kept.has(i));
}

/**
 * What the apps list's island is given to start from: what its cards and the rating read, nothing
 * more. Each app's TVL as `listTvl` keeps it, its audits' firms, its incidents without their
 * summaries, its settings keys' setups, the date of its latest admin change, and the chain's last
 * 90 days. The list shows the same as with the whole profiles file (which the island loads again
 * once it runs).
 */
export function appListProps(profiles: SiteProfiles): SiteProfiles {
  return {
    updatedAtMs: profiles.updatedAtMs,
    suiTvl: seriesSince(profiles.suiTvl, CHAIN_DAYS),
    protocols: profiles.protocols.map((profile) => ({
      ...profile,
      tvl: listTvl(profile),
      audits: profile.audits.map((audit) => ({ firm: audit.firm, date: null, scope: null, url: null })),
      incidents: profile.incidents.map((incident) => ({ ...incident, what: '', description: '' })),
      raises: [],
      notes: [],
      control:
        profile.control === null
          ? null
          : {
              ...profile.control,
              settings: profile.control.settings.map((signers) => ({ ...signers, address: '', digest: '' })),
              // The rating reads who signs upgrades.
              upgrades: profile.control.upgrades === null ? null : { ...profile.control.upgrades, address: '', digest: '' },
            },
      changes: profile.changes.slice(0, 1).map((change) => ({ atMs: change.atMs, digest: '', ok: change.ok, actions: [] })),
    })),
  };
}

/** The addresses of the apps pages for the sitemap: the list and every profile page with a profile. */
export function appSitemapPaths(profiles: Pick<SiteProfiles, 'protocols'>): string[] {
  const profiled = new Set(profiles.protocols.map((profile) => profile.id));
  return ['/apps', ...appPageIds().filter((id) => profiled.has(id)).map((id) => `/apps/${id}`)];
}

/** What the bar of shares' island is given to start from: each app's name, kind and money held, nothing else. */
export function appSharesProps(profiles: SiteProfiles): SiteProfiles {
  return {
    updatedAtMs: profiles.updatedAtMs,
    suiTvl: [],
    protocols: profiles.protocols.map((profile) => ({ ...profile, tvl: [], audits: [], incidents: [], raises: [], notes: [], control: null, changes: [] })),
  };
}
