import { DAY_MS } from '../math/time.ts';
import { appOf, groupBlocksView, noteMarkets, ratedApps, stamp } from './site.ts';
import type { Bar, Fact, SiteData, SocialState, Topic, TopicKind } from './types.ts';

/**
 * The things a post can be about, each built from the site's data with every figure the post may
 * use. A builder returns null when its topic has nothing worth saying now. The same builder, with
 * the same key, rebuilds the topic just before publishing, so moved figures are caught.
 */

/** Deposit rates noted longer ago than this are not compared against. */
export const SNAPSHOT_MAX_AGE_MS = 8 * DAY_MS;

/** A rate as the site prints it: 0.15057 -> "15.06%". */
export function aprText(apr: number): string {
  return `${(apr * 100).toFixed(2)}%`;
}

function percentFact(label: string, apr: number): Fact {
  return { label, value: aprText(apr), amount: apr, unit: 'percent' };
}

function textFact(label: string, value: string): Fact {
  return { label, value, amount: null, unit: 'text' };
}

function bar(label: string, apr: number, accent: boolean): Bar {
  return { label, value: apr, valueText: aprText(apr), accent };
}

/** Every stablecoin deposit offer on the site, best first: key "USDC|navi". */
export function stableOffers(data: SiteData): Array<{ key: string; symbol: string; app: string; apr: number }> {
  noteMarkets(data.rates);
  return data.rates.coins
    .filter((coin) => coin.kind === 'stablecoin')
    .flatMap((coin) => coin.offers.map((offer) => ({ key: `${coin.symbol}|${offer.protocol}`, symbol: coin.symbol, app: appOf(offer.protocol).name, apr: offer.totalApr })))
    .filter((offer) => Number.isFinite(offer.apr) && offer.apr > 0)
    .sort((a, b) => b.apr - a.apr);
}

const SHOWN = 5;

/** `all` cut to the ones named in `key` (in its order) when rebuilding a topic, or its first `shown`. */
function chosen<T extends { key: string }>(all: T[], key: string | undefined, shown: number): T[] {
  if (key === undefined) return all.slice(0, shown);
  const byKey = new Map(all.map((one) => [one.key, one]));
  return key.split(',').flatMap((one) => byKey.get(one) ?? []);
}

function deposits(data: SiteData, key?: string): Topic | null {
  const offers = chosen(stableOffers(data), key, SHOWN);
  if (offers.length < (key === undefined ? 3 : 1)) return null;
  const at = stamp(data.rates.updatedAtMs);
  return {
    kind: 'deposits',
    key: offers.map((offer) => offer.key).join(','),
    angle: 'The best stablecoin deposit rates on Sui right now: which coin and app pays most, and how far apart the top few are. A plain deposit, no borrowing.',
    facts: [textFact('Rates as of', at), ...offers.map((offer) => percentFact(`${offer.symbol} on ${offer.app}`, offer.apr))],
    chart: { title: 'Best stablecoin deposits on Sui', subtitle: `Yearly rate, interest and rewards · ${at}`, bars: offers.map((offer, i) => bar(`${offer.symbol} · ${offer.app}`, offer.apr, i === 0)), note: '' },
    path: '/earn',
    interest: 0.6,
    mustSay: null,
  };
}

function loops(data: SiteData, key?: string): Topic | null {
  noteMarkets(data.rates);
  const all = groupBlocksView(data.rates).blocks.filter((block) => block.maxLeverage > 1 && block.apr > 0).sort((a, b) => b.apr - a.apr).map((block) => ({ ...block, key: block.id }));
  const blocks = chosen(all, key, 4);
  if (blocks.length < (key === undefined ? 2 : 1)) return null;
  const at = stamp(data.rates.updatedAtMs);
  const top = blocks[0]!;
  return {
    kind: 'loops',
    key: blocks.map((block) => block.id).join(','),
    angle: `The best looping (borrow-and-redeposit) yields on Sui by coin family. These are each family's best loop for $1,000 of own money at the highest leverage the apps allow (a larger amount earns less), where a small price or rate move can liquidate the position: say so plainly. The site shows the same loop at lower, safer leverage too. Link: /loops/${top.id}.`,
    facts: [
      textFact('Rates as of', at),
      ...blocks.flatMap((block) => [percentFact(`Best ${block.name} loop for $1,000, at its highest leverage`, block.apr), { label: `${block.name} highest leverage`, value: block.maxLeverageText, amount: block.maxLeverage, unit: 'times' as const }, { label: `${block.name} loops compared`, value: String(block.loopCount), amount: block.loopCount, unit: 'count' as const }]),
    ],
    chart: { title: 'Best looping yields on Sui', subtitle: `For $1,000 at the highest leverage allowed, before any price move · ${at}`, bars: blocks.map((block, i) => bar(`${block.name} · up to ${block.maxLeverageText}`, block.apr, i === 0)), note: 'High leverage: a small move can liquidate the position.' },
    path: `/loops/${top.id}`,
    interest: 0.55,
    mustSay: /liquidat|risk/i,
  };
}

/** The smallest change in a deposit rate worth a post, in rate points (1 = 1%). */
const MOVE_MIN = 0.01;

function movers(data: SiteData, state: SocialState, nowMs: number, key?: string): Topic | null {
  const before = state.depositSnapshot;
  // Rebuilding (with a key) keeps the draft's rates, however they rank now.
  if (!before || (key === undefined && (nowMs - before.atMs < DAY_MS / 2 || nowMs - before.atMs > SNAPSHOT_MAX_AGE_MS))) return null;
  const all = stableOffers(data)
    .filter((offer) => before.aprs[offer.key] !== undefined)
    .map((offer) => ({ ...offer, was: before.aprs[offer.key]! }))
    .filter((offer) => key !== undefined || Math.abs(offer.apr - offer.was) >= MOVE_MIN)
    .sort((a, b) => Math.abs(b.apr - b.was) - Math.abs(a.apr - a.was));
  const moved = chosen(all, key, 3);
  if (moved.length === 0) return null;
  const at = stamp(data.rates.updatedAtMs);
  const since = stamp(before.atMs);
  const largest = Math.abs(moved[0]!.apr - moved[0]!.was);
  return {
    kind: 'movers',
    key: moved.map((offer) => offer.key).join(','),
    angle: 'Which stablecoin deposit rates on Sui moved most since the last look, and in which direction. Rates move with how much is borrowed and with rewards that start and end.',
    facts: [
      textFact('Rates now, as of', at),
      textFact('Compared with', since),
      ...moved.flatMap((offer) => [percentFact(`${offer.symbol} on ${offer.app} now`, offer.apr), { label: `${offer.symbol} on ${offer.app} on ${since}`, value: aprText(offer.was), amount: null, unit: 'text' as const }]),
    ],
    chart: {
      title: 'Stablecoin deposit rates that moved',
      subtitle: `Now (${at}) against ${since}`,
      bars: moved.flatMap((offer) => [bar(`${offer.symbol} · ${offer.app}, now`, offer.apr, true), bar(`${offer.symbol} · ${offer.app}, before`, offer.was, false)]),
      note: '',
    },
    path: '/earn',
    interest: Math.min(1, 0.6 + largest * 10),
    mustSay: null,
  };
}

/** The app featured last among the posts and drafts, so the rating posts go round the apps. */
function nextRatedApp(ids: string[], state: SocialState): string | undefined {
  const lastShown = new Map<string, number>();
  for (const draft of state.drafts) if (draft.kind === 'rating') lastShown.set(draft.key, Math.max(lastShown.get(draft.key) ?? 0, draft.createdAtMs));
  return [...ids].sort((a, b) => (lastShown.get(a) ?? 0) - (lastShown.get(b) ?? 0))[0];
}

const RATING_NOTE = 'Our own opinion from open data, not the final word and not advice.';

function rating(data: SiteData, state: SocialState, key?: string): Topic | null {
  const apps = ratedApps(data.profiles, data.rates);
  const id = key ?? nextRatedApp(apps.map((app) => app.id), state);
  const app = apps.find((one) => one.id === id);
  if (!app) return null;
  return {
    kind: 'rating',
    key: app.id,
    angle: `Our 100-point rating of ${app.name} and what costs it points most. Say it is our own opinion from open data, not the final word. Fair and factual, no mockery; the app's team may read it. Link: ${app.href}.`,
    facts: [
      textFact('Rated as of', stamp(data.profiles.updatedAtMs)),
      { label: `${app.name} rating`, value: `${app.scoreText}, ${app.level}`, amount: app.score.total, unit: 'points' },
      textFact('Levels', 'Strong from 75 points, Fair from 55, Weak below'),
      ...app.losses.slice(0, 3).map((loss, i) => textFact(`What costs it points, ${['most', 'next', 'third most'][i]}`, loss)),
      textFact('Apps rated', String(apps.length)),
    ],
    chart: { title: `Our rating of Sui lending apps: ${app.name}`, subtitle: `Points out of 100 · ${stamp(data.profiles.updatedAtMs)}`, bars: apps.map((one) => ({ label: one.name, value: one.score.total, valueText: String(one.score.total), accent: one.id === app.id })), note: RATING_NOTE },
    path: app.href === '/apps' ? '/apps/rating' : app.href,
    interest: 0.5,
    mustSay: /opinion/i,
  };
}

/** The topic of `kind` (with `key`, the same one again), or null when it has nothing to say now. */
export function buildTopic(kind: TopicKind, data: SiteData, state: SocialState, nowMs: number, key?: string): Topic | null {
  switch (kind) {
    case 'deposits':
      return deposits(data, key);
    case 'loops':
      return loops(data, key);
    case 'movers':
      return movers(data, state, nowMs, key);
    case 'rating':
      return rating(data, state, key);
  }
}

/**
 * The topic to post about next: the most interesting one, less so for each of the last three
 * posts of its kind, so the account does not repeat itself.
 */
export function pickTopic(data: SiteData, state: SocialState, nowMs: number, kinds: readonly TopicKind[]): Topic | null {
  const recent = state.drafts.filter((draft) => draft.status === 'published').slice(-3).map((draft) => draft.kind);
  const topics = kinds.map((kind) => buildTopic(kind, data, state, nowMs)).filter((topic): topic is Topic => topic !== null);
  const scored = topics.map((topic) => ({ topic, score: topic.interest - 0.3 * recent.filter((kind) => kind === topic.kind).length }));
  scored.sort((a, b) => b.score - a.score);
  return scored[0]?.topic ?? null;
}
