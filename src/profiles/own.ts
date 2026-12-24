import { DAY_MS } from '../math/time.ts';
import type { Snapshot } from '../model.ts';
import type { SiteVault } from '../site/types.ts';
import { PROFILE_FACTS } from './facts.ts';
import { type OwnProfiledApp, VAULT_PROFILES } from './sources.ts';
import type { SiteProfile } from './types.ts';
import { VOLO_MULTIPLY_ID, VOLO_PRIME_ID } from '../tokens/volo-vault.ts';

/** What is kept by hand about an app profiled from our own reads. */
interface OwnProfile {
  name: string;
  sourceUrl: string;
  sourceName: string;
  websiteUrl: string;
  twitter: string | null;
  token: string | null;
  liveSinceMs: number;
  teamSinceMs: number | null;
  oracles: string[];
  /** A vault provider: the ids of its vaults, which together are its size. */
  vaults?: string[];
}

/**
 * Profiles of apps DefiLlama does not list on their own (DeepBook Margin: DefiLlama has only
 * DeepBook's order books; Volo's vaults: its listing is mostly Volo's SUI staking). Their size
 * comes from our own reads of the chain, one point a day, so the history grows from the first run;
 * the rest from `facts.ts` and the lines below.
 */
export const OWN_PROFILES: Readonly<Record<string, OwnProfile>> = {
  'deepbook-margin': {
    name: 'DeepBook Margin',
    sourceUrl: 'https://docs.sui.io/standards/deepbook-margin',
    sourceName: 'Docs',
    websiteUrl: 'https://deepbook.xyz',
    twitter: 'DeepBookonSui',
    token: 'DEEP',
    // The margin registry was created on 13 January 2026 (its first transaction on chain).
    liveSinceMs: Date.UTC(2026, 0, 13),
    // DeepBook's order books, the team's first product: first day of TVL on DefiLlama (defillama.com/protocol/deepbook).
    teamSinceMs: Date.UTC(2023, 6, 21),
    oracles: ['Pyth'],
  },
  volo: {
    name: 'Volo Vaults',
    sourceUrl: 'https://volosui.gitbook.io/volo/volo-vaults',
    sourceName: 'Docs',
    websiteUrl: 'https://www.volosui.com/vaults',
    twitter: 'volo_sui',
    token: null,
    // The vault package was published and its first vault created on 29 July 2025.
    liveSinceMs: Date.UTC(2025, 6, 29),
    // Volo's SUI staking, the team's first product: first day of TVL on DefiLlama (defillama.com/protocol/volo-vault).
    teamSinceMs: Date.UTC(2023, 9, 29),
    // Not rated for a vault provider: who sets the share price is.
    oracles: [],
    vaults: [VOLO_MULTIPLY_ID, VOLO_PRIME_ID],
  },
} satisfies Record<OwnProfiledApp, OwnProfile>;

/** Days of size history kept, as for DefiLlama's series. */
export const KEPT_DAYS = 400;

/** What an app holds net of loans (TVL, as DefiLlama counts it) and lends out, in dollars. */
export interface AppTotals {
  tvlUsd: number;
  borrowedUsd: number;
}

/**
 * Each app's totals from a snapshot: over reserves with a trusted price, and for a vault provider
 * of `OWN_PROFILES` over its vaults on the site, once all of them are read: part of them would pass
 * for its whole size until the next day's run.
 */
export function appTotals(reserves: Snapshot['reserves'], vaults: readonly Pick<SiteVault, 'id' | 'assetsUsd'>[]): Map<string, AppTotals> {
  const totals = new Map<string, AppTotals>();
  for (const reserve of reserves) {
    if (!reserve.priceTrusted || !(reserve.priceUsd > 0)) continue;
    const total = totals.get(reserve.protocol) ?? { tvlUsd: 0, borrowedUsd: 0 };
    total.tvlUsd += Math.max(0, reserve.supplied - reserve.borrowed) * reserve.priceUsd;
    total.borrowedUsd += reserve.borrowed * reserve.priceUsd;
    totals.set(reserve.protocol, total);
  }
  for (const [id, own] of Object.entries(OWN_PROFILES)) {
    if (own.vaults === undefined) continue;
    const shown = vaults.filter((vault) => own.vaults!.includes(vault.id));
    if (shown.length === own.vaults.length) totals.set(id, { tvlUsd: shown.reduce((sum, vault) => sum + vault.assetsUsd, 0), borrowedUsd: 0 });
  }
  return totals;
}

/** Whether an app is profiled as a lending app or as a provider of vaults, and as which. */
export function profileKind(id: string): Pick<SiteProfile, 'category' | 'vault'> {
  const vault = VAULT_PROFILES[id];
  return vault === undefined ? { category: 'lending' } : { category: 'vaults', vault };
}

/**
 * One app's profile from our totals, its series continued from the profile written before, unless
 * that one came from another source.
 */
export function ownProfile(id: string, totals: AppTotals, before: SiteProfile | undefined, nowMs: number): SiteProfile {
  const own = OWN_PROFILES[id];
  if (own === undefined) throw new Error(`${id}: not an app profiled from our own reads`);
  const facts = PROFILE_FACTS[id];
  const day = Math.floor(nowMs / DAY_MS) * DAY_MS;
  const tvlUsd = Math.round(totals.tvlUsd);
  const tvl: Array<[number, number]> = [...(before?.sourceUrl === own.sourceUrl ? before.tvl : []).filter(([atMs]) => atMs !== day && atMs >= day - KEPT_DAYS * DAY_MS), [day, tvlUsd]];
  return {
    id,
    name: own.name,
    sourceUrl: own.sourceUrl,
    sourceName: own.sourceName,
    websiteUrl: own.websiteUrl,
    twitter: own.twitter,
    token: own.token,
    liveSinceMs: own.liveSinceMs,
    teamSinceMs: own.teamSinceMs,
    timelock: facts?.timelock ?? null,
    sourceCode: facts?.sourceCode ?? null,
    tvlUsd,
    borrowedUsd: Math.round(totals.borrowedUsd),
    tvl,
    fees30dUsd: null,
    revenue30dUsd: null,
    audits: facts?.audits ?? [],
    bugBounty: facts?.bugBounty ?? null,
    incidents: facts?.incidents ?? [],
    oracles: own.oracles,
    raises: [],
    notes: facts?.notes ?? [],
    ...profileKind(id),
    control: before?.control ?? null,
    changes: before?.changes ?? [],
  };
}
