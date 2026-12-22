import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { SiteHistory, SiteProfiles, SiteRates } from '../backend.ts';
import { noteMarkets } from './apps.ts';
import { lastEpoch } from './history.ts';

/** The data files of public/ as they are at build time, for .astro frontmatter and endpoints only (they read the disk). */

/**
 * One data file of public/. `missing` stands in for a file that is not there; a file that cannot be
 * read or parsed fails the build, so that pages without their figures are never published.
 */
function readPublicJson<T>(name: string, missing?: T): T {
  try {
    return JSON.parse(readFileSync(resolve(process.cwd(), 'public', name), 'utf8')) as T;
  } catch (error) {
    if (missing === undefined || (error as { code?: string }).code !== 'ENOENT') throw error;
    return missing;
  }
}

/** The rates known at build time. An open page replaces them with newer ones. */
export function buildTimeRates(): SiteRates {
  const rates = readPublicJson<SiteRates>('rates.json');
  noteMarkets(rates);
  return rates;
}

/** The apps' profiles known at build time; empty when the file is missing. */
export function buildTimeProfiles(): SiteProfiles {
  return readPublicJson<SiteProfiles>('protocols.json', { updatedAtMs: 0, suiTvl: [], protocols: [] });
}

/**
 * history.json as it is at build time. The front page prints its charts and every page its edition
 * number from it, so pages read complete without scripts; the islands then load the same file in
 * the browser and redraw from it. Read once per build.
 */
let cached: SiteHistory | null | undefined;

export function buildTimeHistory(): SiteHistory | null {
  if (cached !== undefined) return cached;
  const history = readPublicJson<SiteHistory | null>('history.json', null);
  cached = Array.isArray(history?.days) ? history : null;
  return cached;
}

/** The edition's number: the epoch of the last day of the build's history; null without one. */
export function buildTimeEpoch(): number | null {
  return lastEpoch(buildTimeHistory());
}
