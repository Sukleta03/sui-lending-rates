import { PGlite } from '@electric-sql/pglite';
import type { Db } from '../../src/storage/db.ts';

/** A fresh in-memory PostgreSQL for one test, behind the project's `Db` interface. */
export async function openTestDb(): Promise<Db & { close(): Promise<void> }> {
  const pglite = await PGlite.create();
  const wrap = (runner: Pick<PGlite, 'query'>): Db['query'] =>
    async <Row>(text: string, params?: unknown[]) => {
      const result = await runner.query<Row>(text, params);
      return { rows: result.rows };
    };
  return {
    query: wrap(pglite),
    transaction: (work) =>
      pglite.transaction((tx) =>
        work({
          query: wrap(tx as unknown as Pick<PGlite, 'query'>),
          transaction: () => Promise.reject(new Error('nested transactions are not supported')),
        }),
      ) as Promise<never>,
    close: () => pglite.close(),
  };
}
