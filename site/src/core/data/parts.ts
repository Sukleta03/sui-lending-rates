import { percent } from './format.ts';

/** Hundredths of a percent in a whole (a fraction of 1). */
const STEPS = 10_000;

/**
 * Rounds the parts of a rate (fractions per year, any sign) to 0.01% so that the rounded parts add up
 * to `total` as `percent` prints it: each part is rounded down, and the hundredths still missing go
 * to the parts with the largest remainders (largest remainder method). A part moves by less than
 * 0.01% from its own rounding; the total is never moved. `total` defaults to the sum of the parts.
 *
 *   partsAddingUp([0.116946, 0.033627], 0.150573) -> [0.117, 0.0336]  (11.70% + 3.36% = 15.06%)
 */
export function partsAddingUp(parts: readonly number[], total: number = parts.reduce((sum, part) => sum + part, 0)): number[] {
  if (parts.length === 0) return [];
  const scaled = parts.map((part) => part * STEPS);
  const floors = scaled.map((value) => Math.floor(value));
  // The total in whole steps, exactly as the headline prints it.
  const wanted = Math.round(Number(percent(total)) * 100);
  let missing = wanted - floors.reduce((sum, value) => sum + value, 0);
  // Largest remainder first; ties keep the parts' order. A total that is not the parts' sum can ask
  // for more steps than there are parts, or for fewer than none: then every part moves at most one.
  const order = scaled.map((value, i) => ({ i, rest: value - floors[i]! })).sort((a, b) => b.rest - a.rest);
  const steps = [...floors];
  for (const { i } of order) {
    if (missing <= 0) break;
    steps[i]! += 1;
    missing -= 1;
  }
  for (const { i } of [...order].reverse()) {
    if (missing >= 0) break;
    steps[i]! -= 1;
    missing += 1;
  }
  return steps.map((value) => value / STEPS);
}
