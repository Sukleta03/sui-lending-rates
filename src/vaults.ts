import type { SuiGrpcClient } from './chain/client.ts';
import { ObjectError } from '@mysten/sui/client';
import { describeError } from './chain/errors.ts';
import { readJsonObjects } from './chain/objects.ts';
import type { CoinDecimals, VaultSnapshot } from './model.ts';
import { emberWithdrawalFee, emberWithdrawalFeeId } from './tokens/ember.ts';
import { VAULT_PROVIDERS, type VaultToken } from './tokens/vault-providers.ts';

/**
 * The vaults whose shares are `found` (`findVaultTokens`), with what each holds and how money
 * gets in and out. Their yields are the token rates'. A vault that cannot be read is reported and
 * left out. `nowMs` is the moment the vaults are read for.
 */
export async function readVaults(
  client: SuiGrpcClient,
  found: readonly VaultToken[],
  decimals: CoinDecimals,
  nowMs: number,
): Promise<{ vaults: VaultSnapshot[]; problems: string[] }> {
  const problems: string[] = [];
  const [jsons, decimalsOf] = await Promise.all([
    readJsonObjects(client, found.flatMap((token) => token.stateIds)),
    decimals([...new Set(found.map((token) => token.baseCoinType))]),
  ]);
  const vaults: VaultSnapshot[] = [];
  let offset = 0;
  found.forEach((token) => {
    const vaultId = token.stateIds[0]!;
    const states = jsons.slice(offset, offset + token.stateIds.length);
    offset += token.stateIds.length;
    try {
      for (const json of states) if (json instanceof Error) throw json;
      const coinDecimals = decimalsOf.get(token.baseCoinType);
      if (coinDecimals === undefined) throw new Error(`no decimals for ${token.baseCoinType}`);
      vaults.push(VAULT_PROVIDERS[token.provider].describe(vaultId, { deposit: token.baseCoinType, share: token.coinType }, states[0], coinDecimals, token, states, nowMs));
    } catch (error) {
      problems.push(`vault ${vaultId}: ${describeError(error)}`);
    }
  });
  await addEmberExitFees(client, vaults, problems);
  return { vaults, problems };
}

/**
 * Ember's fee on withdrawals, kept in a dynamic field of each vault, as the vault's exit: every
 * withdrawal pays it, so nothing leaves free. A vault without the field has none. One request.
 */
async function addEmberExitFees(client: SuiGrpcClient, vaults: VaultSnapshot[], problems: string[]): Promise<void> {
  const ember = vaults.filter((vault) => vault.provider === 'ember');
  if (ember.length === 0) return;
  let fields: Array<unknown | Error>;
  try {
    fields = await readJsonObjects(client, ember.map((vault) => emberWithdrawalFeeId(vault.vaultId)));
  } catch (error) {
    problems.push(`ember withdrawal fees not read: ${describeError(error)}`);
    return;
  }
  ember.forEach((vault, i) => {
    const field = fields[i];
    // A vault that never set a fee has no such field: the node answers that it is not found.
    if (field instanceof ObjectError && field.reason === 'notFound') return;
    try {
      if (field instanceof Error) throw field;
      const fee = emberWithdrawalFee(field, problems, `vault ${vault.vaultId}`);
      if (fee > 0) vault.exit = { freeCoins: 0, fee };
    } catch (error) {
      problems.push(`vault ${vault.vaultId} withdrawal fee: ${describeError(error)}`);
    }
  });
}
