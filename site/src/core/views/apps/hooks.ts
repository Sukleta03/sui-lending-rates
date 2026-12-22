import { useMemo, useState } from 'react';
import type { SiteProfiles, SiteRates } from '../../backend.ts';
import { useNow, useProfiles, useRates, useRatesData } from '../../data/store.ts';
import { APP_MISSING } from './copy.ts';
import { type AppListView, appListView } from './list.ts';
import { type AppRatesView, appRatesView } from './rates.ts';
import { DEFAULT_TVL_RANGE, type AppProfileView, type AppMissingView, appProfileView } from './profile.ts';

/**
 * The apps pages in the browser: their views, refreshed with the rates, the profiles and the clock.
 */

/** The apps list, refreshed with the rates (every 60 s) and the profiles, and as time passes (every 60 s). */
export function useAppList(initialRates: SiteRates, initialProfiles: SiteProfiles): AppListView {
  const rates = useRates(initialRates);
  const profiles = useProfiles(initialProfiles);
  const now = useNow(60_000) ?? profiles.updatedAtMs;
  return useMemo(() => appListView(profiles, rates, now), [profiles, rates, now]);
}

/** The app's rates: `built` (worked out when the page was built) while the figures are the build's, then from each new rates file. */
export function useAppRates(id: string, name: string, initialRates: SiteRates, built: AppRatesView | null): AppRatesView | null {
  const rates = useRatesData(initialRates);
  return useMemo(() => (rates === initialRates ? built : appRatesView(id, name, rates)), [rates, initialRates, built, id, name]);
}

/** The profile page's state and its actions. */
export interface AppProfileState {
  /** The profile, or what to say when the app has none. */
  view: AppProfileView | AppMissingView;
  /** Shows the TVL chart over `days` days (one of TVL_RANGES' days; Infinity for all time). */
  setRange: (days: number) => void;
  /** Shows every row of the changes feed, or the first eight again. */
  toggleChanges: () => void;
}

/**
 * One app's profile, refreshed with the rates (every 60 s), the profiles and the clock (every
 * 60 s). Owns the chart's range (1 year first) and whether the whole changes feed is shown (no
 * at first). The page sets the document title from the view's `documentTitle` (this file stays
 * free of the browser's globals, so tests can load it).
 */
export function useAppProfile(id: string, initialRates: SiteRates, initialProfiles: SiteProfiles): AppProfileState {
  const rates = useRates(initialRates);
  const profiles = useProfiles(initialProfiles);
  const now = useNow(60_000) ?? profiles.updatedAtMs;
  const [range, setRange] = useState(DEFAULT_TVL_RANGE);
  const [all, setAll] = useState(false);
  const view = useMemo(() => appProfileView(id, profiles, rates, now, range, all), [id, profiles, rates, now, range, all]);
  return {
    view: view ?? { found: false, missing: APP_MISSING },
    setRange,
    toggleChanges: () => setAll(!all),
  };
}
