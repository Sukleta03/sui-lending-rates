/** Suilend's and Current's `Decimal` is a u256 scaled by 1e18. */
export const WAD = 10n ** 18n;

export function decimalToNumber(value: bigint): number {
  return Number(value / WAD) + Number(value % WAD) / 1e18;
}
