import { MS_PER_YEAR } from '../math/time.ts';
import type { SiteAudit, SiteIncident, SiteProfile, SiteProfiles, SiteSigners, VaultApp } from '../profiles/types.ts';
import { exitFeeText, monthText, shortUsd, upToUsd } from './format.ts';
import { changeOver, tvlAt } from './series.ts';
import type { SiteRates, SiteVault } from './types.ts';

/**
 * An app's rating: points out of 100 from seven open factors, each with the points it loses and
 * why, so a visitor sees what costs an app its points. The rules:
 *   admin keys 20, track record 20, security reviews 15, liquidity 15, size and stability 15,
 *   price sources 10, income 5.
 * Liquidity comes from the live rates, the rest from the profile (DefiLlama, the chain and facts
 * kept by hand with their sources). What cannot be known (no figure reported, nothing to measure)
 * gets half of its points and is said to be not known, apart from what counts against the app.
 * A vault provider is scored by the same weights; two factors read differently for it: liquidity
 * is how fast money can leave its vaults, and price sources is who sets their share price.
 * The site's page "How we rate apps" states these rules in words: change both together.
 */

/** Each factor's points at most, in the order the factors are shown. They add up to 100. */
export const TRUST_MAX = { control: 20, record: 20, reviews: 15, liquidity: 15, size: 15, oracles: 10, income: 5 } as const;

export type TrustKey = keyof typeof TRUST_MAX;

/** The points that set the levels: `strong` and more is 3 blocks, `fair` and more 2, below 1. */
export const TRUST_LEVELS = { strong: 75, fair: 55 } as const;

/** One thing that costs an app points. */
export interface TrustLoss {
  /** Points lost, above 0. */
  points: number;
  /** What costs them, as a phrase: "One key can replace its code". For a fact not known, what is not known: "Whether its source code is public". */
  text: string;
  /** `text` without its details, where it has any: what a short list says is not known. */
  short?: string;
  /** True when it is lost because a fact is not known, not because a known fact counts against the app (shown marked "not known"). */
  unknown: boolean;
}

export interface TrustFactor {
  key: TrustKey;
  label: string;
  points: number;
  max: number;
  /** The facts the points come from, one line each, stated without points or verdicts. */
  why: string[];
  /** What costs it points, the most first; empty at full points. */
  losses: TrustLoss[];
}

export interface TrustScore {
  /** Points out of 100, rounded. */
  total: number;
  factors: TrustFactor[];
  /** Every factor's losses together, the most first. */
  losses: TrustLoss[];
}

export function trustScoreOf(
  profile: SiteProfile,
  suiTvl: SiteProfiles['suiTvl'],
  rates: Pick<SiteRates, 'legs' | 'vaults'>,
  nowMs: number,
): TrustScore {
  const factors = [
    control(profile),
    record(profile, nowMs),
    reviews(profile),
    profile.vault === undefined ? liquidity(profile.id, rates) : withdrawals(profile.vault, rates.vaults ?? []),
    size(profile, suiTvl),
    profile.vault === undefined ? oracles(profile) : sharePrice(profile.vault),
    income(profile),
  ].map((factor) => ({ ...factor, losses: factor.losses.filter((loss) => loss.points > 0).sort((a, b) => b.points - a.points) }));
  return {
    total: Math.round(factors.reduce((sum, factor) => sum + factor.points, 0)),
    factors,
    losses: factors.flatMap((factor) => factor.losses).sort((a, b) => b.points - a.points),
  };
}

// ---------- admin keys ----------

/** Points of one kind of admin power (settings, or the code) by who signs it, before a timelock. */
const SIGNER_POINTS = { single: 0, two: 5, more: 8 } as const;
/** Added when changes of that kind wait in a timelock. */
const TIMELOCK_POINTS = 2;
/** Each kind's points at most. */
const KEYS_MAX = 10;

/** Roles that can only pause or keep balances in step: they do not change what a deposit is exposed to. */
const MINOR_ROLE = /^(pool keeper|emergency pauser)$/i;

/** How many signatures a signer setup needs; null when it cannot be told. */
function signaturesOf(signers: SiteSigners): number | null {
  if (signers.kind === 'single') return 1;
  if (signers.kind === 'multisig') return signers.threshold;
  return null;
}

function signerPoints(signatures: number): number {
  return signatures >= 3 ? SIGNER_POINTS.more : signatures === 2 ? SIGNER_POINTS.two : SIGNER_POINTS.single;
}

/** "one key", "2 signatures", "3 of 5 keys". */
function signersWords(signers: SiteSigners): string {
  if (signers.kind === 'single') return 'one key';
  return signers.keys === null ? `${signers.threshold} signatures` : `${signers.threshold} of ${signers.keys} keys`;
}

/**
 * Admin keys, 20: who can change its settings (10) and who can replace its code (10). Each by its
 * weakest signer: one key 0, two signatures 5, three or more 8, and 2 more when such changes wait
 * in a timelock. Settings are judged by the admin keys that change them (rates, limits, prices,
 * fees, markets); keys that can only pause or keep balances in step are left out. A key holder
 * whose signers could not be read is not known: with one, that kind gets half (5) at most, unless a
 * known key already scores lower. Where the code's upgrade right sits in a timelocked governance
 * object, it is signed as the settings are. No signer known: half.
 */
function control(profile: SiteProfile): TrustFactor {
  const timelock = profile.timelock ?? null;
  const admins = (profile.control?.settings ?? []).filter((signers) => !(signers.role !== undefined && signers.role.split(', ').every((role) => MINOR_ROLE.test(role))));
  const settings = admins.filter((signers) => signaturesOf(signers) !== null);
  // Admin key holders whose signers were not read: any of them might be a single key.
  const unread = admins.length - settings.length;
  const weakest = settings.reduce<SiteSigners | undefined>((low, signers) => (low === undefined || signaturesOf(signers)! < signaturesOf(low)! ? signers : low), undefined);
  const setups = new Set(settings.map(signersWords)).size;
  const upgrades = profile.control?.upgrades ?? (timelock?.upgrades ? weakest : undefined) ?? null;
  const why: string[] = [];
  const losses: TrustLoss[] = [];
  const part = (signers: SiteSigners | null | undefined, delayed: boolean, what: 'settings' | 'code', unreadHolders: number): number => {
    const verb = what === 'settings' ? 'change its settings' : 'replace its code';
    const subject = what === 'settings' ? 'Settings' : 'Code upgrades';
    const signatures = signers ? signaturesOf(signers) : null;
    if (profile.control === null || signers === null || signers === undefined || signatures === null) {
      why.push(`${subject}: signers not known`);
      losses.push({ points: KEYS_MAX / 2, text: `Who can ${verb}`, unknown: true });
      return KEYS_MAX / 2;
    }
    const known = Math.min(KEYS_MAX, signerPoints(signatures) + (delayed ? TIMELOCK_POINTS : 0));
    why.push(`${subject}: ${signersWords(signers)}${delayed ? ', after a timelock' : ', at once'}`);
    if (what === 'settings' && setups > 1) why.push('Its admin keys need different numbers of signatures; the rating counts the one that needs the fewest');
    // Each loss reads as the drawback it is: "Only one key controls its settings, and changes apply at once".
    const holds = what === 'settings' ? 'control its settings' : 'can replace its code';
    const tail = delayed ? ' (changes wait in a timelock)' : ', and changes apply at once';
    if (signatures === 1) losses.push({ points: KEYS_MAX - known, text: `Only one key ${what === 'settings' ? 'controls its settings' : holds}${tail}`, unknown: false });
    else if (signatures === 2) losses.push({ points: KEYS_MAX - known, text: `Only two signatures ${holds}${tail}`, unknown: false });
    else if (!delayed) losses.push({ points: KEYS_MAX - known, text: `No timelock: ${what === 'settings' ? 'settings changes' : 'code upgrades'} apply at once`, unknown: false });
    if (unreadHolders === 0 || known <= KEYS_MAX / 2) return known;
    // A holder not read might sign alone: no more than half, the rest lost as not known.
    const holders = `${unreadHolders} key ${unreadHolders === 1 ? 'holder' : 'holders'} not read`;
    why.push(`${subject}: ${holders}`);
    losses.push({ points: known - KEYS_MAX / 2, text: `Who else can ${verb}: ${holders}`, short: `Who else can ${verb}`, unknown: true });
    return KEYS_MAX / 2;
  };
  // Code upgrades signed by the settings' governance carry its holders not read too.
  const governed = profile.control?.upgrades == null && (timelock?.upgrades ?? false);
  const points = part(weakest, timelock?.settings ?? false, 'settings', unread) + part(upgrades, timelock?.upgrades ?? false, 'code', governed ? unread : 0);
  return { key: 'control', label: 'Admin keys', points, max: TRUST_MAX.control, why, losses };
}

// ---------- track record ----------

/** Years live for all of the age points; and the points of a team's earlier years, as a share of the app's own. */
const FULL_AGE_YEARS = 3;
const TEAM_YEARS_WEIGHT = 0.5;
/** An incident in the app: this, and 1 more per 1% of its TVL lost (net of what was returned). In another product or chain of the team: a flat `INCIDENT_ELSEWHERE`. */
const INCIDENT_BASE = 4;
const INCIDENT_ELSEWHERE = 2;
/** Incidents older than this are not counted. */
const INCIDENT_YEARS = 3;

/** The incidents recent enough to count: those of the last `INCIDENT_YEARS` years. */
export function incidentsWithinWindow(profile: Pick<SiteProfile, 'incidents'>, nowMs: number): SiteIncident[] {
  return profile.incidents.filter((incident) => nowMs - incident.atMs <= INCIDENT_YEARS * MS_PER_YEAR);
}

/** "$915K lost" or "$21M of bad debt": bad debt may be covered, and then no depositor loses. */
export function incidentLossText(incident: Pick<SiteIncident, 'lossUsd' | 'what'>): string {
  return `${shortUsd(incident.lossUsd)} ${incident.what === 'Bad debt' ? 'of bad debt' : 'lost'}`;
}

/** ", later recovered or covered" where all that was taken is reported so; empty otherwise, and for bad debt, which says so itself. */
export function incidentCoveredText(incident: Pick<SiteIncident, 'lossUsd' | 'returnedUsd' | 'what'>): string {
  return incident.what !== 'Bad debt' && incident.lossUsd > 0 && (incident.returnedUsd ?? 0) >= incident.lossUsd ? ', later recovered or covered' : '';
}

/**
 * Track record, 20: age (10, full at three years; a team that ran an earlier product counts its
 * years at half, when that is more than the app's own) and incidents of the last three years (10,
 * less 4 for each and 1 more per 1% of the TVL lost net of what was returned; one in another product
 * of the team, or this app on another chain, costs 2).
 */
function record(profile: SiteProfile, nowMs: number): TrustFactor {
  const ageMax = TRUST_MAX.record / 2;
  const years = profile.liveSinceMs === null ? 0 : (nowMs - profile.liveSinceMs) / MS_PER_YEAR;
  const teamYears = profile.teamSinceMs == null ? 0 : (nowMs - profile.teamSinceMs) / MS_PER_YEAR;
  const counted = Math.max(years, teamYears * TEAM_YEARS_WEIGHT);
  const age = ageMax * clamp(counted / FULL_AGE_YEARS);
  const why = [profile.liveSinceMs === null ? 'Live since: not known' : `Live for ${years.toFixed(1)} years`];
  const losses: TrustLoss[] = [];
  const incidentLosses: TrustLoss[] = [];
  if (teamYears > years) why.push(`Its team's first product went live ${teamYears.toFixed(1)} years ago`);
  if (age < ageMax) {
    const team = teamYears * TEAM_YEARS_WEIGHT > years ? `; its team's ${teamYears.toFixed(1)} years count half` : '';
    losses.push(profile.liveSinceMs === null ? { points: ageMax - age, text: 'How long it has been live', unknown: true } : { points: ageMax - age, text: `Only ${years.toFixed(1)} years live${team}`, unknown: false });
  }
  let penalty = 0;
  const recent = incidentsWithinWindow(profile, nowMs);
  for (const incident of recent) {
    const month = monthText(incident.atMs);
    const lost = Math.max(0, incident.lossUsd - (incident.returnedUsd ?? 0));
    let cost: number;
    if (incident.inLending) {
      const tvl = tvlAt(profile, incident.atMs);
      cost = INCIDENT_BASE + (tvl > 0 ? (lost / tvl) * 100 : 0);
      why.push(`${incident.product}, ${month}: ${incidentLossText(incident)}${incident.returnedUsd ? `, ${shortUsd(incident.returnedUsd)} returned or covered` : ''}`);
      const told = lost > 0 ? `${shortUsd(lost)} lost` : incident.lossUsd > 0 ? 'losses covered' : 'amount not reported';
      incidentLosses.push({ points: cost, text: `Incident in ${month}: ${told}`, unknown: false });
    } else {
      cost = INCIDENT_ELSEWHERE;
      why.push(`${incident.product}, ${month}: ${incidentLossText(incident)}${incidentCoveredText(incident)} (another product or chain of the same team)`);
      incidentLosses.push({ points: cost, text: `Incident in another product or chain of its team (${incident.product}, ${month})`, unknown: false });
    }
    penalty += cost;
  }
  if (recent.length === 0) why.push('We found no incident in three years');
  const incidentsMax = TRUST_MAX.record - ageMax;
  // Incidents cost at most their half: their losses are scaled down to it when they add up to more.
  const scaleDown = penalty > incidentsMax ? incidentsMax / penalty : 1;
  for (const loss of incidentLosses) losses.push({ ...loss, points: loss.points * scaleDown });
  return { key: 'record', label: 'Track record', points: age + Math.max(0, incidentsMax - penalty), max: TRUST_MAX.record, why, losses };
}

// ---------- security reviews ----------

/** Audit points by distinct firms (reports that name no firm count as one firm together). */
const AUDIT_POINTS = [0, 3, 6, 8] as const;
const BOUNTY_MAX = 4;
const BOUNTY_FULL_USD = 100_000;
const SOURCE_POINTS = 3;

/** The firm of an audit report that names none. */
export const UNNAMED_FIRM = 'Not named';

/** The firms that audit reports name, each once, in the reports' order. */
export function namedFirmsOf(audits: readonly SiteAudit[]): string[] {
  return [...new Set(audits.filter((audit) => audit.firm !== UNNAMED_FIRM).map((audit) => audit.firm))];
}

/** "1 report that names no firm"; null when every report names its firm. */
export function unnamedReportsText(audits: readonly SiteAudit[]): string | null {
  const count = audits.filter((audit) => audit.firm === UNNAMED_FIRM).length;
  return count === 0 ? null : count === 1 ? '1 report that names no firm' : `${count} reports that name no firm`;
}

/**
 * Security reviews, 15: distinct audit firms (8: one 3, two 6, three or more 8), a bug bounty (4,
 * full at $100K or more, in proportion below; 2 when its top reward is not stated) and public
 * source code (3; not known: half).
 */
function reviews(profile: SiteProfile): TrustFactor {
  const named = namedFirmsOf(profile.audits);
  const unnamed = unnamedReportsText(profile.audits);
  const firms = named.length + (unnamed === null ? 0 : 1);
  const audits = AUDIT_POINTS[Math.min(firms, 3)]!;
  const bounty = profile.bugBounty === null ? 0 : profile.bugBounty.maxUsd === null ? BOUNTY_MAX / 2 : BOUNTY_MAX * clamp(profile.bugBounty.maxUsd / BOUNTY_FULL_USD);
  const code = profile.sourceCode ?? null;
  const source = code === null ? SOURCE_POINTS / 2 : code.public ? SOURCE_POINTS : 0;
  const losses: TrustLoss[] = [];
  const auditMax = AUDIT_POINTS[3];
  if (audits < auditMax) losses.push({ points: auditMax - audits, text: firms === 0 ? 'No audit found' : firms === 1 ? 'Audited by only one firm' : 'Audited by only two firms', unknown: false });
  if (bounty < BOUNTY_MAX) {
    const text = profile.bugBounty === null ? 'No bug bounty' : profile.bugBounty.maxUsd === null ? 'Bug bounty states no top reward' : `Bug bounty only up to ${shortUsd(profile.bugBounty.maxUsd)}`;
    losses.push({ points: BOUNTY_MAX - bounty, text, unknown: false });
  }
  if (code === null) losses.push({ points: SOURCE_POINTS / 2, text: 'Whether its source code is public', unknown: true });
  else if (!code.public) losses.push({ points: SOURCE_POINTS, text: 'Source code not public', unknown: false });
  return {
    key: 'reviews',
    label: 'Security reviews',
    points: audits + bounty + source,
    max: TRUST_MAX.reviews,
    why: [
      named.length > 0
        ? `${named.length} audit firm${named.length === 1 ? '' : 's'} (${named.join(', ')})${unnamed === null ? '' : `, plus ${unnamed}`}`
        : unnamed === null
          ? 'No audit found'
          : `Audits: ${unnamed}`,
      profile.bugBounty === null
        ? 'No bug bounty found'
        : profile.bugBounty.maxUsd === null
          ? `Bug bounty on ${profile.bugBounty.platform}, top reward not stated`
          : `Bug bounty up to ${shortUsd(profile.bugBounty.maxUsd)} on ${profile.bugBounty.platform}`,
      code === null ? 'Source code: not known whether it is public' : code.public ? 'Source code public' : 'Source code not public',
    ],
    losses,
  };
}

// ---------- liquidity ----------

/** A pool with this share of its deposits free to withdraw, or more, counts in full. */
export const FREE_FULL = 0.25;

/**
 * Liquidity, 15: whether a deposit can be withdrawn now, pool by pool. A pool with a quarter or
 * more of its deposits not lent out counts in full, a tighter one in proportion; weighted by the
 * dollars in each pool. No pool large enough to list: not known, half.
 */
function liquidity(protocol: string, rates: Pick<SiteRates, 'legs'>): TrustFactor {
  const max = TRUST_MAX.liquidity;
  let supplied = 0;
  let weighted = 0;
  let borrowed = 0;
  const tight: Array<{ symbol: string; free: number; usd: number }> = [];
  for (const leg of rates.legs) {
    if (leg.protocol !== protocol || leg.pool === undefined || leg.pool.suppliedUsd <= 0) continue;
    const usd = leg.pool.suppliedUsd;
    const free = 1 - Math.min(leg.pool.borrowedUsd, usd) / usd;
    supplied += usd;
    borrowed += usd * (1 - free);
    weighted += usd * clamp(free / FREE_FULL);
    if (free < FREE_FULL) tight.push({ symbol: leg.symbol, free, usd });
  }
  if (supplied === 0) {
    return {
      key: 'liquidity',
      label: 'Liquidity',
      points: max / 2,
      max,
      why: ['No pool large enough to be listed on this site'],
      losses: [{ points: max / 2, text: 'Whether a deposit can be withdrawn now: no pool large enough to list', short: 'Whether a deposit can be withdrawn now', unknown: true }],
    };
  }
  const points = (max * weighted) / supplied;
  const why = [`${Math.round((1 - borrowed / Math.max(supplied, 1)) * 100)}% of the ${shortUsd(supplied)} deposited is not lent out`];
  tight.sort((a, b) => b.usd - a.usd);
  const shown = tight.slice(0, 3).map((pool) => `${pool.symbol}: ${Math.round(pool.free * 100)}% of ${shortUsd(pool.usd)}`);
  for (const line of shown) why.push(`${line} free to withdraw`);
  if (tight.length === 0) why.push('Every pool has a quarter or more free');
  const losses: TrustLoss[] = points < max ? [{ points: max - points, text: `Little free to withdraw in some pools (${shown.join('; ')})`, unknown: false }] : [];
  return { key: 'liquidity', label: 'Liquidity', points, max, why, losses };
}

/**
 * A vault provider's liquidity, 15: how fast money can leave its vaults listed on the site. A
 * vault that pays a withdrawal at once counts in full, but where we read how much can leave now
 * (`availableUsd`) it is judged as a lending pool is: in full from `FREE_FULL` of its money, in
 * proportion below. One that queues a withdrawal for its operator to pay, with no deadline on
 * chain (Ember), counts half. Weighted by the dollars in each vault. An exit fee is stated but does not count: it is a cost, not a wait.
 */
function withdrawals(vault: VaultApp, vaults: SiteVault[]): TrustFactor {
  const max = TRUST_MAX.liquidity;
  const listed = vaults.filter((candidate) => candidate.provider === vault.provider && candidate.assetsUsd > 0);
  const held = listed.reduce((sum, candidate) => sum + candidate.assetsUsd, 0);
  if (held === 0) {
    return {
      key: 'liquidity',
      label: 'Withdrawals',
      points: max / 2,
      max,
      why: ['No vault large enough to be listed on this site'],
      losses: [{ points: max / 2, text: 'How fast money can leave: no vault large enough to list', short: 'How fast money can leave', unknown: true }],
    };
  }
  const queued = listed.filter((candidate) => candidate.queue !== null);
  const queuedUsd = queued.reduce((sum, candidate) => sum + candidate.assetsUsd, 0);
  /** The part of its full points a vault that pays at once loses for money lent out. */
  const lentOut = (candidate: SiteVault) => 1 - clamp((candidate.availableUsd ?? candidate.assetsUsd) / candidate.assetsUsd / FREE_FULL);
  const why = [`${shortUsd(held)} in ${listed.length} ${listed.length === 1 ? 'vault' : 'vaults'} listed on this site`];
  if (queued.length > 0) {
    const requests = queued.reduce((sum, candidate) => sum + candidate.queue!.requests, 0);
    // Volo's queue says how many wait, not for how much.
    const waiting = queued.some((candidate) => candidate.queue!.usd === null) ? '' : `, ${shortUsd(queued.reduce((sum, candidate) => sum + candidate.queue!.usd!, 0))},`;
    why.push(`A withdrawal is a request the operator pays out, with no deadline on chain: ${requests} ${requests === 1 ? 'request' : 'requests'}${waiting} waiting now`);
  }
  const instant = listed.filter((candidate) => candidate.queue === null);
  if (instant.length > 0) {
    // A vault that lends its deposits on pays from the apps it lends to, which must have money free.
    const lent = instant.some((candidate) => candidate.allocations !== null);
    why.push(`A withdrawal is paid at once from what the vault holds${lent ? ', as far as the apps it lends to have money free' : ''}`);
  }
  const known = listed.filter((candidate) => candidate.availableUsd != null);
  if (known.length > 0) {
    const available = known.reduce((sum, candidate) => sum + candidate.availableUsd!, 0);
    const total = known.reduce((sum, candidate) => sum + candidate.assetsUsd, 0);
    // Vaults that lend to one market count its idle coins each: at most this much.
    if (available < total * 0.95) why.push(`Up to ${shortUsd(available)} of ${shortUsd(total)} can leave now: the rest is lent out in the markets the vaults use`);
  }
  const exits = listed.filter((candidate) => candidate.exit !== null && candidate.exit.fee > 0);
  if (exits.length > 0) {
    // A vault with no exit fee lets all of it leave free (Ember sets a fee on some vaults only).
    const free = listed.reduce((sum, candidate) => sum + (candidate.exit === null || candidate.exit.fee === 0 ? candidate.assetsUsd : Math.min(candidate.exit.freeUsd, candidate.assetsUsd)), 0);
    const fee = Math.max(...exits.map((candidate) => candidate.exit!.fee));
    why.push(`${upToUsd(free)} of ${shortUsd(held)} can leave without a fee; the rest pays up to ${exitFeeText(fee)}`);
  }
  const waits = (max * (queuedUsd / 2)) / held;
  const tight = (max * instant.reduce((sum, candidate) => sum + candidate.assetsUsd * lentOut(candidate), 0)) / held;
  const losses: TrustLoss[] = [];
  if (waits > 0) losses.push({ points: waits, text: 'Withdrawals wait for the operator to pay them, with no deadline on chain', unknown: false });
  if (tight > 0) losses.push({ points: tight, text: 'Little can leave some vaults now: most of their money is lent out', unknown: false });
  return { key: 'liquidity', label: 'Withdrawals', points: max - waits - tight, max, why, losses };
}

// ---------- size and stability ----------

const SCALE_MAX = 9;
const STABLE_MAX = 6;

/**
 * Size and stability, 15: TVL on a log scale (9: $1M gives 0, $1B all) and its change over 90 days
 * against the change of all of Sui (6 when it kept up with the chain, 0 when it fell to half of
 * where the chain's move would have put it). With less than 90 days of its TVL known (a young app,
 * or one whose series we keep ourselves): not known, half of the 6.
 */
function size(profile: SiteProfile, suiTvl: SiteProfiles['suiTvl']): TrustFactor {
  const scale = SCALE_MAX * clamp((Math.log10(Math.max(profile.tvlUsd, 1)) - 6) / 3);
  const moved = changeOver(profile.tvl, 90, profile.tvlUsd);
  const own = 1 + (moved ?? 0);
  const chain = 1 + (changeOver(suiTvl, 90) ?? 0);
  const stable = moved === null ? STABLE_MAX / 2 : STABLE_MAX * clamp((own / chain - 0.5) / 0.5);
  const change = (ratio: number) => `${ratio >= 1 ? '+' : '−'}${Math.round(Math.abs(ratio - 1) * 100)}%`;
  const losses: TrustLoss[] = [];
  if (scale < SCALE_MAX) losses.push({ points: SCALE_MAX - scale, text: `Holds only ${shortUsd(profile.tvlUsd)}; full points from $1B`, unknown: false });
  if (moved === null) losses.push({ points: STABLE_MAX / 2, text: 'How its size holds up: under 90 days of its TVL known', short: 'How its size holds up', unknown: true });
  else if (stable < STABLE_MAX) losses.push({ points: STABLE_MAX - stable, text: `Its TVL did worse than all of Sui over 90 days (${change(own)} against ${change(chain)})`, unknown: false });
  return {
    key: 'size',
    label: 'Size and stability',
    points: scale + stable,
    max: TRUST_MAX.size,
    why: [
      `Holds ${shortUsd(profile.tvlUsd)}`,
      moved === null ? 'Under 90 days of its TVL known: its change is not judged yet' : `${change(own)} over 90 days; all of Sui ${change(chain)}`,
    ],
    losses,
  };
}

// ---------- price sources ----------

/** Points by the number of price sources: none, one, two, three or more. */
const ORACLE_POINTS = [0, 5, 8, 10] as const;

/** Price sources, 10: one gives 5, two 8, three or more 10. */
function oracles(profile: SiteProfile): TrustFactor {
  const count = profile.oracles.length;
  const points = ORACLE_POINTS[Math.min(count, 3)]!;
  const max = TRUST_MAX.oracles;
  const text = count === 0 ? 'No price source stated' : count === 1 ? `Only one price source (${profile.oracles[0]})` : `Only two price sources (${profile.oracles.join(', ')})`;
  return {
    key: 'oracles',
    label: 'Price sources',
    points,
    max,
    why: [count === 0 ? 'None stated' : profile.oracles.join(', ')],
    losses: points < max ? [{ points: max - points, text, unknown: false }] : [],
  };
}

/**
 * A vault provider's price source, 10: who sets the share price. Worked out on chain from what
 * the vault holds gives all 10; posted by the vault's operator counts as one source, 5, as one
 * oracle does for a lending app, and so does a provider where that is true of some vaults (Volo).
 */
function sharePrice(vault: VaultApp): TrustFactor {
  const posted = vault.sharePrice !== 'holdings';
  const mixed = vault.sharePrice === 'mixed';
  const max = TRUST_MAX.oracles;
  return {
    key: 'oracles',
    label: 'Share price',
    points: posted ? ORACLE_POINTS[1] : max,
    max,
    why: [
      mixed
        ? 'Worked out on chain for some vaults; in others a manager states what the vault is worth, and the contract does not check it'
        : posted
          ? "Posted by the vault's operator, within a set change per update; the contract does not check it against what the vault holds"
          : 'Worked out on chain from what the vault holds',
    ],
    losses: posted ? [{ points: max - ORACLE_POINTS[1], text: mixed ? 'In some vaults a manager states what they are worth; the contract does not check it' : 'Its operator posts the share price; the contract does not check it', unknown: false }] : [],
  };
}

// ---------- income ----------

/** Income, 5: what the app kept from fees over 30 days, on a log scale ($10K gives 0, $1M all). Not reported: half. */
function income(profile: SiteProfile): TrustFactor {
  const max = TRUST_MAX.income;
  const revenue = profile.revenue30dUsd;
  if (revenue === null) {
    return { key: 'income', label: 'Income', points: max / 2, max, why: ['Income not reported'], losses: [{ points: max / 2, text: 'What it earns: income not reported', short: 'What it earns', unknown: true }] };
  }
  const points = max * clamp((Math.log10(Math.max(revenue, 1)) - 4) / 2);
  return {
    key: 'income',
    label: 'Income',
    points,
    max,
    why: [`Kept ${shortUsd(revenue)} of ${shortUsd(profile.fees30dUsd ?? revenue)} in fees over 30 days`],
    losses: points < max ? [{ points: max - points, text: `Kept only ${shortUsd(revenue)} from fees over 30 days`, unknown: false }] : [],
  };
}

/** The level the site shows: 3 blocks (green) from `TRUST_LEVELS.strong`, 2 (yellow) from `fair`, 1 (red) below. */
export function levelOf(total: number): 1 | 2 | 3 {
  return total >= TRUST_LEVELS.strong ? 3 : total >= TRUST_LEVELS.fair ? 2 : 1;
}

/** Points as shown: one decimal, without a trailing ".0" ("4.6", "10"). */
export function pointsText(points: number): string {
  return String(Math.round(points * 10) / 10);
}

function clamp(value: number): number {
  return Math.min(1, Math.max(0, value));
}
