import { describeError } from '../chain/errors.ts';
import { DAY_MS } from '../math/time.ts';
import { UNNAMED_FIRM } from '../site/trust.ts';
import { PROFILE_FACTS } from './facts.ts';
import { KEPT_DAYS } from './own.ts';
import { PROFILE_SOURCES, type ProfileSource } from './sources.ts';
import type { SiteAudit, SiteIncident, SiteProfile, SiteProfiles, SiteRaise } from './types.ts';

/**
 * Profiles of the apps (lending apps and vault providers) from DefiLlama's public API (no key): TVL and its history, fees,
 * audits, price sources, incidents and funding. Facts DefiLlama lacks (named audits, bug
 * bounties) come from `facts.ts`, each with its source.
 */
const API = 'https://api.llama.fi';

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

/** Parts of a profile that come from a request of their own, which can fail on its own. */
export type ProfilePart = 'incidents' | 'raises' | 'fees30dUsd' | 'revenue30dUsd';

/**
 * The first day a series of DefiLlama's (`[{ date: seconds, totalLiquidityUSD }]`) holds money, in
 * ms; null without one.
 */
function firstTvlDayOf(series: unknown): number | null {
  if (!Array.isArray(series)) return null;
  for (const point of series) {
    const p = record(point);
    if (Number(p.totalLiquidityUSD) > 0 && Number.isFinite(Number(p.date))) return Number(p.date) * 1000;
  }
  return null;
}

/**
 * Every app's profile; an app that cannot be read is left out and reported. A part whose own
 * request failed is reported and listed in `unread` by app, so the last known value can be kept
 * in its place rather than an empty one.
 */
export async function readProfiles(
  fetchImpl: Fetch = fetch,
  nowMs = Date.now(),
): Promise<{ profiles: SiteProfiles; problems: string[]; unread: Map<string, ProfilePart[]> }> {
  const get = async (path: string): Promise<unknown> => {
    const response = await fetchImpl(`${API}${path}`, { signal: AbortSignal.timeout(30_000) });
    if (!response.ok) throw new Error(`DefiLlama ${path}: HTTP ${response.status}`);
    return response.json();
  };
  const problems: string[] = [];
  const hacks = await get('/hacks').catch((error: unknown) => {
    problems.push(`incidents: ${describeError(error)}`);
    return null;
  });
  const suiTvl = await get('/v2/historicalChainTvl/Sui')
    .then((json) => chainTvlOf(json, nowMs))
    .catch((error: unknown) => {
      problems.push(`Sui TVL: ${describeError(error)}`);
      return [];
    });
  const protocols: SiteProfile[] = [];
  const unread = new Map<string, ProfilePart[]>();
  for (const [id, source] of Object.entries(PROFILE_SOURCES)) {
    const missing: ProfilePart[] = Array.isArray(hacks) ? [] : ['incidents'];
    const part = (path: string, name: ProfilePart) =>
      get(path).catch((error: unknown) => {
        problems.push(`${id} ${name}: ${describeError(error)}, last known kept where there is one`);
        missing.push(name);
        return null;
      });
    try {
      const [listing, parent, fees, revenue] = await Promise.all([
        get(`/protocol/${source.slug}`),
        part(`/protocol/${source.parent}`, 'raises'),
        part(`/summary/fees/${source.slug}?dataType=dailyFees`, 'fees30dUsd'),
        part(`/summary/fees/${source.slug}?dataType=dailyRevenue`, 'revenue30dUsd'),
      ]);
      protocols.push(profileOf(id, source, listing, parent, fees, revenue, Array.isArray(hacks) ? hacks : []));
      if (missing.length > 0) unread.set(id, missing);
    } catch (error) {
      problems.push(`${id}: ${describeError(error)}`);
    }
  }
  return { profiles: { updatedAtMs: nowMs, suiTvl, protocols }, problems, unread };
}

/** The chain's TVL by day over the days a profile keeps. */
export function chainTvlOf(json: unknown, nowMs: number): Array<[number, number]> {
  if (!Array.isArray(json)) throw new Error('Sui TVL: not a list');
  return json
    .map((point): [number, number] => {
      const p = record(point);
      return [Number(p.date) * 1000, Math.round(Number(p.tvl))];
    })
    .filter(([atMs, usd]) => Number.isFinite(atMs) && Number.isFinite(usd) && atMs >= nowMs - KEPT_DAYS * DAY_MS);
}

/** One app's profile from DefiLlama's answers. */
export function profileOf(
  id: string,
  source: ProfileSource,
  listingJson: unknown,
  parentJson: unknown,
  feesJson: unknown,
  revenueJson: unknown,
  hacksJson: unknown[],
): SiteProfile {
  const listing = record(listingJson);
  const parent = parentJson === null ? {} : record(parentJson);
  const facts = PROFILE_FACTS[id];

  // An app on several chains (Fluid) is shown by its Sui part: its listing totals every chain.
  const manyChains = Array.isArray(listing.chains) && listing.chains.length > 1;
  const suiSeries = record(record(listing.chainTvls).Sui).tvl;
  const tvl: Array<[number, number]> = (Array.isArray(suiSeries) ? suiSeries : Array.isArray(listing.tvl) ? listing.tvl : [])
    .map((point): [number, number] => {
      const p = record(point);
      return [Number(p.date) * 1000, Math.round(Number(p.totalLiquidityUSD))];
    })
    .filter(([atMs, usd]) => Number.isFinite(atMs) && Number.isFinite(usd));
  const current = record(listing.currentChainTvls ?? {});
  const tvlUsd = Number(current.Sui ?? tvl[tvl.length - 1]?.[1] ?? 0);
  const borrowedUsd = Number(current['Sui-borrowed'] ?? current.borrowed ?? 0);

  const listedAudits = Number(listing.audits ?? 0);
  const links = Array.isArray(listing.audit_links) ? listing.audit_links.map(String) : [];
  // Named audits where they are known; otherwise as many as DefiLlama counts, with its links.
  const audits: SiteAudit[] =
    facts?.audits !== undefined && facts.audits.length > 0
      ? facts.audits
      : Array.from({ length: Math.max(listedAudits, links.length) }, (_, i) => ({ firm: UNNAMED_FIRM, date: null, scope: null, url: links[i] ?? null }));

  const breakdown = Array.isArray(listing.oraclesBreakdown) ? listing.oraclesBreakdown.map((entry) => String(record(entry).name)) : [];
  // Sources kept by hand replace DefiLlama's, which for an app on several chains can be another chain's (Fluid: Chainlink).
  const oracles = facts?.oracles?.names ?? [...new Set([...(Array.isArray(listing.oracles) ? listing.oracles.map(String) : []), ...breakdown])];

  const listingId = String(listing.id ?? '');
  const parentId = String(listing.parentProtocol ?? '');
  const own = facts?.incidents ?? [];
  const incidents: SiteIncident[] = hacksJson
    .map(record)
    .filter((hack) => (listingId !== '' && String(hack.defillamaId) === listingId) || (parentId !== '' && hack.parentProtocolId === parentId))
    // One kept by hand is told in our words, with its source, and not counted twice.
    .filter((hack) => !own.some((incident) => sameIncident(incident, hack, listingId, parentId)))
    .map((hack) => ({
      atMs: Number(hack.date) * 1000,
      product: String(hack.name ?? ''),
      // This app itself only on Sui: Fluid's Sui contracts are not its EVM contracts.
      inLending: listingId !== '' && String(hack.defillamaId) === listingId && (!Array.isArray(hack.chain) || hack.chain.includes('Sui')),
      lossUsd: Number(hack.amount ?? 0),
      returnedUsd: hack.returnedFunds == null ? null : Number(hack.returnedFunds),
      what: [hack.classification, hack.technique].filter((part) => typeof part === 'string' && part !== '').join(': '),
      description: typeof hack.description === 'string' ? hack.description : '',
    }))
    .concat(own)
    .sort((a, b) => b.atMs - a.atMs);

  const raises: SiteRaise[] = (Array.isArray(parent.raises) ? parent.raises : Array.isArray(listing.raises) ? listing.raises : [])
    .map(record)
    .map((raise) => ({
      atMs: Number(raise.date) * 1000,
      amountUsd: typeof raise.amount === 'number' ? raise.amount * 1_000_000 : null,
      round: typeof raise.round === 'string' && raise.round !== '' ? raise.round : null,
      investors: [...(Array.isArray(raise.leadInvestors) ? raise.leadInvestors : []), ...(Array.isArray(raise.otherInvestors) ? raise.otherInvestors : [])].map(String),
    }))
    .sort((a, b) => b.atMs - a.atMs);

  const total30d = (json: unknown) => {
    if (json === null) return null;
    const answer = record(json);
    // Every chain's total would read as Sui income: unknown rather than that.
    if (manyChains) return suiTotal30d(answer.totalDataChartBreakdown);
    const value = answer.total30d;
    return typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : null;
  };
  const liveSinceMs = tvl[0]?.[0] ?? null;
  // The team's earliest product on any chain: the parent listing's series, or the listing's own when it has no parent.
  const teamSinceMs = firstTvlDayOf(parent.tvl) ?? firstTvlDayOf(listing.tvl);
  return {
    id,
    name: typeof listing.name === 'string' ? listing.name : id,
    sourceUrl: `https://defillama.com/protocol/${source.slug}`,
    websiteUrl: typeof listing.url === 'string' ? listing.url : null,
    twitter: typeof listing.twitter === 'string' ? listing.twitter : null,
    token: typeof listing.symbol === 'string' && listing.symbol !== '-' ? listing.symbol : null,
    liveSinceMs,
    teamSinceMs: teamSinceMs !== null && liveSinceMs !== null && teamSinceMs < liveSinceMs ? teamSinceMs : null,
    timelock: facts?.timelock ?? null,
    sourceCode: facts?.sourceCode ?? null,
    tvlUsd: Math.round(tvlUsd),
    borrowedUsd: Math.round(borrowedUsd),
    tvl,
    fees30dUsd: total30d(feesJson),
    revenue30dUsd: total30d(revenueJson),
    audits,
    bugBounty: facts?.bugBounty ?? null,
    incidents,
    oracles,
    ...(facts?.oracles !== undefined ? { oraclesUrl: facts.oracles.url } : {}),
    raises,
    notes: facts?.notes ?? [],
    category: source.vault === undefined ? 'lending' : 'vaults',
    ...(source.vault !== undefined ? { vault: source.vault } : {}),
    control: null,
    changes: [],
  };
}

/**
 * The Sui part of a fees answer over the 30 days up to its last day: `[[day, { chain: { listing:
 * usd } }]]`, day in seconds. `null` when the answer has no breakdown by chain or no day has a
 * Sui part.
 */
function suiTotal30d(breakdown: unknown): number | null {
  if (!Array.isArray(breakdown) || breakdown.length === 0) return null;
  const days: Array<[number, Record<string, unknown>]> = [];
  for (const entry of breakdown) {
    if (!Array.isArray(entry) || !Number.isFinite(Number(entry[0]))) return null;
    days.push([Number(entry[0]), record(entry[1])]);
  }
  const last = Math.max(...days.map(([day]) => day));
  let total = 0;
  let seen = false;
  // By date, not by count: missing days must not stretch the window.
  for (const [day, chains] of days) {
    if (day <= last - 30 * 86_400 || !('Sui' in chains)) continue;
    seen = true;
    for (const usd of Object.values(record(chains.Sui))) total += Number(usd) || 0;
  }
  return seen ? Math.round(total) : null;
}

function record(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
}

/** How far apart two reports of one incident may date it. */
const SAME_INCIDENT_MS = 14 * DAY_MS;

/** Whether DefiLlama's `hack` of this app or its team is the incident kept by hand as `own`: the same days. */
function sameIncident(own: SiteIncident, hack: Record<string, unknown>, listingId: string, parentId: string): boolean {
  const theirs = (listingId !== '' && String(hack.defillamaId) === listingId) || (parentId !== '' && hack.parentProtocolId === parentId);
  return theirs && Math.abs(Number(hack.date) * 1000 - own.atMs) <= SAME_INCIDENT_MS;
}
