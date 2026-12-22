import type { SuiGrpcClient } from '../chain/client.ts';
import type { CoinDirectory } from '../chain/coins.ts';
import { GraphqlHistory } from '../chain/history.ts';
import { updateHistory } from '../history/legs.ts';
import { updateProfiles } from '../profiles/file.ts';
import type { AppTotals } from '../profiles/own.ts';
import { backgroundStep } from './background.ts';

/** The collector's slower work, run in the background beside its passes. */

const pastState = new GraphqlHistory();

/** How often the collector looks for a new day of history: about forty requests to GraphQL each time it finds one. */
const HISTORY_EVERY_MS = 60 * 60_000;
const history = backgroundStep(HISTORY_EVERY_MS, HISTORY_EVERY_MS);

/**
 * Starts adding the day of an epoch that just ended to the history file next to the site's rates,
 * once an hour: one day at most, of the last two epochs only. Deeper gaps are filled by
 * `npm run history`. Returns how the last run went, once.
 */
export function historyStep(path: string, client: SuiGrpcClient, coins: CoinDirectory, nowMs: number): string | undefined {
  return history(nowMs, async () => {
    const { added, problems } = await updateHistory(path, client, coins, pastState, { maxNewDays: 1, recentDays: 2 });
    return `+${added}_days${problems[0] === undefined ? '' : `(${problems[0].slice(0, 120)})`}`;
  });
}

/** How often the collector refreshes the apps' profiles from DefiLlama: its numbers move daily. */
const PROFILES_EVERY_MS = 24 * 60 * 60_000;
/** After a failed refresh: soon, so a short outage does not cost the day's point. */
const PROFILES_RETRY_MS = 60 * 60_000;
const profiles = backgroundStep(PROFILES_EVERY_MS, PROFILES_RETRY_MS);

/**
 * Starts refreshing the profiles file once a day, an hour after a failed run. Returns how the
 * last run went, once.
 */
export function profilesStep(path: string, nowMs: number, totals: Map<string, AppTotals>): string | undefined {
  return profiles(nowMs, async () => {
    const { problems } = await updateProfiles(path, undefined, nowMs, undefined, totals);
    return problems[0] === undefined ? 'ok' : `ok(${problems[0].slice(0, 120)})`;
  });
}
