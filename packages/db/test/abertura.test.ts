/* eslint-disable @typescript-eslint/no-explicit-any -- respostas JSON de teste sem esquema */
/**
 * ABERTURA DA CIDADE (migração 0017, F1-06d): o administrador (com 2º fator) abre a cidade e publica os aprovados de
 * uma vez, com prévia e relatório; tirar a cidade do ar e reabrir. Provado no banco, como a API chama.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runInSession, type SqlExecutor } from '../src';
import { createTestDb, type TestDb } from '../src/testing';
import { buildWorld, type World } from './fixtures';

let t: TestDb;
let w: World;

const as = <T>(userId: string | null, fn: (tx: SqlExecutor) => Promise<T>, mfa = true) =>
  runInSession(t.db, { userId, mfa }, fn, { commit: true });
const owner = async (sql: string, params: unknown[] = []) =>
  (await t.db.query<Record<string, any>>(sql, params)).rows;

const SQUARE = JSON.stringify({
  type: 'Polygon',
  coordinates: [
    [
      [-39.6, -17.1],
      [-39.4, -17.1],
      [-39.4, -16.9],
      [-39.6, -16.9],
      [-39.6, -17.1],
    ],
  ],
});

let seq = 0;
async function newCity(label: string): Promise<{ id: string; mod: string }> {
  const n = ++seq;
  const id = (
    await owner(
      `INSERT INTO mc.cities (ibge_code, uf, slug, name, timezone, boundary, status)
       VALUES ($1, 'BA', $2, $3, 'America/Bahia', ST_Multi(ST_SetSRID(ST_GeomFromGeoJSON($4), 4326)), 'preparacao')
       RETURNING id`,
      [`29${String(70000 + n)}`, `abre-${label}-${n}`, `Cidade ${label}`, SQUARE],
    )
  )[0]!.id as string;
  const mod = (
    await owner(`INSERT INTO mc.users (email, display_name) VALUES ($1, 'mod') RETURNING id`, [
      `mod-abre-${n}@exemplo.test`,
    ])
  )[0]!.id as string;
  await owner(`INSERT INTO mc.memberships (user_id, role, city_id) VALUES ($1, 'moderador', $2)`, [
    mod,
    id,
  ]);
  return { id, mod };
}

/** Perfil aprovado e aguardando a cidade (como a fila da 0016 deixa), com endereço público. */
async function approved(city: string, name: string, approvedFlag = true): Promise<string> {
  const id = (
    await owner(
      `INSERT INTO mc.businesses (city_id, name, slug, status, source) VALUES ($1, $2, $3, 'importado', 'sintetico') RETURNING id`,
      [city, name, `abre-${++seq}`],
    )
  )[0]!.id as string;
  await owner(
    `INSERT INTO mc.business_categories (business_id, city_id, category_id, is_primary)
     SELECT $1, $2, id, true FROM mc.categories WHERE slug = 'alimentacao'`,
    [id, city],
  );
  await owner(
    `INSERT INTO mc.business_locations (business_id, city_id, street, precision, source, visibility)
     VALUES ($1, $2, 'Rua da Abertura', 'desconhecida', 'sintetico', 'publica')`,
    [id, city],
  );
  await owner(`UPDATE mc.businesses SET status = 'em_revisao' WHERE id = $1`, [id]);
  if (approvedFlag) await owner(`UPDATE mc.businesses SET approved_at = now() WHERE id = $1`, [id]);
  return id;
}

const preview = (u: string, city: string, mfa = true) =>
  as(
    u,
    async (tx) =>
      (await tx.query<{ r: any }>('SELECT mc.city_open_preview($1) AS r', [city])).rows[0]!.r,
    mfa,
  );
const open = (u: string, city: string, reason: string, mfa = true) =>
  as(
    u,
    async (tx) =>
      (await tx.query<{ r: any }>('SELECT mc.city_open($1, $2) AS r', [city, reason])).rows[0]!.r,
    mfa,
  );
const suspendCity = (u: string, city: string, reason: string) =>
  as(u, (tx) => tx.query('SELECT mc.city_suspend($1, $2)', [city, reason]));
const cityStatus = async (id: string) =>
  (await owner('SELECT status::text s FROM mc.cities WHERE id = $1', [id]))[0]!.s as string;
const publicIds = (city: string) =>
  runInSession(t.db, { userId: null }, async (tx) =>
    (
      await tx.query<{ id: string }>('SELECT id FROM mc.v_public_businesses WHERE city_id = $1', [
        city,
      ])
    ).rows
      .map((r) => r.id)
      .sort(),
  );

beforeAll(async () => {
  t = await createTestDb();
  w = await buildWorld(t.db);
}, 180_000);
afterAll(async () => t.close());

describe('abertura da cidade (F1-06d)', () => {
  it('só o administrador COM 2º fator; a moderação da cidade não abre', async () => {
    const c = await newCity('perm');
    await expect(preview(c.mod, c.id)).rejects.toThrow('cidade:sem_permissao');
    await expect(open(c.mod, c.id, 'Abrindo a cidade piloto.')).rejects.toThrow(
      'cidade:sem_permissao',
    );
    await expect(preview(w.users.admin, c.id, false)).rejects.toThrow('cidade:sem_permissao');
    await expect(preview(w.users.consumer, c.id)).rejects.toThrow('cidade:sem_permissao');
    expect(await cityStatus(c.id)).toBe('preparacao');
  });

  it('prévia mostra o que vai acontecer sem mudar nada; abrir publica os prontos e relata os recusados', async () => {
    const c = await newCity('abre');
    const ok = await approved(c.id, 'Bom Pão');
    const sup = await approved(c.id, 'Casa Suprimida');
    await owner(
      `INSERT INTO mc.suppressions (business_id, reason_code) VALUES ($1, 'residencial')`,
      [sup],
    );
    const vazio = await approved(c.id, 'Ateliê Escondido');
    await owner(`UPDATE mc.business_locations SET visibility = 'privada' WHERE business_id = $1`, [
      vazio,
    ]);
    const pendente = await approved(c.id, 'Ainda em Revisão', false);

    const p = await preview(w.users.admin, c.id);
    expect(p).toMatchObject({
      status: 'preparacao',
      aprovados: 3,
      prontos: 1,
      ja_publicados: 0,
      a_revisar: 1,
    });
    expect(p.problemas).toEqual([
      { slug: expect.any(String), name: 'Ateliê Escondido', motivo: 'sem_conteudo' },
      { slug: expect.any(String), name: 'Casa Suprimida', motivo: 'suprimido' },
    ]);
    expect(await cityStatus(c.id)).toBe('preparacao');
    expect(await publicIds(c.id)).toEqual([]);

    await expect(open(w.users.admin, c.id, 'curto')).rejects.toThrow('cidade:motivo_obrigatorio');
    const r = await open(w.users.admin, c.id, 'Abertura do piloto autorizada pelo dono.');
    expect(r.status).toBe('publica');
    expect(r.publicados).toBe(1);
    expect(r.recusados.map((x: any) => x.motivo).sort()).toEqual(['sem_conteudo', 'suprimido']);
    expect(await cityStatus(c.id)).toBe('publica');
    expect(await publicIds(c.id)).toEqual([ok]);
    // O que não foi ao ar continua como estava (aprovado aguardando / em revisão).
    const st = await owner(
      `SELECT id, status::text s, approved_at IS NOT NULL AS a FROM mc.businesses WHERE id = ANY($1::uuid[])`,
      [[sup, vazio, pendente]],
    );
    expect(st.every((x) => x.s === 'em_revisao')).toBe(true);
    const hist = await owner(
      `SELECT kind, new_value, reason FROM mc.business_history WHERE business_id = $1`,
      [ok],
    );
    expect(hist).toEqual([
      {
        kind: 'publicacao',
        new_value: { abertura_da_cidade: true },
        reason: 'Abertura do piloto autorizada pelo dono.',
      },
    ]);
    const audit = await owner(
      `SELECT metadata FROM mc.audit_logs WHERE action = 'cidade_aberta' AND object_id = $1`,
      [c.id],
    );
    expect(audit[0]!.metadata).toMatchObject({ de: 'preparacao', publicados: 1, recusados: 2 });

    // Já aberta: não abre de novo.
    await expect(open(w.users.admin, c.id, 'De novo por engano.')).rejects.toThrow(
      'cidade:nao_pode_abrir',
    );
  });

  it('tirar a cidade do ar esconde tudo na hora; reabrir devolve e publica os aprovados no meio tempo', async () => {
    const c = await newCity('volta');
    const a = await approved(c.id, 'Primeira Loja');
    await open(w.users.admin, c.id, 'Abertura para o teste de volta.');
    expect(await publicIds(c.id)).toEqual([a]);

    await expect(suspendCity(c.mod, c.id, 'Moderação tentando.')).rejects.toThrow(
      'cidade:sem_permissao',
    );
    await expect(suspendCity(w.users.admin, c.id, 'curto')).rejects.toThrow(
      'cidade:motivo_obrigatorio',
    );
    await suspendCity(w.users.admin, c.id, 'Problema grave: fora do ar até conferir.');
    expect(await cityStatus(c.id)).toBe('suspensa');
    expect(await publicIds(c.id)).toEqual([]);
    await expect(suspendCity(w.users.admin, c.id, 'Já estava fora do ar.')).rejects.toThrow(
      'cidade:nao_publica',
    );

    const b = await approved(c.id, 'Segunda Loja');
    const r = await open(w.users.admin, c.id, 'Conferido: pode voltar ao ar.');
    expect(r.publicados).toBe(1);
    expect(await publicIds(c.id)).toEqual([a, b].sort());
  });

  it('cidade de teste nunca abre; funções internas sem EXECUTE para PUBLIC e para o runtime', async () => {
    await expect(
      open(w.users.admin, w.cities.test, 'Tentando abrir a cidade de teste.'),
    ).rejects.toThrow('cidade:nao_pode_abrir');
    const grants = await owner(
      `SELECT has_function_privilege('mc_app', 'mc.business_open_problem(uuid)', 'EXECUTE') interna,
              has_function_privilege('mc_app', 'mc.city_open(uuid, text)', 'EXECUTE') abrir`,
    );
    expect(grants[0]).toEqual({ interna: false, abrir: true });
    const publicExec = await owner(
      `SELECT p.proname FROM pg_proc p WHERE p.pronamespace = 'mc'::regnamespace
          AND p.proname IN ('business_open_problem','city_open_preview','city_open','city_suspend')
          AND has_function_privilege('public', p.oid, 'EXECUTE')`,
    );
    expect(publicExec).toEqual([]);
  });

  it('migração 0017 desfaz e refaz sem sobrar objeto', async () => {
    const fresh = await createTestDb({ migrate: false });
    try {
      const { loadMigrations, migrateUp, migrateDown } = await import('../src');
      const all = loadMigrations();
      await migrateUp(fresh.db, all);
      await migrateDown(fresh.db, all, {
        steps: all.length - all.findIndex((m) => m.id === '0017'),
      });
      const left = (
        await fresh.db.query<{ n: string }>(
          `SELECT count(*)::text n FROM pg_proc WHERE pronamespace = 'mc'::regnamespace
              AND proname IN ('business_open_problem','city_open_preview','city_open','city_suspend')`,
        )
      ).rows[0]!.n;
      expect(left).toBe('0');
      await migrateUp(fresh.db, all);
    } finally {
      await fresh.close();
    }
  }, 120_000);
});
