/**
 * The icon set of "press": a handful of marks drawn on one 24-unit grid with one stroke (square
 * caps, mitred joins), like a type designer's arrows. No icon library. Rendered by Icon.tsx.
 * `fill` marks a shape painted solid instead of stroked.
 */

export interface IconShape {
  d: string;
  fill?: boolean;
}

export const ICONS = {
  /** Jump lines, crumbs, relays. */
  'arrow-right': [{ d: 'M3.5 12H19.5' }, { d: 'M13.5 6L19.5 12L13.5 18' }],
  'arrow-left': [{ d: 'M20.5 12H4.5' }, { d: 'M10.5 6L4.5 12L10.5 18' }],
  /** Links that leave the site. */
  'arrow-out': [{ d: 'M6 18L17.5 6.5' }, { d: 'M8.5 6H18V15.5' }],
  /** Sort: every column sorts highest first. */
  'arrow-down': [{ d: 'M12 3.5V19.5' }, { d: 'M6 13.5L12 19.5L18 13.5' }],
  /** The cross-loop sign ⇄. */
  swap: [{ d: 'M3.5 8.5H19' }, { d: 'M15 4.5L19 8.5L15 12.5' }, { d: 'M20.5 15.5H5' }, { d: 'M9 11.5L5 15.5L9 19.5' }],
  /** Disclosure. */
  plus: [{ d: 'M12 4.5V19.5' }, { d: 'M4.5 12H19.5' }],
  minus: [{ d: 'M4.5 12H19.5' }],
  /** A hint that explains a figure. */
  hint: [{ d: 'M3.5 3.5H20.5V20.5H3.5Z' }, { d: 'M9.25 9.5C9.25 7.9 10.5 7 12 7S14.75 7.9 14.75 9.4C14.75 11.4 12 11.6 12 13.75' }, { d: 'M11 16.25H13V18.25H11Z', fill: true }],
  /** The Clipping's cut line. */
  scissors: [
    { d: 'M9.2 7.4A2.6 2.6 0 1 1 4 7.4A2.6 2.6 0 1 1 9.2 7.4Z' },
    { d: 'M9.2 16.6A2.6 2.6 0 1 1 4 16.6A2.6 2.6 0 1 1 9.2 16.6Z' },
    { d: 'M8.6 9L20.5 17.5' },
    { d: 'M8.6 15L20.5 6.5' },
  ],
  /** The theme button: the day edition, the night edition, and Auto (as the system: half of each). */
  sun: [
    { d: 'M16 12A4 4 0 1 1 8 12A4 4 0 1 1 16 12Z' },
    { d: 'M12 2.5V5' },
    { d: 'M12 19V21.5' },
    { d: 'M2.5 12H5' },
    { d: 'M19 12H21.5' },
    { d: 'M5.3 5.3L7.05 7.05' },
    { d: 'M16.95 16.95L18.7 18.7' },
    { d: 'M5.3 18.7L7.05 16.95' },
    { d: 'M16.95 7.05L18.7 5.3' },
  ],
  moon: [{ d: 'M19.5 14.6A8 8 0 1 1 9.4 4.5A6.4 6.4 0 0 0 19.5 14.6Z' }],
  auto: [{ d: 'M20 12A8 8 0 1 1 4 12A8 8 0 1 1 20 12Z' }, { d: 'M12 4A8 8 0 0 1 12 20Z', fill: true }],
} satisfies Record<string, IconShape[]>;
// Health tones are not icons: they are HealthMark's three blocks, of one family with TrustBlocks.

export type IconName = keyof typeof ICONS;

/** Characters the fonts' latin subsets do not carry, drawn as icons in running text. */
export const GLYPH_ICONS: Record<string, IconName> = {
  '→': 'arrow-right',
  '←': 'arrow-left',
  '⇄': 'swap',
  '↗': 'arrow-out',
  '↓': 'arrow-down',
};
