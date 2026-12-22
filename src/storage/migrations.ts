import type { Db } from './db.ts';

interface Migration {
  version: number;
  name: string;
  /** One SQL statement each. */
  statements: string[];
  /**
   * Needs the TimescaleDB extension. Such a migration runs statement by statement outside a
   * transaction, and every statement is safe to repeat.
   */
  timescale?: true;
}

/** Sample tables are cut into pieces of this length and compressed once a piece is this old. */
const CHUNK = "INTERVAL '7 days'";

/**
 * Schema history. Once a database exists somewhere, applied migrations are never edited and
 * a change is a new entry.
 *
 * The sample tables carry no foreign keys: they become TimescaleDB hypertables, where
 * foreign keys are restricted, and the collector only writes ids it has just resolved.
 */
const MIGRATIONS: Migration[] = [
  {
    version: 1,
    name: 'base tables',
    statements: [
      `CREATE TABLE coin (
         coin_type   text PRIMARY KEY,
         symbol      text NOT NULL,
         name        text NOT NULL,
         decimals    integer,
         icon_url    text,
         updated_at  timestamptz NOT NULL
       )`,
      `CREATE TABLE reserve (
         reserve_id     integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
         protocol       text NOT NULL,
         market_id      text NOT NULL,
         coin_type      text NOT NULL,
         market_label   text NOT NULL,
         first_seen_at  timestamptz NOT NULL,
         UNIQUE (protocol, market_id, coin_type)
       )`,
      // The checkpoints bracket the pass: its data comes from somewhere between them.
      `CREATE TABLE collector_pass (
         taken_at          timestamptz PRIMARY KEY,
         reserve_count     integer NOT NULL,
         duration_ms       integer NOT NULL,
         problems          jsonb NOT NULL,
         epoch             integer,
         checkpoint_start  bigint,
         checkpoint_end    bigint
       )`,
      // A row is written only when a reserve's curve differs from its previous one.
      `CREATE TABLE reserve_rate_model (
         reserve_id  integer NOT NULL REFERENCES reserve,
         valid_from  timestamptz NOT NULL,
         model       jsonb NOT NULL,
         PRIMARY KEY (reserve_id, valid_from)
       )`,
      `CREATE TABLE reserve_sample (
         taken_at                   timestamptz NOT NULL,
         reserve_id                 integer NOT NULL,
         price_usd                  double precision NOT NULL,
         price_trusted              boolean NOT NULL,
         price_updated_at           timestamptz,
         price_smoothed_usd         double precision,
         borrowed                   double precision NOT NULL,
         available                  double precision NOT NULL,
         supplied                   double precision NOT NULL,
         utilization                double precision NOT NULL,
         borrow_apr                 double precision NOT NULL,
         supply_apr                 double precision NOT NULL,
         borrow_index               double precision NOT NULL,
         supply_index               double precision NOT NULL,
         supply_reward_apr          double precision NOT NULL,
         borrow_reward_apr          double precision NOT NULL,
         deposit_capacity           double precision,
         borrow_capacity            double precision NOT NULL,
         supply_cap                 double precision,
         borrow_cap                 double precision,
         supply_cap_usd             double precision,
         borrow_cap_usd             double precision,
         outflow_limit              double precision,
         outflow_used               double precision,
         outflow_window_s           integer,
         open_ltv                   double precision NOT NULL,
         liquidation_threshold      double precision NOT NULL,
         liquidation_bonus          double precision NOT NULL,
         liquidation_penalty        double precision NOT NULL,
         collateral_deposited       double precision,
         collateral_cap             double precision,
         borrow_weight              double precision NOT NULL,
         borrow_fee                 double precision NOT NULL,
         flash_loan_fee             double precision,
         protocol_fees              double precision,
         supplier_count             integer,
         borrower_count             integer,
         isolated                   boolean NOT NULL,
         collateral_earns_interest  boolean NOT NULL,
         state_updated_at           timestamptz,
         PRIMARY KEY (reserve_id, taken_at)
       )`,
      // `ordinal` is the program's position in the reserve's list: two programs may pay the same coin.
      // Emission and budget are in the reward coin's smallest units (see coin.decimals).
      `CREATE TABLE reward_sample (
         taken_at               timestamptz NOT NULL,
         reserve_id             integer NOT NULL,
         side                   text NOT NULL CHECK (side IN ('supply', 'borrow')),
         ordinal                smallint NOT NULL,
         coin_type              text NOT NULL,
         apr                    double precision,
         starts_at              timestamptz,
         ends_at                timestamptz,
         emission_raw_per_year  double precision NOT NULL,
         budget_raw             double precision,
         PRIMARY KEY (reserve_id, side, ordinal, taken_at)
       )`,
      `CREATE TABLE market_sample (
         taken_at           timestamptz NOT NULL,
         protocol           text NOT NULL,
         market_id          text NOT NULL,
         market_label       text NOT NULL,
         account_count      integer,
         outflow_limit_usd  double precision,
         outflow_used_usd   double precision,
         outflow_window_s   integer,
         bad_debt_usd       double precision,
         PRIMARY KEY (protocol, market_id, taken_at)
       )`,
      // Change logs: a row is written only when the value differs from the previous one.
      `CREATE TABLE token_rate (
         coin_type       text NOT NULL,
         valid_from      timestamptz NOT NULL,
         base_coin_type  text NOT NULL,
         rate            double precision NOT NULL,
         PRIMARY KEY (coin_type, valid_from)
       )`,
      `CREATE TABLE pair_mode (
         protocol               text NOT NULL,
         market_id              text NOT NULL,
         mode_id                text NOT NULL,
         collateral_coin_type   text NOT NULL,
         debt_coin_type         text NOT NULL,
         valid_from             timestamptz NOT NULL,
         open_ltv               double precision NOT NULL,
         liquidation_threshold  double precision NOT NULL,
         liquidation_bonus      double precision NOT NULL,
         active                 boolean NOT NULL,
         PRIMARY KEY (protocol, market_id, mode_id, collateral_coin_type, debt_coin_type, valid_from)
       )`,
      // Everything a pass read from the chain, as gzip-compressed JSON keyed by object id.
      `CREATE TABLE raw_archive (
         taken_at      timestamptz PRIMARY KEY,
         object_count  integer NOT NULL,
         json_bytes    integer NOT NULL,
         payload       bytea NOT NULL
       )`,
    ],
  },
  {
    version: 2,
    name: 'time partitioning and compression (TimescaleDB 2.18 or newer)',
    timescale: true,
    statements: [
      `CREATE EXTENSION IF NOT EXISTS timescaledb`,
      ...[
        { table: 'reserve_sample', segmentBy: 'reserve_id' },
        { table: 'reward_sample', segmentBy: 'reserve_id' },
        { table: 'market_sample', segmentBy: 'market_id' },
      ].flatMap(({ table, segmentBy }) => [
        `SELECT create_hypertable('${table}', by_range('taken_at', ${CHUNK}), if_not_exists => TRUE, migrate_data => TRUE)`,
        `ALTER TABLE ${table} SET (
           timescaledb.enable_columnstore,
           timescaledb.segmentby = '${segmentBy}',
           timescaledb.orderby = 'taken_at DESC'
         )`,
        `CALL add_columnstore_policy('${table}', after => ${CHUNK}, if_not_exists => TRUE)`,
      ]),
    ],
  },
  {
    // A reward stream whose emission could not be computed is stored as NULL, not as 0: a 0 reads
    // as a program that pays nothing. Plain PostgreSQL and TimescaleDB 2.32 (compressed chunks too) take it.
    version: 3,
    name: 'reward emission may be unknown',
    statements: [`ALTER TABLE reward_sample ALTER COLUMN emission_raw_per_year DROP NOT NULL`],
  },
];

export const LATEST_SCHEMA_VERSION = MIGRATIONS[MIGRATIONS.length - 1]!.version;

/** The one migration that plain PostgreSQL cannot take. */
export const TIMESCALE_MIGRATION = 2;

export interface MigrateOptions {
  /**
   * `require` (production): fail if the TimescaleDB extension is not installed.
   * `skip` (development and tests on plain PostgreSQL): leave TimescaleDB migrations unapplied;
   * a later run with `require` applies them.
   */
  timescale: 'require' | 'skip';
}

export interface MigrateResult {
  applied: number[];
  skipped: number[];
}

/** Brings the schema up to date. Safe to run again: applied migrations are skipped. */
export async function migrate(db: Db, options: MigrateOptions): Promise<MigrateResult> {
  await db.query(
    `CREATE TABLE IF NOT EXISTS schema_migration (
       version     integer PRIMARY KEY,
       name        text NOT NULL,
       applied_at  timestamptz NOT NULL DEFAULT now()
     )`,
  );
  const done = await appliedVersions(db);
  const result: MigrateResult = { applied: [], skipped: [] };

  for (const migration of MIGRATIONS) {
    if (done.has(migration.version)) continue;
    const record = (runner: Db) =>
      runner.query('INSERT INTO schema_migration (version, name) VALUES ($1, $2)', [migration.version, migration.name]);

    if (migration.timescale) {
      if (options.timescale === 'skip') {
        result.skipped.push(migration.version);
        continue;
      }
      if (!(await timescaleAvailable(db))) {
        throw new Error(
          `migration ${migration.version} (${migration.name}) needs the TimescaleDB extension, which this server does not offer`,
        );
      }
      for (const statement of migration.statements) await db.query(statement);
      await record(db);
    } else {
      await db.transaction(async (tx) => {
        for (const statement of migration.statements) await tx.query(statement);
        await record(tx);
      });
    }
    result.applied.push(migration.version);
  }
  return result;
}

/** Versions of the known migrations that are not applied yet. Empty when the schema is current. */
export async function pendingMigrations(db: Db): Promise<number[]> {
  const table = await db.query<{ present: boolean }>(`SELECT to_regclass('schema_migration') IS NOT NULL AS present`);
  const done = table.rows[0]?.present ? await appliedVersions(db) : new Set<number>();
  return MIGRATIONS.map((migration) => migration.version).filter((version) => !done.has(version));
}

async function appliedVersions(db: Db): Promise<Set<number>> {
  const { rows } = await db.query<{ version: number }>('SELECT version FROM schema_migration');
  return new Set(rows.map((row) => row.version));
}

async function timescaleAvailable(db: Db): Promise<boolean> {
  const { rows } = await db.query(`SELECT 1 FROM pg_available_extensions WHERE name = 'timescaledb'`);
  return rows.length > 0;
}
