import files from './data/icons.json' with { type: 'json' };
import { appOf, homeOf } from './data/apps.ts';

/**
 * Coin and app logos as data, with no markup: the file of a logo under `public/icons` where there
 * is one, and what to draw where there is none. Each frontend draws them its own way.
 */

const COIN_FILES: Record<string, string> = files.coins;
const APP_FILES: Record<string, string> = files.apps;

/** A logo's address on the site, for an `<img src>`. */
function addressOf(file: string): string {
  return `${import.meta.env.BASE_URL}icons/${file}`;
}

/** The coin's logo file (128 px PNG), or `null` when it has none and a mark is drawn instead. */
export function coinIconSrc(symbol: string): string | null {
  const file = COIN_FILES[symbol];
  return file ? addressOf(file) : null;
}

/** The logo of the app a protocol or side market belongs to, or `null` when it has none. */
export function appIconSrc(protocol: string): string | null {
  const file = APP_FILES[homeOf(protocol)];
  return file ? addressOf(file) : null;
}

/** What to draw for a coin without a logo file: a disc and a glyph. */
export interface CoinMark {
  bg: string;
  fg: string;
  /** A character, or 'drop' for the water drop of SUI. */
  glyph: string;
}

/** The path of the 'drop' glyph in a 32 by 32 box. */
export const DROP_PATH = 'M16 6.5c-3.8 4.6-6 7.7-6 10.9a6 6 0 0 0 12 0c0-3.2-2.2-6.3-6-10.9z';

export function coinMark(symbol: string): CoinMark {
  const upper = symbol.toUpperCase();
  if (upper === 'SUI') return { bg: '#4da2ff', fg: '#ffffff', glyph: 'drop' };
  if (upper.endsWith('WAL')) return { bg: '#97f0e5', fg: '#06302c', glyph: 'W' };
  if (upper.endsWith('SUI') && !upper.startsWith('USD')) return { bg: '#1d5fb8', fg: '#c0e6ff', glyph: 'drop' };
  if (upper === 'USDC') return { bg: '#2775ca', fg: '#ffffff', glyph: '$' };
  if (upper === 'USDT') return { bg: '#26a17b', fg: '#ffffff', glyph: '₮' };
  if (upper === 'USDSUI') return { bg: '#c0e6ff', fg: '#0b3a6b', glyph: '$' };
  if (upper === 'USDY') return { bg: '#1b2a4a', fg: '#ffffff', glyph: '$' };
  if (upper.includes('USD') || upper === 'BUCK') return { bg: '#3b6fd6', fg: '#ffffff', glyph: '$' };
  if (upper.endsWith('BTC')) return { bg: '#f7931a', fg: '#ffffff', glyph: '₿' };
  if (upper.endsWith('ETH')) return { bg: '#627eea', fg: '#ffffff', glyph: 'Ξ' };
  if (upper === 'DEEP') return { bg: '#1b6dff', fg: '#ffffff', glyph: 'D' };
  return { bg: '#0f2c4a', fg: '#c0e6ff', glyph: upper.slice(0, 1) };
}

/** What to draw for an app without a logo file: its name, its colour and its first letter. */
export function appMark(protocol: string): { name: string; color: string; letter: string } {
  const app = appOf(protocol);
  return { name: app.name, color: app.color, letter: app.name.slice(0, 1) };
}
