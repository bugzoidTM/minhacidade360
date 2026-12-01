/**
 * Banco de teste. Por padrão: PostgreSQL + PostGIS embutido (PGlite, sem Docker).
 * Com TEST_DATABASE_URL (usuário com CREATE DATABASE): cria um banco temporário no PostgreSQL real
 * e roda a MESMA suíte lá — é o que o CI faz com a imagem postgis/postgis.
 */
import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { createPgExecutor } from './adapters/pg';
import { createPgliteExecutor } from './adapters/pglite';
import { loadMigrations, migrateUp, type Migration } from './migrate';
import type { SqlExecutor } from './types';

export interface PgliteServer {
  /** String de conexão postgres:// (sem senha: o servidor de teste não autentica). */
  url: string;
  close(): Promise<void>;
}

/**
 * Sobe um PostgreSQL+PostGIS embutido exposto por protocolo de rede (porta livre, só 127.0.0.1),
 * com as migrações aplicadas. Serve para testar o caminho real da API/CLI (`pg` por socket) sem Docker.
 */
export async function startPgliteServer(
  options: { migrate?: boolean } = {},
): Promise<PgliteServer> {
  const [{ PGlite }, { PGLiteSocketServer }, { postgis }, { pg_trgm }, { unaccent }, net] =
    await Promise.all([
      import('@electric-sql/pglite'),
      import('@electric-sql/pglite-socket'),
      import('@electric-sql/pglite-postgis'),
      import('@electric-sql/pglite/contrib/pg_trgm'),
      import('@electric-sql/pglite/contrib/unaccent'),
      import('node:net'),
    ]);
  const pglite = await PGlite.create({ extensions: { postgis, pg_trgm, unaccent } });
  if (options.migrate ?? true) await migrateUp(createPgliteExecutor(pglite), loadMigrations());
  const port = await new Promise<number>((resolve, reject) => {
    const probe = net.createServer();
    probe.listen(0, '127.0.0.1', () => {
      const { port: free } = probe.address() as { port: number };
      probe.close(() => resolve(free));
    });
    probe.on('error', reject);
  });
  const server = new PGLiteSocketServer({ db: pglite, port, host: '127.0.0.1', maxConnections: 4 });
  await server.start();
  return {
    url: `postgres://postgres@127.0.0.1:${port}/postgres`,
    async close() {
      await server.stop();
      await pglite.close();
    },
  };
}

export interface TestDb {
  db: SqlExecutor;
  kind: 'pglite' | 'postgres';
  close(): Promise<void>;
}

export async function createTestDb(
  options: { migrate?: boolean; migrations?: Migration[] } = {},
): Promise<TestDb> {
  const migrate = options.migrate ?? true;
  const migrations = options.migrations ?? loadMigrations();
  const adminUrl = process.env.TEST_DATABASE_URL;
  let result: TestDb;

  if (adminUrl) {
    const dbName = `mc_test_${randomBytes(6).toString('hex')}`;
    const admin = new pg.Client({ connectionString: adminUrl });
    await admin.connect();
    await admin.query(`CREATE DATABASE ${dbName}`);
    await admin.end();
    const url = new URL(adminUrl);
    url.pathname = `/${dbName}`;
    const pool = new pg.Pool({ connectionString: url.toString(), max: 4 });
    result = {
      db: createPgExecutor(pool),
      kind: 'postgres',
      async close() {
        await pool.end();
        const cleaner = new pg.Client({ connectionString: adminUrl });
        await cleaner.connect();
        await cleaner.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
        await cleaner.end();
      },
    };
  } else {
    const [{ PGlite }, { postgis }, { pg_trgm }, { unaccent }] = await Promise.all([
      import('@electric-sql/pglite'),
      import('@electric-sql/pglite-postgis'),
      import('@electric-sql/pglite/contrib/pg_trgm'),
      import('@electric-sql/pglite/contrib/unaccent'),
    ]);
    const pglite = await PGlite.create({ extensions: { postgis, pg_trgm, unaccent } });
    result = {
      db: createPgliteExecutor(pglite),
      kind: 'pglite',
      async close() {
        await pglite.close();
      },
    };
  }

  if (migrate && adminUrl) {
    // Papéis (mc_app, mc_worker…) são do SERVIDOR, não do banco, e a trava da migração é por banco: dois arquivos de
    // teste migrando bancos temporários ao mesmo tempo disputavam o CREATE ROLE ("mc_app already exists", CI de
    // 01/12/2026). Uma trava do servidor, na conexão de administração, põe as migrações de teste em fila.
    const trava = new pg.Client({ connectionString: adminUrl });
    await trava.connect();
    try {
      await trava.query('SELECT pg_advisory_lock(7263601)');
      await migrateUp(result.db, migrations);
    } finally {
      await trava.query('SELECT pg_advisory_unlock(7263601)').catch(() => undefined);
      await trava.end();
    }
  } else if (migrate) await migrateUp(result.db, migrations);
  return result;
}
