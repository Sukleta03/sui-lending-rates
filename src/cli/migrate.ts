import { describeError } from '../chain/errors.ts';
import { databaseUrl, openPostgres } from '../storage/db.ts';
import { migrate } from '../storage/migrations.ts';

/**
 * Brings the database schema up to date.
 *   node src/cli/migrate.ts                       production: TimescaleDB is required
 *   node src/cli/migrate.ts --without-timescale   plain PostgreSQL for development: plain tables,
 *                                                 no partitioning or compression
 */
async function main(): Promise<void> {
  const db = openPostgres(databaseUrl());
  try {
    const timescale = process.argv.includes('--without-timescale') ? 'skip' : 'require';
    const result = await migrate(db, { timescale });
    console.log(`applied: ${result.applied.join(', ') || 'none'}`);
    if (result.skipped.length > 0) console.log(`skipped (need TimescaleDB): ${result.skipped.join(', ')}`);
  } finally {
    await db.close();
  }
}

main().catch((error) => {
  console.error(describeError(error));
  process.exitCode = 1;
});
