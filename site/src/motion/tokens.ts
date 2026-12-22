/**
 * The motion tokens of tokens.css that scripts use, read once in the browser so scripts and
 * stylesheets share one set of numbers. On the server (no document) the defaults below are returned.
 */

const DEFAULTS = {
  '--dur-2': 180,
  '--dur-3': 360,
  '--dur-flap': 76,
  '--stagger-flap': 36,
  '--stagger': 40,
  '--delay-rattle': 380,
  '--ticker-speed': 52,
  '--spark-run': 60,
} as const;

export type MotionToken = keyof typeof DEFAULTS;

const EASES = {
  '--ease-press': 'cubic-bezier(0.7, 0, 0.2, 1)',
  '--ease-ink': 'cubic-bezier(0.4, 0, 0.1, 1)',
  '--ease-fall': 'cubic-bezier(0.7, 0, 1, 1)',
  '--ease-land': 'cubic-bezier(0, 0, 0.2, 1)',
} as const;

export type EaseToken = keyof typeof EASES;

const cache = new Map<string, string>();

function raw(name: string): string | null {
  if (typeof document === 'undefined') return null;
  let value = cache.get(name);
  if (value === undefined) {
    value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    cache.set(name, value);
  }
  return value || null;
}

/**
 * A custom property's text as milliseconds. The build's CSS minifier rewrites `360ms` to `.36s`,
 * so the unit must be read: a bare number (or `ms`) is taken as it stands, `s` is multiplied by
 * 1000. Anything else is NaN.
 */
export function parseMs(text: string): number {
  const match = /^([+-]?(?:\d+\.?\d*|\.\d+))(ms|s)?$/i.exec(text.trim());
  if (!match) return NaN;
  const value = Number(match[1]);
  return match[2]?.toLowerCase() === 's' ? value * 1000 : value;
}

/** A duration or a number token in milliseconds (or its unitless value). */
export function ms(name: MotionToken): number {
  const value = raw(name);
  const parsed = value === null ? NaN : parseMs(value);
  return Number.isFinite(parsed) ? parsed : DEFAULTS[name];
}

/** An easing token as a CSS timing function, for WAAPI. */
export function ease(name: EaseToken): string {
  return raw(name) ?? EASES[name];
}
