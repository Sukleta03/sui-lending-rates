import { normalizeStructTag } from '@mysten/sui/utils';

/**
 * One spelling per coin across all protocols: `0x` plus the full 64-digit address, e.g.
 * `0x0000…0002::sui::SUI`. Protocols store the same coin as `2::sui::SUI`, `0x2::sui::SUI`
 * or zero-padded without the prefix.
 */
export function canonicalCoinType(coinType: string): string {
  return normalizeStructTag(coinType);
}

/** Last segment of the type, used as a symbol when a coin has no metadata. */
export function coinTypeTail(coinType: string): string {
  const withoutTypeArgs = coinType.split('<')[0] ?? coinType;
  return withoutTypeArgs.split('::').at(-1) ?? coinType;
}

/** The top-level type arguments of a Move type: `A<B, C<D>>` gives `B` and `C<D>`. */
export function typeArguments(type: string): string[] {
  const open = type.indexOf('<');
  if (open < 0 || !type.endsWith('>')) return [];
  const args: string[] = [];
  let depth = 0;
  let start = open + 1;
  for (let i = start; i < type.length - 1; i++) {
    const char = type[i];
    if (char === '<') depth++;
    else if (char === '>') depth--;
    else if (char === ',' && depth === 0) {
      args.push(type.slice(start, i).trim());
      start = i + 1;
    }
  }
  args.push(type.slice(start, type.length - 1).trim());
  return args;
}
