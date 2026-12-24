import type { AppId, VaultAppId } from '../model.ts';
import type { VaultApp } from './types.ts';

/** Where an app is on DefiLlama: its listing and the parent that groups its products. */
export interface ProfileSource {
  slug: string;
  parent: string;
}

/**
 * Apps DefiLlama does not list on their own: they are profiled from our own reads (`own.ts`).
 * DeepBook Margin is missing there; Volo's listing counts its SUI staking together with its vaults.
 */
export type OwnProfiledApp = 'deepbook-margin' | 'volo';

/** The apps whose vaults are on /vaults, by the id of their profile. */
export const VAULT_PROFILES: Readonly<Record<string, VaultApp>> = {
  ember: { provider: 'ember', sharePrice: 'operator' },
  haedal: { provider: 'haedal', sharePrice: 'holdings' },
  'navi-vaults': { provider: 'navi', sharePrice: 'holdings' },
  bucket: { provider: 'bucket', sharePrice: 'holdings' },
  volo: { provider: 'volo', sharePrice: 'mixed' },
} satisfies Record<VaultAppId, VaultApp>;

/** Where each app is on DefiLlama: its listing and the parent that groups its products. */
export const PROFILE_SOURCES: Readonly<Record<string, ProfileSource>> = {
  navi: { slug: 'navi-lending', parent: 'navi-protocol' },
  suilend: { slug: 'suilend', parent: 'suilend-protocol' },
  scallop: { slug: 'scallop-lend', parent: 'scallop' },
  // Listed on its own, without a parent.
  current: { slug: 'current', parent: 'current' },
  // A lending app on several chains: its profile shows the Sui part.
  fluid: { slug: 'fluid-lending', parent: 'fluid' },
  // Vault providers. Ember is on several chains and has no parent; NAVI's vaults are its
  // "NAVI Curator" listing; Bucket is profiled as its whole V2 protocol, savings pool included.
  ember: { slug: 'ember', parent: 'ember' },
  haedal: { slug: 'haedal-lending-vault', parent: 'haedal' },
  'navi-vaults': { slug: 'navi-curator', parent: 'navi-protocol' },
  bucket: { slug: 'bucket-protocol-v2', parent: 'bucket-protocol' },
} satisfies Record<Exclude<AppId, OwnProfiledApp>, ProfileSource>;
