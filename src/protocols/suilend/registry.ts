import { bcs } from '@mysten/sui/bcs';
import { coinTypeTail } from '../../chain/coin-type.ts';
import type { SuilendMarketRef } from './reserve.ts';

/**
 * One entry of the registry table `Table<TypeName, ID>`: the market's marker type and its
 * object id, both BCS-encoded.
 */
export function parseRegistryEntry(nameBcs: Uint8Array, valueBcs: Uint8Array): SuilendMarketRef {
  // `TypeName` is a struct with a single string field, so it encodes as that string.
  const marketType = bcs.string().parse(nameBcs);
  const id = bcs.Address.parse(valueBcs);
  return { id, label: coinTypeTail(marketType) };
}
