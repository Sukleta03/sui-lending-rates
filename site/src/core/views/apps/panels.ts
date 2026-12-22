import {
  FREE_FULL,
  incidentCoveredText,
  incidentLossText,
  CHANGE_KINDS,
  monthText,
  namedFirmsOf,
  unnamedReportsText,
  shortUsd,
  type SiteChange,
  type SiteControl,
  type SiteProfile,
  type SiteRates,
  type SiteSigners,
  type TrustScore,
} from '../../backend.ts';
import { coinHrefOf } from '../../data/coins.ts';
import { stamp, stampIso, dayText, DAY_MS } from '../../data/format.ts';
import { coinIconSrc } from '../../icons.ts';
import { RATING_METHOD_LINK, type BatteryView, type BatteryLegendItem, scoreText, type LossView } from './battery.ts';
import { type ExternalLink, DEFILLAMA_CREDIT, CREDIT_WORDS, APP_PAGE_COPY } from './copy.ts';

/**
 * The panels of one app's profile: what the rating looks at and what costs it points, what the admins
 * changed and who can change it, whether a deposit can be withdrawn, audits, incidents, money and
 * team, and the sentences under the headline. Words and rules only, no markup.
 */

/** Block explorer the control and change links point to. */
export const EXPLORER = 'https://suiscan.xyz/mainnet';

/** "0x1234…abcd": an address shortened to its first six and last four characters. */
export function shortAddress(address: string): string {
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

/** "Multisig, 3 of 5 keys", "One key" or "Not read". */
export function signersText(signers: SiteSigners): string {
  if (signers.kind === 'single') return 'One key';
  if (signers.kind === 'multisig') return `Multisig, ${signers.threshold} of ${signers.keys} keys`;
  return 'Not read';
}

/** One factor of the rating as visitors see it: its name, its points and its facts. */
export interface FactorView {
  /** 'control', 'record', 'reviews', 'liquidity', 'size', 'oracles' or 'income'. */
  key: string;
  /** "Track record". */
  label: string;
  /** Its points out of its most: "15.4 of 20". */
  pointsText: string;
  /** The facts, one sentence each. */
  why: string[];
}

/** The panel of what the rating looks at. */
export interface FactorsPanelView {
  /** "What the rating looks at". */
  title: string;
  /** The seven factors in order. */
  factors: FactorView[];
  /** What the three levels mean. */
  legend: BatteryLegendItem[];
  /** The fine print under the legend. */
  fine: string;
  /** The way to the page that states the rules. */
  method: typeof RATING_METHOD_LINK;
}

/** The panel of what costs the app points. */
export interface LossesPanelView {
  /** "Where it loses points". */
  title: string;
  /** "79 of 100". */
  scoreText: string;
  /** Every loss, the most first; empty at 100. */
  items: LossView[];
  /** Said beside a loss that is not known: "not known". */
  unknownWord: string;
  /** Said when nothing is lost. */
  empty: string;
}

/** One row of the feed of admin changes: one kind of change on one day. */
export interface ChangeRowView {
  /** Unique key of the row: day and kind. */
  key: string;
  /** The day (UTC day start, ms). */
  dayMs: number;
  /** "8 Dec 2026". */
  dayText: string;
  /** A key of CHANGE_KINDS; unknown kinds read as 'other'. */
  kind: string;
  /** What changed, in plain words: "Deposit limit changed". */
  title: string;
  /** What it means for a depositor or borrower. */
  effect: string;
  /** Symbols of the coins touched, each once. */
  coins: string[];
  /** The coins as shown next to the title: up to four, then "+n"; null when none. */
  coinsText: string | null;
  /** Functions called that have no plain description (kind 'other' only). */
  functions: string[];
  /** "Called: a, b." after the effect; null when no function is listed. */
  calledText: string | null;
  /** The transactions of the row, the latest first. */
  digests: string[];
  /** The latest transaction on the explorer. */
  txHref: string;
  /** "Tx", or "Latest of 3 txs" for several. */
  txText: string;
}

/** The panel of recent admin changes. */
export interface ChangesPanelView {
  /** "Recent admin changes". */
  title: string;
  /** "From the chain, last 180 days". */
  hint: string;
  /** "No admin change read yet." when there are no rows; null otherwise. */
  emptyText: string | null;
  /** Rows shown: the first eight, or all when expanded. */
  rows: ChangeRowView[];
  /** How many rows there are in all. */
  total: number;
  /** True when all rows are shown. */
  expanded: boolean;
  /** The button that shows all or fewer: present only with more than eight rows. */
  more: {
    /** "Show all 44", or "Show fewer" when expanded. */
    text: string;
  } | null;
  /** The fine print under the feed. */
  fine: string;
}

/** One pool of the app: how much of it is free to withdraw now. */
export interface PoolView {
  /** The coin: "USDC". */
  symbol: string;
  /** The coin's logo file, or null (see coinMark in ../icons.ts). */
  iconSrc: string | null;
  /** The coin's own page ("/earn/usdc"); null when it has none. */
  href: string | null;
  /** Deposited, dollars. */
  suppliedUsd: number;
  /** "$120M". */
  suppliedText: string;
  /** Share not lent out, a fraction 0-1 (the bar's length; the bar is left out on narrow screens). */
  free: number;
  /** "37% free". */
  freeText: string;
  /** True when under a quarter is free: shown as a warning. */
  tight: boolean;
}

/** The panel of whether a deposit can be withdrawn now; null when the app has no listed pool. */
export interface PoolsPanelView {
  /** "Can you withdraw?". */
  title: string;
  /** "Read from the chain". */
  hint: string;
  /** The explanation above the pools. */
  text: string;
  /** Pools of a dollar or more, the largest first. */
  pools: PoolView[];
}

/** One audit. */
export interface AuditView {
  /** The firm: "OtterSec". */
  firm: string;
  /** The date as the profile states it: "2024-03" or "2024"; null when not stated. */
  date: string | null;
  /** What it covered; null when not stated. */
  scope: string | null;
  /** The report; null when there is none (the date then shows as plain text). */
  href: string | null;
  /** "Mar 2024" (or "Report" when the date is not stated) with a report; the raw date or "" without. */
  dateText: string;
}

/** The security reviews panel. */
export interface SecurityPanelView {
  /** "Security reviews". */
  title: string;
  /** "No audit found." when there is none; null otherwise. */
  emptyText: string | null;
  /** The audits as listed in the profile. */
  audits: AuditView[];
  /** The bug bounty sentence. */
  bounty: {
    /** The whole sentence: "Bug bounty: up to $500K on Immunefi." or "No bug bounty found." */
    text: string;
    /** Up to the platform: "Bug bounty: up to $500K on "; null without a bounty. */
    before: string | null;
    /** The platform, linked when `href` is set; null without a bounty. */
    platform: string | null;
    /** The bounty page; null when none. */
    href: string | null;
    /** After the platform: "."; null without a bounty. */
    after: string | null;
    /** Top reward in dollars; null when not stated or no bounty. */
    maxUsd: number | null;
  };
}

/** One row of who can change the app. */
export interface ControlRowView {
  /** 'settings', 'upgrades' or 'codeVersion'. */
  key: 'settings' | 'upgrades' | 'codeVersion';
  /** "Changes settings" (or the address's role the app names: "Vault operator"), "Upgrades code" or "Code version". */
  label: string;
  /** "Multisig, 3 of 5 keys", "One key", "Not read", or the version number. */
  text: string;
  /** The key the row is about, as read (address, kind, threshold, keys, latest digest and atMs); for the code version, the upgrade key that published it. */
  signers: SiteSigners;
  /** The code version number on the 'codeVersion' row; null on the others. */
  codeVersion: number | null;
  /** The small line after the value. */
  detail: {
    /** Text before the link: "published " for the code version, empty otherwise. */
    before: string;
    /** The link text: the short address, or the day the code was published. */
    linkText: string;
    /** The account or the transaction on the explorer. */
    href: string;
  };
}

/** The panel of who can change the app's settings and code. */
export interface ControlPanelView {
  /** "Who can change it". */
  title: string;
  /** "Not read yet." before the chain was read; null otherwise. */
  emptyText: string | null;
  /** The rows: each settings key, the upgrade key, the code version (with the upgrade key only). */
  rows: ControlRowView[];
  /** The fine print; null when not read. */
  fine: string | null;
}

/** One incident. */
export interface IncidentView {
  /** Unique key: day and product. */
  key: string;
  /** When, ms. */
  atMs: number;
  /** Lost, dollars. */
  lossUsd: number;
  /** "8 Dec 2024: $1.2M lost" or "$1.2M of bad debt". */
  headText: string;
  /** True when it hit the lending app itself. */
  inLending: boolean;
  /** The product hit, as DefiLlama names it. */
  product: string;
  /** "This app" or "Spot, same team". */
  whereText: string;
  /** What happened, short; null when empty or said by `headText`. */
  what: string | null;
  /** The longer description; null when empty. */
  description: string | null;
  /** Where an incident kept by hand was read; null for DefiLlama's, which the panel's credit names. */
  source: ExternalLink | null;
}

/** The incidents panel. */
export interface IncidentsPanelView {
  /** "Incidents". */
  title: string;
  /** Said when we found none; null otherwise. */
  emptyText: string | null;
  /** All incidents on record, as listed. */
  incidents: IncidentView[];
  /** "Incident summary: " and DefiLlama's link, under the incidents; null when none of them is DefiLlama's. */
  credit: { before: string; link: ExternalLink } | null;
}

/**
 * The answer-first sentences under the profile's headline, from the figures the page shows:
 * "As of 10 Dec 2026, 20:02 UTC, NAVI holds $68M on Sui." then the rating, audits, admin keys and the last
 * incident. Dated by the profiles' read.
 */
export interface AppLeadView {
  /** The profiles' read as an ISO time, for `<time datetime>`. */
  dateIso: string;
  /** "10 Dec 2026, 20:02 UTC". */
  dateText: string;
  /** After the date in the first sentence: ", NAVI holds $68M on Sui." */
  rest: string;
  /** The sentences after the first, each ending in a full stop. */
  facts: string[];
  /** All of it as one text. */
  text: string;
}

/** One row of money and team. */
export interface MoneyRowView {
  /** Unique key. */
  key: string;
  /** "Fees, 30 days", "Kept by the app", "Token", "Raised, Mar 2022". */
  label: string;
  /** The raw value: dollars, or null when not reported or not a number. */
  value: number | null;
  /** When the raise was announced (ms) on a raise row; null on the others. */
  atMs: number | null;
  /** "$1.2M", "Not reported", "Undisclosed", or the token's name. */
  text: string;
  /** True for a number set in tabular figures (all but the token). */
  numeric: boolean;
  /** Up to three investors of a raise, joined by ", "; null otherwise. */
  small: string | null;
}

/** One note that needs a sentence. */
export interface NoteView {
  /** The sentence. */
  text: string;
  /** Its source; null when none. */
  href: string | null;
  /** "Source": the link text. */
  linkText: string;
}

/** A vault provider's share price and withdrawals, with a way to its vaults. */
export interface VaultFactsView {
  /** "Share price and withdrawals". */
  title: string;
  /** The rating's facts on the share price ('oracles') and on withdrawals ('liquidity'), each a sentence ending in a full stop. */
  items: string[];
  /**
   * "See its 3 vaults on the vaults page" to its first vault's entry there ("/vaults#vault-0x…"),
   * or to /vaults without one; null when the site lists none of its vaults.
   */
  link: { label: string; href: string } | null;
}

/**
 * The share price and withdrawal facts of a vault provider with `count` vaults on the site;
 * `firstId` is the id of the first of them on the vaults page.
 */
export function vaultFactsView(score: Pick<TrustScore, 'factors'>, count: number, firstId?: string): VaultFactsView {
  const line = (key: 'oracles' | 'liquidity') => score.factors.find((factor) => factor.key === key)?.why ?? [];
  return {
    title: APP_PAGE_COPY.vaultFactsTitle,
    items: [...line('oracles'), ...line('liquidity')].map((text) => `${text}.`),
    link:
      count > 0
        ? { label: `See its ${count === 1 ? 'vault' : `${count} vaults`} on the vaults page`, href: firstId === undefined ? '/vaults' : `/vaults#vault-${firstId}` }
        : null,
  };
}

/** Rows of the changes feed shown before "Show all". */
export const CHANGES_SHOWN = 8;

interface ChangeRow {
  dayMs: number;
  kind: string;
  coins: string[];
  digests: string[];
  functions: string[];
}

/** One row per kind of change per day: a busy day of the same edits reads as one line. */
function rowsOf(changes: SiteChange[]): ChangeRow[] {
  const rows: ChangeRow[] = [];
  const byKey = new Map<string, ChangeRow>();
  for (const change of changes) {
    const dayMs = Math.floor(change.atMs / DAY_MS) * DAY_MS;
    for (const action of change.actions) {
      const key = `${dayMs}|${action.kind}`;
      let row = byKey.get(key);
      if (row === undefined) {
        row = { dayMs, kind: action.kind, coins: [], digests: [], functions: [] };
        byKey.set(key, row);
        rows.push(row);
      }
      for (const coin of action.coins) if (!row.coins.includes(coin)) row.coins.push(coin);
      if (!row.digests.includes(change.digest)) row.digests.push(change.digest);
      if (action.kind === 'other') for (const fn of change.functions ?? []) if (!row.functions.includes(fn)) row.functions.push(fn);
    }
  }
  return rows;
}

/** The feed of admin changes, newest first, each with what it means. `all` shows every row. */
export function changesPanelView(changes: SiteChange[], rates: Pick<SiteRates, 'coins' | 'legs'>, all: boolean): ChangesPanelView {
  const rows = rowsOf(changes);
  const symbols = new Map<string, string>();
  for (const leg of rates.legs) symbols.set(leg.coinType, leg.symbol);
  for (const coin of rates.coins) symbols.set(coin.coinType, coin.symbol);
  const symbolOf = (coinType: string) => symbols.get(coinType) ?? coinType.split('::').at(-1) ?? coinType;
  const shown = all ? rows : rows.slice(0, CHANGES_SHOWN);
  return {
    title: APP_PAGE_COPY.changesTitle,
    hint: APP_PAGE_COPY.changesHint,
    emptyText: rows.length === 0 ? APP_PAGE_COPY.changesEmpty : null,
    rows: shown.map((row) => {
      const kind = CHANGE_KINDS[row.kind as keyof typeof CHANGE_KINDS] ?? CHANGE_KINDS.other;
      const coins = [...new Set(row.coins.map(symbolOf))];
      return {
        key: `${row.dayMs}${row.kind}`,
        dayMs: row.dayMs,
        dayText: dayText(row.dayMs, true),
        kind: row.kind,
        title: kind.title,
        effect: kind.effect,
        coins,
        coinsText: coins.length > 0 ? (coins.length > 4 ? `${coins.slice(0, 4).join(', ')} +${coins.length - 4}` : coins.join(', ')) : null,
        functions: row.functions,
        calledText: row.functions.length > 0 ? `Called: ${row.functions.join(', ')}.` : null,
        digests: row.digests,
        txHref: `${EXPLORER}/tx/${row.digests[0]}`,
        txText: row.digests.length > 1 ? `Latest of ${row.digests.length} txs` : 'Tx',
      };
    }),
    total: rows.length,
    expanded: all,
    more: rows.length > CHANGES_SHOWN ? { text: all ? APP_PAGE_COPY.changesFewer : `Show all ${rows.length}` } : null,
    fine: APP_PAGE_COPY.changesFine,
  };
}

/** The app's pools of a dollar or more, largest first, with how much of each is free now; null when none. */
export function poolsPanelView(id: string, rates: Pick<SiteRates, 'legs' | 'coins'>): PoolsPanelView | null {
  const pools = rates.legs
    .filter((leg) => leg.protocol === id && leg.pool !== undefined && leg.pool.suppliedUsd >= 1)
    .map((leg) => ({ symbol: leg.symbol, coinType: leg.coinType, supplied: leg.pool!.suppliedUsd, free: 1 - Math.min(leg.pool!.borrowedUsd, leg.pool!.suppliedUsd) / leg.pool!.suppliedUsd }))
    .sort((a, b) => b.supplied - a.supplied);
  if (pools.length === 0) return null;
  return {
    title: APP_PAGE_COPY.poolsTitle,
    hint: APP_PAGE_COPY.poolsHint,
    text: APP_PAGE_COPY.poolsText,
    pools: pools.map((pool) => ({
      symbol: pool.symbol,
      iconSrc: coinIconSrc(pool.symbol),
      href: coinHrefOf(pool.coinType, rates),
      suppliedUsd: pool.supplied,
      suppliedText: shortUsd(pool.supplied),
      free: pool.free,
      freeText: `${Math.round(pool.free * 100)}% free`,
      tight: pool.free < FREE_FULL,
    })),
  };
}

/** Audits and the bug bounty. */
export function securityPanelView(profile: SiteProfile): SecurityPanelView {
  const bounty = profile.bugBounty;
  const before = bounty === null ? null : `Bug bounty: up to ${bounty.maxUsd === null ? 'an unstated sum' : shortUsd(bounty.maxUsd)} on `;
  return {
    title: APP_PAGE_COPY.securityTitle,
    emptyText: profile.audits.length === 0 ? APP_PAGE_COPY.securityEmpty : null,
    audits: profile.audits.map((audit) => ({
      firm: audit.firm,
      scope: audit.scope ? audit.scope : null,
      href: audit.url ? audit.url : null,
      date: audit.date,
      dateText: audit.url
        ? audit.date === null
          ? 'Report'
          : monthText(Date.parse(`${audit.date.length === 4 ? `${audit.date}-01` : audit.date}-01`))
        : (audit.date ?? ''),
    })),
    bounty:
      bounty === null
        ? { text: APP_PAGE_COPY.bountyNone, before: null, platform: null, href: null, after: null, maxUsd: null }
        : { text: `${before}${bounty.platform}.`, before, platform: bounty.platform, href: bounty.url ? bounty.url : null, after: '.', maxUsd: bounty.maxUsd },
  };
}

/** Who can change the app's settings and its code, as read from the chain. */
export function controlPanelView(control: SiteControl | null): ControlPanelView {
  if (control === null) return { title: APP_PAGE_COPY.controlTitle, emptyText: APP_PAGE_COPY.controlEmpty, rows: [], fine: null };
  const rows: ControlRowView[] = control.settings.map((signers) => ({
    key: 'settings',
    label: signers.role ?? 'Changes settings',
    text: signersText(signers),
    signers,
    codeVersion: null,
    detail: { before: '', linkText: shortAddress(signers.address), href: `${EXPLORER}/account/${signers.address}` },
  }));
  if (control.upgrades) {
    rows.push({
      key: 'upgrades',
      label: 'Upgrades code',
      text: signersText(control.upgrades),
      signers: control.upgrades,
      codeVersion: null,
      detail: { before: '', linkText: shortAddress(control.upgrades.address), href: `${EXPLORER}/account/${control.upgrades.address}` },
    });
  }
  if (control.codeVersion !== null && control.upgrades) {
    rows.push({
      key: 'codeVersion',
      label: 'Code version',
      text: String(control.codeVersion),
      signers: control.upgrades,
      codeVersion: control.codeVersion,
      detail: { before: 'published ', linkText: dayText(control.upgrades.atMs, true), href: `${EXPLORER}/tx/${control.upgrades.digest}` },
    });
  }
  const roles = control.settings.some((signers) => signers.role !== undefined);
  return { title: APP_PAGE_COPY.controlTitle, emptyText: null, rows, fine: `${APP_PAGE_COPY.controlFine}${roles ? APP_PAGE_COPY.controlRolesFine : ''}` };
}

/** The incidents on record. */
export function incidentsPanelView(profile: SiteProfile): IncidentsPanelView {
  return {
    title: APP_PAGE_COPY.incidentsTitle,
    emptyText: profile.incidents.length === 0 ? APP_PAGE_COPY.incidentsEmpty : null,
    incidents: profile.incidents.map((incident) => ({
      key: `${incident.atMs}${incident.product}`,
      atMs: incident.atMs,
      lossUsd: incident.lossUsd,
      headText: `${dayText(incident.atMs, true)}: ${incidentLossText(incident)}${incidentCoveredText(incident)}`,
      inLending: incident.inLending,
      product: incident.product,
      whereText: incident.inLending ? 'This app' : `${incident.product}, same team`,
      // The heading says bad debt already.
      what: incident.what && incident.what !== 'Bad debt' ? incident.what : null,
      description: incident.description ? incident.description : null,
      source: incident.url === undefined ? null : { label: 'Source', href: incident.url },
    })),
    credit: profile.incidents.every((incident) => incident.url !== undefined) ? null : { before: profile.incidents.some((incident) => incident.url !== undefined) ? CREDIT_WORDS.otherIncidents : CREDIT_WORDS.incidents, link: { label: DEFILLAMA_CREDIT.label, href: `${DEFILLAMA_CREDIT.href}/hacks` } },
  };
}

/** "a, b and c" (or "a, b or c"). */
function listText(items: readonly string[], last: 'and' | 'or'): string {
  return items.length < 2 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} ${last} ${items[items.length - 1]}`;
}

/** How a key setup reads inside a sentence: "a multisig, 2 of 3 keys", "one key"; null when not read. */
function signersPhrase(signers: SiteSigners): string | null {
  if (signers.kind === 'single') return 'one key';
  if (signers.kind === 'multisig') return `a multisig, ${signers.threshold} of ${signers.keys} keys`;
  return null;
}

/** The audits in a sentence, counted as the card and the rating count them. */
function auditsSentence(profile: Pick<SiteProfile, 'audits'>): string {
  const firms = namedFirmsOf(profile.audits);
  const unnamed = unnamedReportsText(profile.audits);
  if (firms.length > 0) return `Audited by ${firms.length === 1 ? firms[0] : `${firms.length} firms: ${listText(firms, 'and')}`}${unnamed === null ? '' : `, plus ${unnamed}`}.`;
  if (profile.audits.length > 0) return `${profile.audits.length} audit ${profile.audits.length === 1 ? 'report' : 'reports'}, no firm named.`;
  return 'No audit found.';
}

/** Who holds the admin keys, in a sentence, as "Who can change it" lists them. */
function keysSentence(control: SiteControl | null): string {
  const settings = [...new Set((control?.settings ?? []).map(signersPhrase).filter((phrase) => phrase !== null))];
  const upgrades = control?.upgrades ? signersPhrase(control.upgrades) : null;
  const parts = [...(settings.length > 0 ? [`settings by ${listText(settings, 'or')}`] : []), ...(upgrades !== null ? [`code upgrades by ${upgrades}`] : [])];
  return parts.length === 0 ? 'Admin keys: not read yet.' : `Admin keys: ${parts.join('; ')}.`;
}

/** The latest incident in a sentence, in our words (its date, loss and where it hit). */
function incidentSentence(profile: Pick<SiteProfile, 'incidents'>): string {
  const last = [...profile.incidents].sort((a, b) => b.atMs - a.atMs)[0];
  if (last === undefined) return 'We found no incident.';
  return `Last incident: ${dayText(last.atMs, true)}, ${incidentLossText(last)}${last.inLending ? '' : ` in ${last.product}, same team`}${incidentCoveredText(last)}.`;
}

/**
 * The answer-first sentences of a profile, from the figures it shows: money held, the rating's
 * name, the audits, the admin keys and the last incident, dated by the profiles' read (`atMs`).
 */
export function appLeadView(profile: SiteProfile, name: string, battery: Pick<BatteryView, 'label'>, total: number, atMs: number): AppLeadView {
  const dateText = stamp(atMs);
  const rest = `, ${name} holds ${shortUsd(profile.tvlUsd)} on Sui.`;
  const facts = [`Our rating: ${battery.label}, ${scoreText(total)}.`, auditsSentence(profile), keysSentence(profile.control), incidentSentence(profile)];
  return { dateIso: stampIso(atMs), dateText, rest, facts, text: [`As of ${dateText}${rest}`, ...facts].join(' ') };
}

/** Fees, what the app kept, its token and its raises. */
export function moneyRows(profile: SiteProfile): MoneyRowView[] {
  const rows: MoneyRowView[] = [
    { key: 'fees', label: 'Fees, 30 days', value: profile.fees30dUsd, atMs: null, text: profile.fees30dUsd === null ? 'Not reported' : shortUsd(profile.fees30dUsd), numeric: true, small: null },
    {
      key: 'revenue',
      label: 'Kept by the app',
      value: profile.revenue30dUsd,
      atMs: null,
      text: profile.revenue30dUsd === null ? 'Not reported' : shortUsd(profile.revenue30dUsd),
      numeric: true,
      small: null,
    },
  ];
  if (profile.token) rows.push({ key: 'token', label: 'Token', value: null, atMs: null, text: profile.token, numeric: false, small: null });
  for (const raise of profile.raises) {
    rows.push({
      key: `raise${raise.atMs}`,
      label: `Raised, ${monthText(raise.atMs)}`,
      value: raise.amountUsd,
      atMs: raise.atMs,
      text: raise.amountUsd === null ? 'Undisclosed' : shortUsd(raise.amountUsd),
      numeric: true,
      small: raise.investors.length > 0 ? raise.investors.slice(0, 3).join(', ') : null,
    });
  }
  return rows;
}
