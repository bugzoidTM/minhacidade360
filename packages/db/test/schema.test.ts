import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PILOT_CATEGORIES, categoryForCnae } from '@mc360/domain';
import {
  loadMigrations,
  migrateDown,
  migrateUp,
  migrationStatus,
  seedAll,
  seedCities,
  type SqlExecutor,
} from '../src';
import { createTestDb, type TestDb } from '../src/testing';

async function snapshot(db: SqlExecutor): Promise<Record<string, unknown[]>> {
  const q = async (sql: string) => (await db.query(sql)).rows;
  return {
    columns:
      await q(`SELECT table_name, column_name, data_type, is_nullable FROM information_schema.columns
                      WHERE table_schema = 'mc' ORDER BY table_name, ordinal_position`),
    constraints: await q(`SELECT conrelid::regclass::text AS tbl, conname FROM pg_constraint
                          WHERE connamespace = 'mc'::regnamespace ORDER BY 1, 2`),
    policies: await q(
      `SELECT tablename, policyname, cmd FROM pg_policies WHERE schemaname = 'mc' ORDER BY 1, 2`,
    ),
    triggers:
      await q(`SELECT c.relname AS tbl, t.tgname FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
                       WHERE c.relnamespace = 'mc'::regnamespace AND NOT t.tgisinternal ORDER BY 1, 2`),
    functions: await q(
      `SELECT proname FROM pg_proc WHERE pronamespace = 'mc'::regnamespace ORDER BY 1`,
    ),
  };
}

describe('migrações', () => {
  let t: TestDb;
  beforeAll(async () => {
    t = await createTestDb({ migrate: false });
  }, 180_000);
  afterAll(async () => t.close());

  const migrations = loadMigrations();

  it('toda migração tem rollback e a sequência não tem lacunas', () => {
    expect(migrations.length).toBeGreaterThanOrEqual(7);
    expect(migrations.every((m) => m.down !== null)).toBe(true);
    expect(migrations.map((m) => m.id)).toEqual(
      migrations.map((_, i) => String(i + 1).padStart(4, '0')),
    );
  });

  it('aplica em ordem e é idempotente', async () => {
    const first = await migrateUp(t.db, migrations);
    expect(first).toHaveLength(migrations.length);
    const again = await migrateUp(t.db, migrations);
    expect(again).toHaveLength(0);
    const status = await migrationStatus(t.db, migrations);
    expect(status.pending).toHaveLength(0);
    expect(status.applied).toHaveLength(migrations.length);
  });

  it('RLS está habilitada em TODAS as tabelas do schema mc', async () => {
    const { rows } = await t.db.query<{ relname: string }>(
      `SELECT c.relname FROM pg_class c WHERE c.relnamespace = 'mc'::regnamespace
         AND c.relkind IN ('r', 'p') AND NOT c.relrowsecurity ORDER BY 1`,
    );
    expect(rows.map((r) => r.relname)).toEqual([]);
  });

  it('papéis de runtime não são superusuário, nem BYPASSRLS, nem donos de objeto', async () => {
    const { rows } = await t.db.query<{
      rolname: string;
      rolsuper: boolean;
      rolbypassrls: boolean;
      rolcanlogin: boolean;
    }>(
      `SELECT rolname, rolsuper, rolbypassrls, rolcanlogin FROM pg_roles WHERE rolname IN ('mc_app', 'mc_worker') ORDER BY 1`,
    );
    expect(rows.map((r) => r.rolname)).toEqual(['mc_app', 'mc_worker']);
    for (const r of rows) {
      expect(r.rolsuper).toBe(false);
      expect(r.rolbypassrls).toBe(false);
      expect(r.rolcanlogin).toBe(false);
    }
    const owned = await t.db.query(
      `SELECT 1 FROM pg_class c JOIN pg_roles r ON r.oid = c.relowner
        WHERE c.relnamespace = 'mc'::regnamespace AND r.rolname IN ('mc_app', 'mc_worker')`,
    );
    expect(owned.rows).toHaveLength(0);
  });

  it('PUBLIC não executa as funções de autorização', async () => {
    const { rows } = await t.db.query<{ proname: string; acl: string | null }>(
      `SELECT p.proname, p.proacl::text AS acl FROM pg_proc p
        WHERE p.pronamespace = 'mc'::regnamespace AND p.proname IN ('can', 'can_anywhere', 'is_admin')`,
    );
    expect(rows.length).toBeGreaterThanOrEqual(3);
    for (const r of rows) {
      // ACL com "=X/" (grant a PUBLIC) não pode existir
      expect(r.acl ?? '').not.toMatch(/(^|,|\{)=X\//);
    }
  });

  it('detecta migração alterada depois de aplicada', async () => {
    const tampered = migrations.map((m, i) => (i === 1 ? { ...m, checksum: 'x'.repeat(64) } : m));
    await expect(migrationStatus(t.db, tampered)).rejects.toThrow(/alterada depois de aplicada/);
  });

  it('detecta migração aplicada que sumiu do repositório', async () => {
    await expect(migrationStatus(t.db, migrations.slice(0, 3))).rejects.toThrow(/não existe mais/);
  });

  it('ciclo down → up reconstrói exatamente o mesmo schema', async () => {
    const before = await snapshot(t.db);
    const undone = await migrateDown(t.db, migrations, { steps: migrations.length });
    expect(undone).toHaveLength(migrations.length);
    const gone = await t.db.query(`SELECT 1 FROM pg_namespace WHERE nspname = 'mc'`);
    expect(gone.rows).toHaveLength(0);
    await migrateUp(t.db, migrations);
    expect(await snapshot(t.db)).toEqual(before);
  });
});

describe('seeds', () => {
  let t: TestDb;
  beforeAll(async () => {
    t = await createTestDb();
  }, 180_000);
  afterAll(async () => t.close());

  it('Teixeira de Freitas: dados do IBGE, fuso e limite válido com área plausível', async () => {
    await seedAll(t.db, { env: 'test' });
    const { rows } = await t.db.query<{
      uf: string;
      slug: string;
      timezone: string;
      status: string;
      is_test: boolean;
      valid: boolean;
      km2: number;
      covers_center: boolean;
      covers_itabuna: boolean;
    }>(
      `SELECT uf, slug, timezone, status, is_test, ST_IsValid(boundary) AS valid,
              ST_Area(boundary::geography) / 1e6 AS km2,
              ST_Covers(boundary, ST_SetSRID(ST_MakePoint(-39.742, -17.535), 4326)) AS covers_center,
              ST_Covers(boundary, ST_SetSRID(ST_MakePoint(-39.268, -16.449), 4326)) AS covers_itabuna
         FROM mc.cities WHERE ibge_code = '2931350'`,
    );
    const city = rows[0]!;
    expect(city).toMatchObject({
      uf: 'BA',
      slug: 'teixeira-de-freitas',
      timezone: 'America/Bahia',
    });
    expect(city.valid).toBe(true);
    expect(Number(city.km2)).toBeGreaterThan(900);
    expect(Number(city.km2)).toBeLessThan(1500);
    expect(city.covers_center).toBe(true);
    expect(city.covers_itabuna).toBe(false);
    // Nasce em preparação: nada é público antes da aprovação do dono.
    expect(city.status).toBe('preparacao');
    expect(city.is_test).toBe(false);
  });

  it('o fuso de cada cidade existe no banco', async () => {
    const { rows } = await t.db.query(
      `SELECT 1 FROM pg_timezone_names WHERE name = 'America/Bahia'`,
    );
    expect(rows).toHaveLength(1);
  });

  it('é idempotente: reexecutar não duplica cidades, categorias nem mapeamentos', async () => {
    const count = async () =>
      (
        await t.db.query<{ c: number; k: number; m: number }>(
          `SELECT (SELECT count(*) FROM mc.cities)::int AS c, (SELECT count(*) FROM mc.categories)::int AS k,
                  (SELECT count(*) FROM mc.category_cnae)::int AS m`,
        )
      ).rows[0]!;
    await seedAll(t.db, { env: 'test' });
    const a = await count();
    await seedAll(t.db, { env: 'test' });
    expect(await count()).toEqual(a);
    expect(a.k).toBe(PILOT_CATEGORIES.length);
    expect(a.k).toBe(10);
  });

  it('reexecutar o seed NÃO reverte o status operacional da cidade', async () => {
    await t.db.query(`UPDATE mc.cities SET status = 'suspensa' WHERE ibge_code = '2931350'`);
    await seedCities(t.db, { env: 'test' });
    const { rows } = await t.db.query<{ status: string }>(
      `SELECT status FROM mc.cities WHERE ibge_code = '2931350'`,
    );
    expect(rows[0]?.status).toBe('suspensa');
    await t.db.query(`UPDATE mc.cities SET status = 'preparacao' WHERE ibge_code = '2931350'`);
  });

  it('cidade fictícia de teste: só quando pedida, nunca pública, e proibida em produção', async () => {
    const none = await t.db.query(`SELECT 1 FROM mc.cities WHERE is_test`);
    expect(none.rows).toHaveLength(0);
    await seedCities(t.db, { env: 'test', includeTestCity: true });
    const { rows } = await t.db.query<{ status: string; ibge_code: string }>(
      `SELECT status, ibge_code FROM mc.cities WHERE is_test`,
    );
    expect(rows).toEqual([{ status: 'teste', ibge_code: '9999996' }]);
    await expect(
      t.db.query(`UPDATE mc.cities SET status = 'publica' WHERE is_test`),
    ).rejects.toThrow(/cities_test_consistency/);
    await expect(seedCities(t.db, { env: 'production', includeTestCity: true })).rejects.toThrow(
      /nunca é criada em produção/,
    );
  });

  it('mapeia CNAE para a categoria pelo prefixo mais longo', () => {
    expect(categoryForCnae('4711-3/02')).toBe('supermercados');
    expect(categoryForCnae('5611201')).toBe('alimentacao');
    expect(categoryForCnae('4771-7/01')).toBe('farmacias-e-saude');
    expect(categoryForCnae('8630504')).toBe('farmacias-e-saude'); // prefixo "86"
    expect(categoryForCnae('4321500')).toBe('servicos-domesticos-e-tecnicos'); // 4321 vence "43"
    expect(categoryForCnae('4399103')).toBe('construcao'); // sem prefixo mais específico → "43"
    expect(categoryForCnae('5510801')).toBe('hospedagem');
    expect(categoryForCnae('9602501')).toBe('beleza');
    expect(categoryForCnae('0111301')).toBeNull(); // agricultura: sem categoria elegível
  });
});
