import type { SuiGrpcClient } from '../chain/client.ts';
import type { CoinDirectory } from '../chain/coins.ts';
import { describeError } from '../chain/errors.ts';
import { collectSnapshot } from '../collect.ts';
import { dirname, join } from 'node:path';
import { appTotals } from '../profiles/own.ts';
import { toSiteVaults } from '../site/vaults.ts';
import { publishSiteRates } from '../site/write.ts';
import { CetusQuoter, type SwapQuoter } from '../swaps/quotes.ts';
import type { SnapshotStore } from '../storage/store.ts';
import { historyStep, profilesStep } from './jobs.ts';

/**
 * Reads every protocol once and stores the result under `takenAt`. With `archiveRaw` the JSON
 * of everything read is stored too. With `siteRatesPath` the file the site shows is rewritten,
 * with swap quotes from `quoter` (the public Cetus aggregator by default); a failure there is
 * reported in the log line and does not fail the pass. Returns that line.
 */
export async function collectAndStore(
  client: SuiGrpcClient,
  coins: CoinDirectory,
  store: SnapshotStore,
  takenAt: Date,
  options: { archiveRaw?: boolean; siteRatesPath?: string; quoter?: SwapQuoter } = {},
): Promise<string> {
  const startedMs = Date.now();
  const rawObjects = options.archiveRaw ? new Map<string, unknown>() : undefined;
  const snapshot = await collectSnapshot(client, coins, rawObjects === undefined ? {} : { rawObjects });
  const readMs = Date.now() - startedMs;
  const saved = await store.save(snapshot, {
    takenAt,
    durationMs: readMs,
    ...(rawObjects === undefined ? {} : { rawObjects }),
  });
  if (!saved.stored) return 'pass skipped: this timestamp is already stored';
  const site =
    options.siteRatesPath === undefined
      ? undefined
      : await publishSite(options.siteRatesPath, snapshot, options.quoter ?? defaultQuoter);
  const history =
    options.siteRatesPath === undefined ? undefined : historyStep(join(dirname(options.siteRatesPath), 'history.json'), client, coins, startedMs);
  const profiles = options.siteRatesPath === undefined ? undefined : profilesStep(join(dirname(options.siteRatesPath), 'protocols.json'), startedMs, appTotals(snapshot.reserves, toSiteVaults(snapshot)));

  const parts = [
    `reserves=${saved.samples}`,
    `rewards=${saved.rewards}`,
    `new_reserves=${saved.newReserves}`,
    `curve_changes=${saved.rateModelChanges}`,
    `token_rate_changes=${saved.tokenRateChanges}`,
    `pair_mode_changes=${saved.pairModeChanges}`,
    `markets=${saved.markets}`,
    `archived_objects=${saved.archivedObjects}`,
    `checkpoint=${snapshot.chain?.checkpointEnd ?? 'unknown'}`,
    ...(site === undefined ? [] : [`site=${site}`]),
    ...(history === undefined ? [] : [`history=${history}`]),
    ...(profiles === undefined ? [] : [`profiles=${profiles}`]),
    `problems=${saved.problems.length}`,
    `read_ms=${readMs}`,
    `total_ms=${Date.now() - startedMs}`,
  ];
  const firstProblem = saved.problems[0];
  return `pass ok ${parts.join(' ')}${firstProblem === undefined ? '' : ` first_problem="${firstProblem}"`}`;
}

const defaultQuoter = new CetusQuoter();

/** Swaps quoted anew in one pass: a few seconds of requests, the rest refreshed in later passes. */
const SWAPS_PER_PASS = 3;

async function publishSite(path: string, snapshot: Parameters<typeof publishSiteRates>[1], quoter: SwapQuoter): Promise<string> {
  try {
    const { rates, problems } = await publishSiteRates(path, snapshot, quoter, SWAPS_PER_PASS);
    const swaps = `${rates.swaps?.length ?? 0}_swaps`;
    return `${rates.coins.length}_coins_${swaps}${problems[0] === undefined ? '' : `(${problems[0]})`}`;
  } catch (error) {
    return `failed("${describeError(error)}")`;
  }
}
