import pg from 'pg';

/**
 * The little of a PostgreSQL client the project uses. The collector runs on a `pg` pool;
 * tests run the same SQL on an embedded PostgreSQL.
 */
export interface Db {
  query<Row = Record<string, unknown>>(text: string, params?: unknown[]): Promise<{ rows: Row[] }>;
  /** Runs `work` in one transaction: committed when it returns, rolled back when it throws. */
  transaction<T>(work: (tx: Db) => Promise<T>): Promise<T>;
}

export interface PostgresDb extends Db {
  close(): Promise<void>;
}

/** Opens a small connection pool. `connectionString` is a `postgres://` URL. */
export function openPostgres(connectionString: string): PostgresDb {
  const pool = new pg.Pool({ connectionString, max: 2 });
  // An idle connection dropped by the server must not crash the process; the next query reconnects.
  pool.on('error', (error) => console.error(`database connection lost: ${error.message}`));

  const wrap = (runner: pg.Pool | pg.PoolClient): Db['query'] =>
    async <Row>(text: string, params?: unknown[]) => {
      const result = await runner.query(text, params);
      return { rows: result.rows as Row[] };
    };

  return {
    query: wrap(pool),
    async transaction(work) {
      const client = await pool.connect();
      const tx: Db = {
        query: wrap(client),
        transaction: () => Promise.reject(new Error('nested transactions are not supported')),
      };
      try {
        await client.query('BEGIN');
        const result = await work(tx);
        await client.query('COMMIT');
        return result;
      } catch (error) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw error;
      } finally {
        client.release();
      }
    },
    close: () => pool.end(),
  };
}

/** The database URL from the environment, or an error that says what to set. */
export function databaseUrl(env: NodeJS.ProcessEnv = process.env): string {
  const url = env.DATABASE_URL;
  if (url === undefined || url === '') {
    throw new Error('DATABASE_URL is not set (see .env.example)');
  }
  return url;
}
