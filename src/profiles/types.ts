import type { VaultProvider } from '../model.ts';
import type { SiteLicense } from '../site/types.ts';

/**
 * What the site shows about each lending app, to judge how far to trust it: size and its history,
 * income, security reviews, incidents, price sources and funding. Written to
 * `site/public/protocols.json` by `npm run profiles` (and by the collector once a day); the
 * liquidity part of the score comes from the live rates instead.
 */
export interface SiteProfiles {
  /** The terms anyone may reuse the file on, and the parts that are not ours. Missing in files written before it was added. */
  license?: SiteProfilesLicense;
  updatedAtMs: number;
  /** TVL of all of Sui day by day, the last 400 days: [day start in ms, dollars]. A fall shared by the whole chain is the market's, not the app's. */
  suiTvl: Array<[number, number]>;
  protocols: SiteProfile[];
}

/**
 * The terms of protocols.json: the app facts under CC BY 4.0, except the parts in `excluded`,
 * which belong to their source and are credited to it.
 */
export interface SiteProfilesLicense extends SiteLicense {
  excluded: Array<{
    /** What is not ours: "Incident summaries (protocols[].incidents[].what and .description, where there is no .url)". */
    part: string;
    /** Whose it is: "DefiLlama". */
    owner: string;
    /** Where to credit it. */
    url: string;
  }>;
}

export interface SiteProfile {
  /** The app's id as the rest of the site uses it, e.g. `navi` or `navi-vaults`. */
  id: string;
  name: string;
  /** DefiLlama's page for it, the source of most of what follows. */
  sourceUrl: string;
  /** What `sourceUrl` is, where it is not DefiLlama (an app DefiLlama does not list on its own). */
  sourceName?: string;
  websiteUrl: string | null;
  twitter: string | null;
  /** Governance or reward token, when it has one. */
  token: string | null;
  /** Since when it holds deposits (its first day of TVL on DefiLlama). */
  liveSinceMs: number | null;
  /**
   * Since when its team runs an app holding deposits, where that is earlier than `liveSinceMs`:
   * the first day of TVL of the team's earliest product (DefiLlama's parent listing, every chain).
   * Null or missing: the team is as old as this app, as far as is known.
   */
  teamSinceMs?: number | null;
  /**
   * Admin changes that wait in a timelock before they apply, where one was found (kept by hand in
   * `facts.ts`, with its source). Null or missing: none was found, changes apply at once.
   */
  timelock?: { settings: boolean; upgrades: boolean; url: string } | null;
  /** Whether the source code of its contracts is public (kept by hand, with its source). Null or missing: not known. */
  sourceCode?: { public: boolean; url: string } | null;
  /** Deposits net of loans as DefiLlama counts them (TVL), and the loans, in dollars. */
  tvlUsd: number;
  borrowedUsd: number;
  /** TVL day by day: [day start in ms, dollars]. */
  tvl: Array<[number, number]>;
  /** Fees paid by users and the protocol's own share of them over the last 30 days, in dollars. */
  fees30dUsd: number | null;
  revenue30dUsd: number | null;
  audits: SiteAudit[];
  bugBounty: SiteBounty | null;
  incidents: SiteIncident[];
  /** Price sources its markets use. */
  oracles: string[];
  /** The source of `oracles` where they are kept by hand in `facts.ts` instead of DefiLlama's. */
  oraclesUrl?: string;
  raises: SiteRaise[];
  /** Facts that need a sentence rather than a number (who can upgrade the contracts, and so on). */
  notes: Array<{ text: string; url: string | null }>;
  /** What kind of app it is; the apps page groups by it. */
  category: AppCategory;
  /** For a vault provider: which vaults on the site are its, and who sets their share price. */
  vault?: VaultApp;
  /** Who can change its settings and its code, read from the chain; `null` until read once. */
  control: SiteControl | null;
  /** What its admins did lately, newest first, read from the chain. */
  changes: SiteChange[];
}

export type AppCategory = 'lending' | 'vaults';

/**
 * A provider of the vaults on /vaults. Its share price is either posted by an operator
 * (`operator`: Ember) or worked out on chain from what the vault holds (`holdings`: Haedal,
 * NAVI, Bucket); `mixed` where that differs from vault to vault (Volo).
 */
export interface VaultApp {
  /** `SiteVault['provider']` of its vaults in the rates. */
  provider: VaultProvider;
  sharePrice: 'operator' | 'holdings' | 'mixed';
}

/** Who signs a kind of admin action: one plain key, or a multisig needing `threshold` of `keys`. */
export interface SiteSigners {
  address: string;
  kind: 'single' | 'multisig' | 'unknown';
  /** Weight needed to sign and the keys that can sign (each weighing one, as seen so far). */
  threshold: number | null;
  keys: number | null;
  /** The transaction the setup was read from; empty, with `atMs` 0, when none was read. */
  digest: string;
  atMs: number;
  /** What it may do, for an address an app names in its own objects ("Vault operator"); absent for a cap holder. */
  role?: string;
}

export interface SiteControl {
  /** Holders of the admin keys that change settings (limits, rates, prices, pauses). */
  settings: SiteSigners[];
  /** Who published the current code: the holder of the right to upgrade it. */
  upgrades: SiteSigners | null;
  /** How many times the code has been published, the first time included. */
  codeVersion: number | null;
  readAtMs: number;
}

export interface SiteChangeAction {
  /** A key of `CHANGE_KINDS` (src/profiles/change-kinds.ts). */
  kind: string;
  /** Coin types it touched, where the call names them. */
  coins: string[];
}

export interface SiteChange {
  atMs: number;
  digest: string;
  ok: boolean;
  actions: SiteChangeAction[];
  /** Functions called that have no plain description yet. */
  functions?: string[];
}

export interface SiteAudit {
  firm: string;
  /** "2024-03" or "2024"; `null` when not stated. */
  date: string | null;
  scope: string | null;
  url: string | null;
}

export interface SiteBounty {
  platform: string;
  maxUsd: number | null;
  url: string | null;
}

export interface SiteIncident {
  atMs: number;
  /** The product hit, as DefiLlama or its team names it. */
  product: string;
  /** False when it hit another product of the same team, or this app on another chain than Sui. */
  inLending: boolean;
  lossUsd: number;
  /** Lost money returned, where known. */
  returnedUsd: number | null;
  what: string;
  description: string;
  /** Where an incident kept by hand was read; absent for DefiLlama's. */
  url?: string;
}

export interface SiteRaise {
  atMs: number;
  amountUsd: number | null;
  round: string | null;
  investors: string[];
}
