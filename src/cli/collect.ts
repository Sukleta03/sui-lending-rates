import { resolve } from 'node:path';
import { createClient } from '../chain/client.ts';
import { CoinDirectory } from '../chain/coins.ts';
import { describeError } from '../chain/errors.ts';
import { nextTick, runLoop, sleep } from '../collector/loop.ts';
import { collectAndStore } from '../collector/pass.ts';
import { databaseUrl, openPostgres } from '../storage/db.ts';
import { pendingMigrations, TIMESCALE_MIGRATION } from '../storage/migrations.ts';
import { SnapshotStore } from '../storage/store.ts';

/**
 * The collector service: reads every protocol once per interval and stores the result.
 *   node src/cli/collect.ts          run until stopped (SIGTERM or Ctrl+C)
 *   node src/cli/collect.ts --once   one pass now, then exit
 *
 * Environment: SUI_GRPC_URL, DATABASE_URL, COLLECT_INTERVAL_SECONDS (default 60),
 * RAW_ARCHIVE_INTERVAL_SECONDS (default 3600; 0 turns the raw archive off),
 * SITE_RATES_PATH (the site's rates file, rewritten after every pass; unset = not written),
 * COLLECT_ALLOW_PLAIN_POSTGRES=1 to run on a database migrated with --without-timescale.
 */
async function main(): Promise<void> {
  const intervalMs = intervalFromEnv(process.env.COLLECT_INTERVAL_SECONDS);
  const archiveEveryMs = archiveIntervalFromEnv(process.env.RAW_ARCHIVE_INTERVAL_SECONDS, intervalMs);
  const siteRatesPath = process.env.SITE_RATES_PATH ? resolve(process.env.SITE_RATES_PATH) : undefined;
  const db = openPostgres(databaseUrl());
  let exitCode = 0;
  try {
    const pending = await pendingMigrations(db);
    const plainAllowed = process.env.COLLECT_ALLOW_PLAIN_POSTGRES === '1';
    // Without the TimescaleDB step the tables work but grow uncompressed.
    if (pending.some((version) => version !== TIMESCALE_MIGRATION || !plainAllowed)) {
      throw new Error(`database schema is behind (pending migrations: ${pending.join(', ')}); run "npm run migrate"`);
    }

    const client = createClient();
    const coins = new CoinDirectory(client);
    const store = new SnapshotStore(db);
    // The raw archive is taken on the passes that land on its own round timestamps.
    const pass = (takenAt: Date) =>
      collectAndStore(client, coins, store, takenAt, {
        archiveRaw: archiveEveryMs > 0 && takenAt.getTime() % archiveEveryMs === 0,
        ...(siteRatesPath === undefined ? {} : { siteRatesPath }),
      });
    const log = (line: string) => console.log(line);

    if (process.argv.includes('--once')) {
      const takenAt = new Date(nextTick(Date.now(), intervalMs) - intervalMs);
      log(`${takenAt.toISOString()} ${await pass(takenAt)}`);
      return;
    }

    const stop = new AbortController();
    for (const signal of ['SIGTERM', 'SIGINT'] as const) {
      process.once(signal, () => {
        log(`${signal} received, stopping after the current pass`);
        stop.abort();
      });
    }
    log(`collector started: one pass every ${intervalMs / 1000} s`);
    const end = await runLoop({
      intervalMs,
      // A healthy pass takes seconds. One that outlives most of its interval is stuck.
      passTimeoutMs: Math.round(intervalMs * 0.9),
      // The first pass reads everything cold and can take most of a minute.
      firstPassTimeoutMs: Math.max(Math.round(intervalMs * 0.9), 5 * 60_000),
      now: Date.now,
      sleep,
      pass,
      log,
      signal: stop.signal,
    });
    if (end === 'hung') exitCode = 1;
  } finally {
    // A hung pass may hold a connection; do not wait for it.
    if (exitCode === 0) await db.close();
  }
  if (exitCode !== 0) process.exit(exitCode);
}

function archiveIntervalFromEnv(value: string | undefined, intervalMs: number): number {
  if (value === undefined || value === '') return Math.max(3_600_000, intervalMs);
  const seconds = Number(value);
  if (!Number.isInteger(seconds) || seconds < 0 || (seconds * 1000) % intervalMs !== 0) {
    throw new Error(
      `RAW_ARCHIVE_INTERVAL_SECONDS must be 0 or a multiple of the collect interval (${intervalMs / 1000} s), got "${value}"`,
    );
  }
  return seconds * 1000;
}

function intervalFromEnv(value: string | undefined): number {
  if (value === undefined || value === '') return 60_000;
  const seconds = Number(value);
  if (!Number.isInteger(seconds) || seconds < 10 || seconds > 3600) {
    throw new Error(`COLLECT_INTERVAL_SECONDS must be a whole number from 10 to 3600, got "${value}"`);
  }
  return seconds * 1000;
}

main().catch((error) => {
  console.error(describeError(error));
  process.exit(1);
});
