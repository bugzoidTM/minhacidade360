/**
 * O adaptador `pg` é o caminho REAL de produção (API e CLI). Este teste o exercita por protocolo de
 * rede PostgreSQL (servidor de teste = PGlite exposto por socket), sem Docker: migração, seed,
 * sessão com RLS, rollback, transações aninhadas e códigos de erro do Postgres.
 * Contra um PostgreSQL de verdade, a suíte inteira roda no CI (TEST_DATABASE_URL).
 */
import { createServer } from 'node:net';
import { PGlite } from '@electric-sql/pglite';
import { postgis } from '@electric-sql/pglite-postgis';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { unaccent } from '@electric-sql/pglite/contrib/unaccent';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createPgExecutor,
  loadMigrations,
  migrateUp,
  migrationStatus,
  runInSession,
  seedAll,
  type SqlExecutor,
} from '../src';
import { buildWorld, type World } from './fixtures';

let pglite: PGlite;
let server: PGLiteSocketServer;
let pool: pg.Pool;
let db: SqlExecutor;
let w: World;

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const s = createServer();
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address() as { port: number };
      s.close(() => resolve(port));
    });
    s.on('error', reject);
  });
}

beforeAll(async () => {
  pglite = await PGlite.create({ extensions: { postgis, pg_trgm, unaccent } });
  const port = await freePort();
  server = new PGLiteSocketServer({ db: pglite, port, host: '127.0.0.1', maxConnections: 2 });
  await server.start();
  pool = new pg.Pool({
    connectionString: `postgres://postgres@127.0.0.1:${port}/postgres`,
    max: 1,
  });
  db = createPgExecutor(pool);
}, 180_000);

afterAll(async () => {
  await pool?.end();
  await server?.stop();
  await pglite?.close();
});

describe('adaptador pg (protocolo de rede)', () => {
  it('aplica migrações (scripts com vários comandos) e confirma o estado', async () => {
    const applied = await migrateUp(db, loadMigrations());
    expect(applied.length).toBeGreaterThanOrEqual(8);
    const status = await migrationStatus(db, loadMigrations());
    expect(status.pending).toHaveLength(0);
  });

  it('semeia com parâmetros ($n), JSON e ON CONFLICT, e é idempotente', async () => {
    await seedAll(db, { env: 'test', includeTestCity: true });
    await seedAll(db, { env: 'test', includeTestCity: true });
    const { rows } = await db.query<{ n: number }>('SELECT count(*)::int AS n FROM mc.cities');
    expect(rows[0]!.n).toBe(2);
  });

  it('monta o mundo de testes e o isolamento vale também por este adaptador', async () => {
    w = await buildWorld(db); // o seed é idempotente: reaproveita o que já foi semeado
    const anonymous = await runInSession(db, {}, async (tx) =>
      (await tx.query<{ slug: string }>('SELECT slug FROM mc.businesses')).rows.map((r) => r.slug),
    );
    expect(anonymous).toEqual(['mercado-modelo-n1']);
    const moderator = await runInSession(db, { userId: w.users.modTdf }, async (tx) =>
      (await tx.query<{ slug: string }>('SELECT slug FROM mc.businesses ORDER BY slug')).rows.map(
        (r) => r.slug,
      ),
    );
    expect(moderator).toEqual(['farmacia-modelo-a2', 'mercado-modelo-n1', 'padaria-modelo-a1']);
    // o papel volta ao normal fora da transação (SET LOCAL não vaza para a conexão do pool)
    const who = await db.query<{ u: string }>('SELECT current_user AS u');
    expect(who.rows[0]!.u).toBe('postgres');
  });

  it('o contexto RLS não vaza entre transações na mesma conexão do pool', async () => {
    await runInSession(db, { userId: w.users.admin, mfa: true }, async (tx) => {
      expect((await tx.query('SELECT 1 FROM mc.audit_logs')).rows.length).toBeGreaterThan(0);
    });
    const leaked = await db.query<{ v: string | null }>(
      `SELECT current_setting('mc.user_id', true) AS v`,
    );
    expect(leaked.rows[0]!.v ?? '').toBe('');
  });

  it('erro dentro da transação desfaz tudo e devolve a conexão ao pool', async () => {
    await expect(
      db.transaction(async (tx) => {
        await tx.query(
          `INSERT INTO mc.categories (slug, name) VALUES ('temporaria', 'Temporária')`,
        );
        await tx.query(`INSERT INTO mc.categories (slug, name) VALUES ('temporaria', 'Duplicada')`);
      }),
    ).rejects.toMatchObject({ code: '23505' }); // unique_violation preservado
    expect(
      (await db.query('SELECT 1 FROM mc.categories WHERE slug = $1', ['temporaria'])).rows,
    ).toHaveLength(0);
    // pool saudável: a próxima operação não trava
    expect((await db.query<{ ok: number }>('SELECT 1 AS ok')).rows[0]!.ok).toBe(1);
    expect(pool.idleCount + pool.waitingCount).toBeGreaterThanOrEqual(0);
  });

  it('transação aninhada reutiliza a mesma transação (um erro desfaz o conjunto)', async () => {
    await expect(
      db.transaction(async (outer) => {
        await outer.query(`INSERT INTO mc.categories (slug, name) VALUES ('aninhada', 'A')`);
        await outer.transaction(async (inner) => {
          await inner.query(`INSERT INTO mc.categories (slug, name) VALUES ('aninhada-2', 'B')`);
        });
        throw new Error('falha proposital');
      }),
    ).rejects.toThrow('falha proposital');
    expect(
      (await db.query(`SELECT 1 FROM mc.categories WHERE slug LIKE 'aninhada%'`)).rows,
    ).toHaveLength(0);
  });

  it('violação de RLS e de privilégio chegam com os códigos corretos do Postgres', async () => {
    await expect(
      runInSession(db, {}, (tx) =>
        tx.query(
          `INSERT INTO mc.businesses (city_id, name, slug, source) VALUES ($1, 'X', 'x', 'manual')`,
          [w.cities.neighbor],
        ),
      ),
    ).rejects.toMatchObject({ code: '42501' }); // insufficient_privilege (RLS)
    await expect(
      runInSession(db, {}, (tx) => tx.query('SELECT 1 FROM mc.source_records')),
    ).rejects.toMatchObject({ code: '42501' });
  });
});
