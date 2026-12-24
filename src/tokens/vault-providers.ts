import type { EventIndex, TypeIndex } from '../chain/history.ts';
import { VAULT_PROVIDER_IDS, type VaultProvider, type VaultSnapshot } from '../model.ts';
import { bucketSaving, bucketSavingTokens } from './bucket-saving.ts';
import { emberTokens, emberVault } from './ember.ts';
import { haedalVault, haedalVaultTokens } from './haedal-vault.ts';
import { naviVault, naviVaultTokens } from './navi-vault.ts';
import type { TrackedToken } from './rates.ts';
import { voloVault, voloVaultTokens } from './volo-vault.ts';

/** Where vaults and their share prices are looked for. */
export type VaultIndex = TypeIndex & EventIndex;

export interface VaultProviderReader {
  /** Every vault of the provider as a tracked token: its share against its deposit coin. */
  find: (index: VaultIndex, nowMs: number, problems: string[]) => Promise<TrackedToken[]>;
  /** What one vault holds and how money gets in and out, from its object; `token` and all its `states` where the object does not say what it holds (Volo). */
  describe: (vaultId: string, coins: { deposit: string; share: string }, json: unknown, decimals: number, token: TrackedToken, states: unknown[], nowMs: number) => VaultSnapshot;
}

/** Every vault provider: how its vaults are found and how one is read. */
export const VAULT_PROVIDERS: Record<VaultProvider, VaultProviderReader> = {
  ember: { find: emberTokens, describe: emberVault },
  haedal: { find: haedalVaultTokens, describe: haedalVault },
  navi: { find: naviVaultTokens, describe: naviVault },
  bucket: { find: bucketSavingTokens, describe: bucketSaving },
  volo: { find: voloVaultTokens, describe: voloVault },
};

/** A vault's share as a tracked token, with whose vault it is. */
export type VaultToken = TrackedToken & { provider: VaultProvider };

/**
 * The shares of every provider's vaults, found by type (Volo's by id), each finding kept an hour. A provider
 * whose vaults cannot be found is reported.
 */
export async function findVaultTokens(index: VaultIndex, nowMs: number, problems: string[]): Promise<VaultToken[]> {
  const found: VaultToken[] = [];
  for (const provider of VAULT_PROVIDER_IDS) {
    for (const token of await VAULT_PROVIDERS[provider].find(index, nowMs, problems)) found.push({ ...token, provider });
  }
  return found;
}
