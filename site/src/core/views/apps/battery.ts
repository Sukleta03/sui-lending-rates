import { levelOf, pointsText, TRUST_LEVELS, type TrustLoss, type TrustScore } from '../../backend.ts';

/**
 * An app's rating as visitors see it: three blocks like a phone battery, and what costs it points.
 * Words and rules only, with no React, so the collector's side can read it too.
 */

/** A rating level: 3 blocks (green), 2 (yellow), 1 (red). */
export type BatteryLevel = 1 | 2 | 3;

/** A name and a sentence. */
export interface LabelAndText {
  /** The short name or title. */
  label: string;
  /** The sentence that goes with it. */
  text: string;
}

/** What each level is called and what it means, by the points that set it (src/site/trust.ts). */
export const BATTERY_LEVELS: Record<BatteryLevel, LabelAndText> = {
  3: { label: 'Strong', text: `${TRUST_LEVELS.strong} or more of 100 points: little costs it points.` },
  2: { label: 'Fair', text: `${TRUST_LEVELS.fair} to ${TRUST_LEVELS.strong - 1} of 100 points: some things cost it points.` },
  1: { label: 'Weak', text: `Under ${TRUST_LEVELS.fair} of 100 points: much costs it points.` },
};

/** Added after a level's text in the rating's tooltip. */
export const BATTERY_DISCLAIMER = 'Our own opinion from open data, not the final word and not advice.';

/** The page that states how the rating is made, with every app's points. */
export const RATING_METHOD_LINK = { label: 'How we rate apps', href: '/apps/rating' } as const;

/** The app's rating as three blocks, like a phone battery. */
export interface BatteryView {
  /** How many of the three blocks are lit: 3 strong, 2 fair, 1 weak. */
  level: BatteryLevel;
  /** The three blocks in order, true where lit (block n is lit when n <= level). */
  cells: [boolean, boolean, boolean];
  /** The level's name shown next to the blocks: "Strong". */
  label: string;
  /** What the level means: "75 or more of 100 points: little costs it points." */
  text: string;
  /** The tooltip (title attribute): the level's text and the disclaimer. */
  title: string;
}

/** The rating of a level. */
export function batteryOfLevel(level: BatteryLevel): BatteryView {
  const { label, text } = BATTERY_LEVELS[level];
  return {
    level,
    cells: [1 <= level, 2 <= level, 3 <= level],
    label,
    text,
    title: `${text} ${BATTERY_DISCLAIMER}`,
  };
}

/** The rating of a score (0-100): 3 blocks from `TRUST_LEVELS.strong`, 2 from `fair`, 1 below. */
export function batteryOf(total: number): BatteryView {
  return batteryOfLevel(levelOf(total));
}

/** One line of the legend of the three levels: the rating drawn small and what it means. */
export interface BatteryLegendItem {
  /** The level's rating, drawn small. */
  battery: BatteryView;
  /** What the level means (the same as `battery.text`). */
  text: string;
}

/** What the three ratings mean, best first, as the apps list and the profiles show them. */
export const BATTERY_LEGEND: BatteryLegendItem[] = ([3, 2, 1] as const).map((level) => {
  const battery = batteryOfLevel(level);
  return { battery, text: battery.text };
});

/** "79 of 100". */
export function scoreText(total: number): string {
  return `${total} of 100`;
}

/** A loss as shown: "−10" (one decimal at most). */
export function lossPointsText(points: number): string {
  return `−${pointsText(points)}`;
}

/** One thing that costs an app points, as a profile lists it. */
export interface LossView {
  /** The factor it falls under: "Admin keys". */
  factor: string;
  /** What costs the points: "One key can change its settings, at once". */
  text: string;
  /** The points lost. */
  points: number;
  /** As shown: "−10". */
  pointsText: string;
  /** True when lost because a fact is not known (shown in grey, marked "not known"). */
  unknown: boolean;
}

/** Whether a loss shows: one that rounds to 0 (a pool just under a quarter free) would read "−0". */
export function lossShown(loss: Pick<TrustLoss, 'points'>): boolean {
  return Math.round(loss.points * 10) > 0;
}

/** Every loss of a score that shows, with its factor's name, the most first. */
export function lossesOf(score: Pick<TrustScore, 'factors'>): LossView[] {
  return score.factors
    .flatMap((factor) => factor.losses.filter(lossShown).map((loss: TrustLoss) => ({ factor: factor.label, text: loss.text, points: loss.points, pointsText: lossPointsText(loss.points), unknown: loss.unknown })))
    .sort((a, b) => b.points - a.points);
}
