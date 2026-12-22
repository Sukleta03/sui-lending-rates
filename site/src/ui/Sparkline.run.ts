/**
 * The sparkline's rate line: blue dots at the last day's level, running toward today. It is an
 * HTML strip over the plot whose dot pattern moves by transform (on the compositor), not an SVG
 * dash offset, which would restyle and repaint the page on every frame.
 */

/** One dot and its gap, in px. */
export const RUN_STEP = 6;
/**
 * How far the dots move in one round of the animation, in px: a whole number of steps, so the
 * rounds join without a seam. A long round keeps the browser's main thread out of the loop (it is
 * woken at each round's end), so it is 100 steps, not one.
 */
export const RUN_LEAP = 100 * RUN_STEP;

/**
 * The time of one round (RUN_LEAP px): the dots move `speed` px a second at 100 % a year, in
 * proportion below and above, never slower than 0.2 px a second.
 */
export function runPeriodMs(rate: number, speed: number): number {
  return Math.round((RUN_LEAP / Math.max(0.2, speed * Math.max(0, rate))) * 1000);
}

/**
 * Where the strip lies on a plot of `width` x `height` (the SVG's viewBox), in percentages of the
 * plot: from the first day to the edge of the end square at (lastX, lastY), `end` px wide.
 */
export function runStrip(lastX: number, lastY: number, width: number, height: number, end: number): { left: string; top: string; width: string } {
  const right = Math.min(width, Math.max(0, lastX - end / 2));
  return { left: '0%', top: `${((lastY / height) * 100).toFixed(2)}%`, width: `${((right / width) * 100).toFixed(2)}%` };
}
