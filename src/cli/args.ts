/**
 * A count given on the command line, or `fallback` when none is given. Anything but a positive
 * whole number is refused: `Number('ten')` is NaN, and a count of NaN or 0 would quietly do
 * nothing.
 */
export function countArg(arg: string | undefined, fallback: number, name: string): number {
  if (arg === undefined) return fallback;
  const count = Number(arg);
  if (!/^\d+$/.test(arg) || !Number.isSafeInteger(count) || count <= 0) throw new Error(`${name} must be a positive whole number, not '${arg}'`);
  return count;
}
