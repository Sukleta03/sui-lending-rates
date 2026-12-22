/** How the site prints money, fees and months. No imports: the pages use it in the browser too. */

/**
 * Dollars short, the one rule of the whole site: one decimal below ten of a unit, whole above
 * ($950, $1.5K, $68K, $4.3M, $68M, $1.2B). Rounded to the nearest, or down (`'down'`) for an upper
 * limit, which then never promises more than there is: $1,685 is "$1.6K".
 */
export function shortUsd(usd: number, round: 'nearest' | 'down' = 'nearest'): string {
  // The step the figure is rounded to: $100 from $1K, $1K from $10K, $100K from $1M, ...
  const step = usd >= 1e10 ? 1e9 : usd >= 1e9 ? 1e8 : usd >= 1e7 ? 1e6 : usd >= 1e6 ? 1e5 : usd >= 1e4 ? 1e3 : usd >= 1e3 ? 100 : 1;
  // The small allowance keeps a float such as 4.35e6 / 1e5 = 43.4999… from losing a step.
  const rounded = (round === 'down' ? Math.floor(usd / step + 1e-9) : Math.round(usd / step)) * step;
  // Rounding may reach the next unit: $999,600 is "$1.0M", not "$1000K".
  for (const [unit, sign] of [[1e9, 'B'], [1e6, 'M'], [1e3, 'K']] as const) {
    if (rounded >= unit) return `$${(rounded / unit).toFixed(rounded >= unit * 10 ? 0 : 1)}${sign}`;
  }
  return `$${rounded}`;
}

/** A fee as a percentage to the hundredth, without trailing zeros: "0.05%", "0.1%", "2%"; "<0.01%" below. */
export function exitFeeText(fee: number): string {
  if (fee > 0 && fee < 0.0001) return '<0.01%';
  return `${+(fee * 100).toFixed(2)}%`;
}

/** An upper limit ("up to", "room left") in short dollars, rounded down: see `shortUsd`. */
export function upToUsd(usd: number): string {
  return shortUsd(usd, 'down');
}

export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "Dec 2026", in UTC. */
export function monthText(atMs: number): string {
  const date = new Date(atMs);
  return `${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
}
