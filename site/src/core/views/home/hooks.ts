import { useMemo } from 'react';
import type { SiteRates } from '../../backend.ts';
import { useRatesData } from '../../data/store.ts';
import type { Group } from '../../data/strategy.ts';
import { type GroupBlocksView, groupBlocksView } from './view.ts';

/**
 * The blocks of the families in the browser, following the minute's refresh.
 */

/**
 * The group blocks of the page's rates, recomputed when the rates' figures change (a refresh every
 * 60 s that changes only the time keeps them). Large on the home page; `compact` with `current` on
 * a group's page.
 */
export function useGroupBlocks(initial: SiteRates, current?: Group['id'], compact = false): GroupBlocksView {
  const rates = useRatesData(initial);
  return useMemo(() => groupBlocksView(rates, { current, compact }), [rates, current, compact]);
}
