import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { databaseUrl, openPostgres, type PostgresDb } from '../src/storage/db.ts';
import { migrate } from '../src/storage/migrations.ts';

/**
 * The real `pg` driver against an embedded PostgreSQL that speaks the wire protocol: this is
 * the code path the collector uses, minus a real server.
 */
let pglite: PGlite;
let server: PGLiteSocketServer;
let db: PostgresDb;

beforeAll(async () => {
  pglite = await PGlite.create();
  server = new PGLiteSocketServer({ db: pglite, port: 0, host: '127.0.0.1' });
  await server.start();
  db = openPostgres(`postgres://postgres:postgres@${server.getServerConn()}/postgres?sslmode=disable`);
});
afterAll(async () => {
  await db.close();
  await server.stop();
  await pglite.close();
});

describe('openPostgres', () => {
  it('runs the migrations and returns typed values', async () => {
    expect(await migrate(db, { timescale: 'skip' })).toEqual({ applied: [1, 3], skipped: [2] });
    const at = new Date('2026-12-09T10:00:00.000Z');
    await db.query(
      `INSERT INTO collector_pass (taken_at, reserve_count, duration_ms, problems) VALUES ($1, $2, $3, $4::jsonb)`,
      [at.toISOString(), 3, 120, JSON.stringify(['a problem'])],
    );
    const { rows } = await db.query('SELECT * FROM collector_pass');
    expect(rows).toEqual([
      {
        taken_at: at,
        reserve_count: 3,
        duration_ms: 120,
        problems: ['a problem'],
        epoch: null,
        checkpoint_start: null,
        checkpoint_end: null,
      },
    ]);
  });

  it('commits a transaction that returns and rolls back one that throws', async () => {
    await db.query('CREATE TABLE note (body text PRIMARY KEY)');
    expect(await db.transaction(async (tx) => (await tx.query('INSERT INTO note VALUES ($1) RETURNING body', ['kept'])).rows)).toEqual([
      { body: 'kept' },
    ]);
    await expect(
      db.transaction(async (tx) => {
        await tx.query('INSERT INTO note VALUES ($1)', ['lost']);
        throw new Error('changed my mind');
      }),
    ).rejects.toThrow('changed my mind');
    expect((await db.query('SELECT body FROM note')).rows).toEqual([{ body: 'kept' }]);
  });
});

describe('databaseUrl', () => {
  it('reads DATABASE_URL and says what to set when it is missing', () => {
    expect(databaseUrl({ DATABASE_URL: 'postgres://x' })).toBe('postgres://x');
    expect(() => databaseUrl({})).toThrow(/DATABASE_URL is not set/);
    expect(() => databaseUrl({ DATABASE_URL: '' })).toThrow(/DATABASE_URL is not set/);
  });
});
