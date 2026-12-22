import { describeError } from '../../chain/errors.ts';
import type { TypeIndex } from '../../chain/history.ts';
import { keptForAnHour } from '../../chain/kept.ts';
import { FLUID_LENDING_PACKAGE, FLUID_LIQUIDITY_PACKAGE, FLUID_VAULT_PACKAGE } from './constants.ts';

interface Found {
  id: string;
  type: string;
}

interface FluidObjects {
  registryId: string;
  reserves: Found[];
  vaults: Found[];
  fTokens: string[];
}

const keptObjects = keptForAnHour<FluidObjects>();

/**
 * The registry, every coin, vault and fToken, by type. When the index fails the last finding is
 * used and the failure is reported; with none yet the read fails.
 */
export async function discoverFluid(index: TypeIndex, nowMs: number, problems: string[]): Promise<FluidObjects> {
  const objects = await keptObjects(nowMs, async () => {
    const [registries, reserves, vaults, fTokens] = await Promise.all([
      index.objectsOfType(`${FLUID_LIQUIDITY_PACKAGE}::registry::Registry`),
      index.objectsOfType(`${FLUID_LIQUIDITY_PACKAGE}::reserve::TokenReserve`),
      index.objectsOfType(`${FLUID_VAULT_PACKAGE}::vault_market::VaultMarket`),
      index.objectsOfType(`${FLUID_LENDING_PACKAGE}::lending_state::LendingState`),
    ]);
    if (registries.length !== 1) throw new Error(`expected one liquidity registry, found ${registries.length}`);
    const found = (objects: Array<{ address: string; type: string }>) => objects.map((object) => ({ id: object.address, type: object.type }));
    return { registryId: registries[0]!.address, reserves: found(reserves), vaults: found(vaults), fTokens: fTokens.map((object) => object.address) };
  });
  if (!objects.failed) return objects.value;
  if (objects.value === undefined) throw new Error(`fluid objects not found by type: ${describeError(objects.error)}`);
  problems.push(`fluid objects not found by type, last finding used: ${describeError(objects.error)}`);
  return objects.value;
}
