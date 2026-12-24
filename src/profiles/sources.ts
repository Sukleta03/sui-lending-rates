import type { AppId } from '../model.ts';
import type { VaultApp } from './types.ts';

/** Where an app is on DefiLlama: its listing and the parent that groups its products. */
export interface ProfileSource {
  slug: string;
  parent: string;
  /** A vault provider (on /vaults) rather than a lending app. */
  vault?: VaultApp;
}

/** Apps DefiLlama does not list on their own: they are profiled from our own reads (`own.ts`). */
export type OwnProfiledApp = 'deepbook-margin';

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
  ember: { slug: 'ember', parent: 'ember', vault: { provider: 'ember', sharePrice: 'operator' } },
  haedal: { slug: 'haedal-lending-vault', parent: 'haedal', vault: { provider: 'haedal', sharePrice: 'holdings' } },
  'navi-vaults': { slug: 'navi-curator', parent: 'navi-protocol', vault: { provider: 'navi', sharePrice: 'holdings' } },
  bucket: { slug: 'bucket-protocol-v2', parent: 'bucket-protocol', vault: { provider: 'bucket', sharePrice: 'holdings' } },
  volo: { slug: 'volo-vault', parent: 'navi-protocol', vault: { provider: 'volo', sharePrice: 'mixed' } },
} satisfies Record<Exclude<AppId, OwnProfiledApp>, ProfileSource>;
