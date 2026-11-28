/**
 * Backup/restauração (F0-05) no PostgreSQL embutido: tira uma cópia física do diretório de dados,
 * restaura em uma instância NOVA e compara o conteúdo tabela a tabela. Em PostgreSQL real (CI e
 * staging) o equivalente é infra/backup/restore-test.sh (pg_dump → pg_restore → mesma comparação).
 */
import { PGlite } from '@electric-sql/pglite';
import { postgis } from '@electric-sql/pglite-postgis';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { unaccent } from '@electric-sql/pglite/contrib/unaccent';
import { describe, expect, it } from 'vitest';
import { loadMigrations, migrateUp, migrationStatus, runInSession, type SqlExecutor } from '../src';
import { createPgliteExecutor } from '../src/adapters/pglite';
import { buildWorld } from './fixtures';

const extensions = { postgis, pg_trgm, unaccent };

async function fingerprint(db: SqlExecutor): Promise<Record<string, string>> {
  const { rows: tables } = await db.query<{ relname: string }>(
    `SELECT relname FROM pg_class WHERE relnamespace = 'mc'::regnamespace AND relkind = 'r' ORDER BY relname`,
  );
  const out: Record<string, string> = {};
  for (const { relname } of tables) {
    const { rows } = await db.query<{ n: number; h: string }>(
      `SELECT count(*)::int AS n, md5(COALESCE(string_agg(x::text, '|' ORDER BY x::text), '')) AS h FROM mc.${relname} x`,
    );
    out[relname] = `${rows[0]!.n}:${rows[0]!.h}`;
  }
  return out;
}

describe('backup e restauração', () => {
  it('restaura uma cópia idêntica, com RLS, papéis e migrações íntegros', async () => {
    const original = await PGlite.create({ extensions });
    const db = createPgliteExecutor(original);
    await migrateUp(db, loadMigrations());
    const world = await buildWorld(db);
    const before = await fingerprint(db);
    expect(Object.keys(before).length).toBeGreaterThanOrEqual(14);
    expect(before.cities?.startsWith('3:')).toBe(true); // TdF, vizinha de teste e cidade fictícia

    const backup = await original.dumpDataDir('gzip');
    await original.close();

    const restored = await PGlite.create({ loadDataDir: backup, extensions });
    const rdb = createPgliteExecutor(restored);
    try {
      expect(await fingerprint(rdb)).toEqual(before);
      const status = await migrationStatus(rdb, loadMigrations());
      expect(status.pending).toHaveLength(0);

      // o isolamento sobrevive à restauração
      const slugs = await runInSession(rdb, {}, async (tx) =>
        (await tx.query<{ slug: string }>('SELECT slug FROM mc.businesses')).rows.map(
          (r) => r.slug,
        ),
      );
      expect(slugs).toEqual(['mercado-modelo-n1']);
      const tdfHidden = await runInSession(
        rdb,
        { userId: world.users.ownerA2 },
        async (tx) =>
          (await tx.query('SELECT 1 FROM mc.businesses WHERE id = $1', [world.biz.A1])).rows.length,
      );
      expect(tdfHidden).toBe(0);

      // a trilha de auditoria continua imutável
      await expect(rdb.query('DELETE FROM mc.audit_logs')).rejects.toThrow(/append-only/);
    } finally {
      await restored.close();
    }
  }, 240_000);
});
