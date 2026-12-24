import { useEffect, useState, useSyncExternalStore } from 'react';
import type { SiteCoin, SiteHistory, SiteProfiles, SiteRates } from '../backend.ts';
import { noteMarkets } from './apps.ts';
import { lastEpoch } from './history.ts';
import { dataOf, keepData } from './same-data.ts';

/** The rates, the picked coin, the history and the profiles that the islands of a page share. */

// One copy of the rates and of the selected coin for every island on the page.
let rates: SiteRates | null = null;
/** `rates` as text without its time (see `dataTextOf`); worked out on the first compare. */
let ratesText: string | null = null;
let selected: string | null = null;
let refreshing = false;
let refreshedOnce = false;
let lastFetchMs = 0;
const listeners = new Set<() => void>();

const REFRESH_MS = 60_000;

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The rates as text, without their time: two files with the same text hold the same figures. */
function dataTextOf(of: SiteRates): string {
  return JSON.stringify({ ...of, updatedAtMs: 0 });
}

/**
 * Takes a rates file newer than the page's (an older one is ignored). A file that differs from the
 * page's only in its time holds the same data (`dataOf`), so the loops worked out for the page's
 * file serve it too.
 */
export function publishRates(next: SiteRates): void {
  if (rates !== null && next.updatedAtMs <= rates.updatedAtMs) return;
  const text = dataTextOf(next);
  if (rates !== null && text === (ratesText ?? dataTextOf(rates))) keepData(next, rates);
  ratesText = text;
  rates = next;
  noteMarkets(next);
  for (const listener of listeners) listener();
}

/** The request for the rates that <head> made while the page was loading (`earlyRatesScript`), taken once. */
function earlyRates(): Promise<Response | null> | undefined {
  const page = window as { pressRates?: Promise<Response | null> };
  const early = page.pressRates;
  delete page.pressRates;
  return early;
}

async function refresh(): Promise<void> {
  lastFetchMs = Date.now();
  try {
    const response = (await earlyRates()) ?? (await fetch(`${import.meta.env.BASE_URL}rates.json`, { cache: 'no-store' }));
    if (!response.ok) return;
    const next = (await response.json()) as SiteRates;
    if (Array.isArray(next.coins) && next.coins.length > 0) publishRates(next);
  } catch {
    // The page keeps the rates it has.
  } finally {
    if (!refreshedOnce) {
      refreshedOnce = true;
      for (const listener of listeners) listener();
    }
  }
}

/** Starts the minute's refresh once per page; a hidden tab skips it and catches up when shown. */
function startRefresh(): void {
  if (refreshing) return;
  refreshing = true;
  void refresh();
  window.setInterval(() => {
    if (!document.hidden) void refresh();
  }, REFRESH_MS);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && Date.now() - lastFetchMs >= REFRESH_MS) void refresh();
  });
}

function adopt(initial: SiteRates): void {
  if (rates === null) {
    rates = initial;
    noteMarkets(initial);
  }
}

/** The rates built into the page, replaced by newer ones as the collector publishes them. */
export function useRates(initial: SiteRates): SiteRates {
  adopt(initial);
  useEffect(startRefresh, []);
  return useSyncExternalStore(
    subscribe,
    () => rates ?? initial,
    () => initial,
  );
}

/**
 * `useRates` for islands that do not print the rates' time: a refresh that changes nothing but the
 * time keeps the object they have (`dataOf`), so they do not render again.
 */
export function useRatesData(initial: SiteRates): SiteRates {
  adopt(initial);
  useEffect(startRefresh, []);
  return useSyncExternalStore(
    subscribe,
    () => dataOf(rates ?? initial),
    () => initial,
  );
}

/** Whether the first fetch of fresh rates has ended, well or not; false on the server. */
export function useRatesFetched(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => refreshedOnce,
    () => false,
  );
}

let historyLoad: Promise<SiteHistory | null> | null = null;
/** The page epoch `historyLoad` was started for: the next page of the tab may come from a newer build. */
let historyEpoch = 0;

/** How often history.json is asked for while the copy that comes is older than the page, and the wait between (ms). */
const HISTORY_TRIES = 5;
const HISTORY_RETRY_MS = 20_000;

/** The last epoch of the history the page was built with (the layout writes it on <html>); 0 when it says none. */
function pageEpoch(): number {
  return Number(document.documentElement.dataset['epoch'] ?? 0) || 0;
}

/**
 * history.json, never a copy older than the page: for a minute after a new build a cache may still
 * hold the last one, and its days would take the newest day off a chart the page already prints. An
 * older copy is asked for again while the page keeps what it was built with; `null` when no good one comes.
 */
export async function loadHistory(): Promise<SiteHistory | null> {
  for (let tries = 1; tries <= HISTORY_TRIES; tries++) {
    const response = await fetch(`${import.meta.env.BASE_URL}history.json`, tries === 1 ? {} : { cache: 'reload' });
    if (!response.ok) return null;
    const loaded = (await response.json()) as SiteHistory;
    if (!Array.isArray(loaded.days)) return null;
    if ((lastEpoch(loaded) ?? 0) >= pageEpoch()) return loaded;
    if (tries < HISTORY_TRIES) await new Promise((resolve) => setTimeout(resolve, HISTORY_RETRY_MS));
  }
  return null;
}

/**
 * `loadHistory` once for every island and every page of the tab. A failed load is forgotten, so the
 * next page view tries again; a page of a newer build than the load was started for starts another.
 */
export function sharedHistory(): Promise<SiteHistory | null> {
  if (pageEpoch() > historyEpoch) historyLoad = null;
  historyEpoch = Math.max(historyEpoch, pageEpoch());
  if (historyLoad !== null) return historyLoad;
  const load: Promise<SiteHistory | null> = loadHistory()
    .catch(() => null)
    .then((loaded) => {
      if (loaded === null && historyLoad === load) historyLoad = null;
      return loaded;
    });
  historyLoad = load;
  return load;
}

/**
 * The daily rates of the past months: `undefined` while loading, `null` when the file is missing,
 * unreadable, or only ever comes older than the page (`loadHistory`).
 */
export function useHistory(): SiteHistory | null | undefined {
  const [history, setHistory] = useState<SiteHistory | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    void sharedHistory().then((loaded) => {
      if (live) setHistory(loaded);
    });
    return () => {
      live = false;
    };
  }, []);
  return history;
}

/** The coin picked in the finder, shared with the rate cards. Falls back to the largest coin. */
export function useSelectedCoin(choices: SiteCoin[]): [SiteCoin | undefined, (symbol: string) => void] {
  const symbol = useSyncExternalStore(
    subscribe,
    () => selected,
    () => null,
  );
  const coin = choices.find((choice) => choice.symbol === symbol) ?? choices[0];
  return [coin, selectCoin];
}

export function selectCoin(symbol: string): void {
  selected = symbol;
  for (const listener of listeners) listener();
}

/** Milliseconds now, ticking; null on the server and before the page is live. */
export function useNow(everyMs: number): number | null {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), everyMs);
    return () => window.clearInterval(timer);
  }, [everyMs]);
  return now;
}

let profilesLoad: Promise<SiteProfiles | null> | null = null;

/**
 * protocols.json as the server has it now. `no-cache` revalidates the browser's copy, so an
 * unchanged file costs a 304 rather than the whole download.
 */
async function loadProfiles(): Promise<SiteProfiles | null> {
  const response = await fetch(`${import.meta.env.BASE_URL}protocols.json`, { cache: 'no-cache' });
  if (!response.ok) return null;
  const loaded = (await response.json()) as SiteProfiles;
  return Array.isArray(loaded.protocols) ? loaded : null;
}

/**
 * The apps' profiles built into the page, replaced once by the file the collector refreshes daily
 * when that file is newer than the build's.
 */
export function useProfiles(initial: SiteProfiles): SiteProfiles {
  const [profiles, setProfiles] = useState(initial);
  useEffect(() => {
    profilesLoad ??= loadProfiles().catch(() => null);
    let live = true;
    void profilesLoad.then((loaded) => {
      if (live && loaded !== null && loaded.updatedAtMs > initial.updatedAtMs) setProfiles(loaded);
    });
    return () => {
      live = false;
    };
  }, [initial]);
  return profiles;
}
