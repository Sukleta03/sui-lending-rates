import { DAY_MS } from '../../../../src/math/time.ts';
import { MONTHS, type SiteCoin } from '../backend.ts';

/** Figures, amounts, dates and coin kinds as the pages print them. No React, so the collector's side can read it too. */

export { DAY_MS };

export function percent(fraction: number): string {
  const text = (fraction * 100).toFixed(2);
  return text === '-0.00' ? '0.00' : text;
}

export function money(value: number): string {
  return value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** An amount of a coin: two decimals, or four significant digits below 1 (0.004812 BTC). */
export function coins(value: number): string {
  if (value !== 0 && Math.abs(value) < 1) return value.toLocaleString('en-US', { maximumSignificantDigits: 4 });
  return money(value);
}

/** A day in UTC as the chart writes it: "8 Dec", or "8 Dec 2026" with the year. */
export function dayText(atMs: number, withYear = false): string {
  const date = new Date(atMs);
  return `${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]}${withYear ? ` ${date.getUTCFullYear()}` : ''}`;
}

const twoDigits = (value: number) => String(value).padStart(2, '0');

/**
 * "8 Dec 2026, 23:36 UTC": the day with its year and the time in UTC. Written out by hand rather
 * than with Intl, so the text is the same on the server and in every browser.
 */
export function stamp(ms: number): string {
  const date = new Date(ms);
  return `${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}, ${twoDigits(date.getUTCHours())}:${twoDigits(date.getUTCMinutes())} UTC`;
}

/** The same moment for machines, as a <time datetime>: "2026-12-08T23:36:25Z". */
export function stampIso(ms: number): string {
  return new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');
}

/**
 * A sentence that names the rates' time: the words before it, the time and the words after it.
 * The page prints the time as `stamp` inside a <time datetime="stampIso">.
 */
export interface DatedText {
  /** The words before the time: "As of ". */
  before: string;
  /** The rates' time, ms since 1970. */
  atMs: number;
  /** The words after the time: ", the USDC / USDT loop on NAVI pays …". */
  after: string;
}

/** A dated sentence as plain text, at its own time or at a later `atMs` with the same figures. */
export function datedText(text: DatedText, atMs: number = text.atMs): string {
  return `${text.before}${stamp(atMs)}${text.after}`;
}

/** "Rates as of 10 Dec 2026, 20:02 UTC." */
export function asOfText(ms: number): string {
  return `Rates as of ${stamp(ms)}.`;
}

/** The rates' time as a page prints it, refreshed every 60 s. */
export interface AsOfView {
  /** "10 Dec 2026, 20:02 UTC". */
  stampText: string;
  /** "2026-12-10T20:02:25Z", for <time datetime>. */
  iso: string;
  /** "Rates as of 10 Dec 2026, 20:02 UTC." */
  text: string;
}

export function asOfView(ms: number): AsOfView {
  return { stampText: stamp(ms), iso: stampIso(ms), text: asOfText(ms) };
}

const KIND_LABEL: Record<SiteCoin['kind'], string> = {
  stablecoin: 'Stablecoin',
  'yield-dollar': 'Yield-bearing dollar',
  sui: 'Network coin',
  'staked-sui': 'Staked SUI',
  bitcoin: 'Bitcoin',
  ether: 'Ether',
  token: 'Ecosystem token',
};

export function kindLabel(coin: Pick<SiteCoin, 'kind'>): string {
  return KIND_LABEL[coin.kind];
}
