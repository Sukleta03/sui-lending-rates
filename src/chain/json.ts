/**
 * Strict accessors for the JSON rendering of Move values returned by the node over gRPC.
 *
 * The node renders u64/u128/u256 as decimal strings, u8/u16/u32 as numbers, `vector<u8>` as
 * base64 and structs as objects. Readers take only the fields they need, so fields a protocol
 * adds later are ignored, while a missing or retyped field fails loudly with its path.
 */

export class MoveJsonError extends Error {
  constructor(path: string, expected: string, actual: unknown) {
    super(`${path}: expected ${expected}, got ${describe(actual)}`);
    this.name = 'MoveJsonError';
  }
}

export type JsonObject = Record<string, unknown>;

export function asObject(value: unknown, path: string): JsonObject {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new MoveJsonError(path, 'object', value);
  }
  return value as JsonObject;
}

export function asArray(value: unknown, path: string): unknown[] {
  if (!Array.isArray(value)) throw new MoveJsonError(path, 'array', value);
  return value;
}

export function asString(value: unknown, path: string): string {
  if (typeof value !== 'string') throw new MoveJsonError(path, 'string', value);
  return value;
}

export function asBoolean(value: unknown, path: string): boolean {
  if (typeof value !== 'boolean') throw new MoveJsonError(path, 'boolean', value);
  return value;
}

/** Any unsigned Move integer, as a bigint. */
export function asBigInt(value: unknown, path: string): bigint {
  if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) return BigInt(value);
  if (typeof value === 'string' && /^\d+$/.test(value)) return BigInt(value);
  throw new MoveJsonError(path, 'unsigned integer', value);
}

/** An unsigned Move integer that must fit a JS safe integer (small counters, timestamps). */
export function asSafeInt(value: unknown, path: string): number {
  const big = asBigInt(value, path);
  if (big > BigInt(Number.MAX_SAFE_INTEGER)) throw new MoveJsonError(path, 'safe integer', value);
  return Number(big);
}

/** `vector<u8>`: base64 from the node, or a plain array of numbers. */
export function asBytes(value: unknown, path: string): number[] {
  if (Array.isArray(value)) return value.map((item, i) => asSafeInt(item, `${path}[${i}]`));
  if (typeof value === 'string' && /^[A-Za-z0-9+/]*={0,2}$/.test(value)) {
    return [...Buffer.from(value, 'base64')];
  }
  throw new MoveJsonError(path, 'bytes', value);
}

function describe(value: unknown): string {
  if (value === null) return 'null';
  if (value === undefined) return 'undefined';
  if (Array.isArray(value)) return 'array';
  if (typeof value === 'string') return `string ${JSON.stringify(value.slice(0, 40))}`;
  return typeof value;
}

/** Values of a rendered `VecMap`, each with its JSON path for error messages. */
export function vecMapValues(vecMapJson: unknown, path: string): Array<{ value: unknown; path: string }> {
  return asArray(asObject(vecMapJson, path).contents, `${path}.contents`).map((entry, i) => {
    const entryPath = `${path}.contents[${i}]`;
    return { value: asObject(entry, entryPath).value, path: `${entryPath}.value` };
  });
}
