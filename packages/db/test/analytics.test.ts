/* eslint-disable @typescript-eslint/no-explicit-any -- respostas JSON de teste sem esquema */
/**
 * ANALYTICS SEM DADO PESSOAL (migração 0021, F1-07c): só contadores por dia; não conta cidade fechada/de teste, perfil
 * fora do ar, canal que o perfil não publica, equipe nem o responsável pela própria empresa; leitura só pela moderação
 * da cidade; o expurgo de 12 meses alcança as métricas.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runInSession, type SqlExecutor } from '../src';
import { createTestDb, type TestDb } from '../src/testing';
import { buildWorld, type World } from './fixtures';

let t: TestDb;
let w: World;
const owner = async (sql: string, params: unknown[] = []) =>
  (await t.db.query<Record<string, any>>(sql, params)).rows;
const as = <T>(userId: string | null, fn: (tx: SqlExecutor) => Promise<T>) =>
  runInSession(t.db, { userId, mfa: false }, fn, { commit: true });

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
/** Cidade de teste tem status 'teste' e código 99… (regra cities_test_consistency): nunca é pública. */
async function newCity(status: 'publica' | 'preparacao' | 'teste' = 'publica') {
  const isTest = status === 'teste';
  const n = ++seq;
  const slug = `num-${n}`;
  const id = (
    await owner(
      `INSERT INTO mc.cities (ibge_code, uf, slug, name, timezone, boundary, status, is_test)
       VALUES ($1, $2, $3, $4, 'America/Bahia', ST_Multi(ST_SetSRID(ST_GeomFromGeoJSON($5), 4326)), $6::mc.city_status, $7)
       RETURNING id`,
      [
        `${isTest ? '99' : '29'}${String(50000 + n)}`,
        isTest ? 'ZZ' : 'BA',
        slug,
        `Cidade Números ${n}`,
        SQUARE,
        status,
        isTest,
      ],
    )
  )[0]!.id as string;
  const mod = (
    await owner(`INSERT INTO mc.users (email, display_name) VALUES ($1, 'mod') RETURNING id`, [
      `mod-num-${n}@exemplo.test`,
    ])
  )[0]!.id as string;
  await owner(`INSERT INTO mc.memberships (user_id, role, city_id) VALUES ($1, 'moderador', $2)`, [
    mod,
    id,
  ]);
  return { id, slug, mod };
}
async function business(city: string, name: string, publish = true, phone = true) {
  const slug = `num-emp-${++seq}`;
  const id = (
    await owner(
      `INSERT INTO mc.businesses (city_id, name, slug, status, source) VALUES ($1, $2, $3, 'importado', 'sintetico') RETURNING id`,
      [city, name, slug],
    )
  )[0]!.id as string;
  await owner(
    `INSERT INTO mc.business_categories (business_id, city_id, category_id, is_primary)
     SELECT $1, $2, id, true FROM mc.categories WHERE slug = 'alimentacao'`,
    [id, city],
  );
  if (phone)
    await owner(
      `INSERT INTO mc.business_contacts (business_id, city_id, channel, value, visibility, source)
       VALUES ($1, $2, 'telefone', '(73) 3000-0000', 'publica', 'sintetico')`,
      [id, city],
    );
  if (publish) {
    await owner(`UPDATE mc.businesses SET status = 'em_revisao' WHERE id = $1`, [id]);
    await owner(`UPDATE mc.businesses SET status = 'publicado' WHERE id = $1`, [id]);
  }
  return { id, slug };
}
const record = (
  city: string,
  biz: string | null,
  metric: string,
  detail: string | null,
  viewer: string | null = null,
) =>
  as(
    null,
    async (tx) =>
      (
        await tx.query<{ ok: boolean }>('SELECT mc.analytics_record($1, $2, $3, $4, $5) AS ok', [
          city,
          biz,
          metric,
          detail,
          viewer,
        ])
      ).rows[0]!.ok,
  );
const counts = async (cityId: string) =>
  Object.fromEntries(
    (
      await owner(
        `SELECT metric || ':' || detail || ':' || coalesce(business_id::text, '-') AS k, count
           FROM mc.analytics_daily WHERE city_id = $1`,
        [cityId],
      )
    ).map((r) => [r.k, r.count]),
  );

beforeAll(async () => {
  t = await createTestDb();
  w = await buildWorld(t.db);
}, 180_000);
afterAll(async () => t.close());

describe('registrar (0021)', () => {
  it('conta só contadores por dia, cidade, empresa e métrica', async () => {
    const c = await newCity();
    const b = await business(c.id, 'Padaria Números');
    expect(await record(c.slug, null, 'visita', 'cidade')).toBe(true);
    expect(await record(c.slug, null, 'visita', 'cidade')).toBe(true);
    expect(await record(c.slug, b.slug, 'perfil', null)).toBe(true);
    expect(await record(c.slug, b.slug, 'contato', 'telefone')).toBe(true);
    expect(await record(c.slug, null, 'busca', 'sem_resultado')).toBe(true);
    expect(await counts(c.id)).toEqual({
      'visita:cidade:-': 2,
      [`perfil::${b.id}`]: 1,
      [`contato:telefone:${b.id}`]: 1,
      'busca:sem_resultado:-': 1,
    });
    // A tabela não tem coluna de pessoa, IP, navegador nem horário: só o dia.
    const cols = (
      await owner(
        `SELECT column_name FROM information_schema.columns
          WHERE table_schema = 'mc' AND table_name = 'analytics_daily' ORDER BY ordinal_position`,
      )
    ).map((r) => r.column_name);
    expect(cols).toEqual(['day', 'city_id', 'business_id', 'metric', 'detail', 'count']);
  });

  it('não conta cidade fechada ou de teste, perfil fora do ar nem canal que o perfil não publica', async () => {
    const fechada = await newCity('preparacao');
    const teste = await newCity('teste');
    const c = await newCity();
    const fora = await business(c.id, 'Candidato', false);
    const semWhats = await business(c.id, 'Só Telefone');
    expect(await record(fechada.slug, null, 'visita', 'cidade')).toBe(false);
    expect(await record(teste.slug, null, 'visita', 'cidade')).toBe(false);
    expect(await record('nao-existe', null, 'visita', 'cidade')).toBe(false);
    expect(await record(c.slug, fora.slug, 'perfil', null)).toBe(false);
    expect(await record(c.slug, semWhats.slug, 'contato', 'whatsapp')).toBe(false);
    expect(await counts(fechada.id)).toEqual({});
    expect(await counts(teste.id)).toEqual({});
    expect(await counts(c.id)).toEqual({});
  });

  it('equipe e o responsável pela própria empresa não contam; visitante com conta conta', async () => {
    const c = await newCity();
    const b = await business(c.id, 'Loja do Dono');
    const dono = (
      await owner(
        `INSERT INTO mc.users (email, display_name) VALUES ('dono-num@exemplo.test', 'dono') RETURNING id`,
      )
    )[0]!.id as string;
    await owner(
      `INSERT INTO mc.memberships (user_id, role, city_id, business_id) VALUES ($1, 'proprietario', $2, $3)`,
      [dono, c.id, b.id],
    );
    expect(await record(c.slug, b.slug, 'perfil', null, c.mod)).toBe(false);
    expect(await record(c.slug, b.slug, 'perfil', null, w.users.admin)).toBe(false);
    expect(await record(c.slug, b.slug, 'perfil', null, dono)).toBe(false);
    expect(await record(c.slug, b.slug, 'perfil', null, w.users.consumer)).toBe(true);
    // O dono de UMA empresa, olhando OUTRA, é visitante como qualquer um.
    const outra = await business(c.id, 'Loja Vizinha');
    expect(await record(c.slug, outra.slug, 'perfil', null, dono)).toBe(true);
  });

  it('recusa combinação inválida de métrica, detalhe e empresa', async () => {
    const c = await newCity();
    const b = await business(c.id, 'Qualquer');
    for (const [biz, metric, detail] of [
      [null, 'visita', 'perfil'],
      [b.slug, 'visita', 'cidade'],
      [null, 'perfil', null],
      [b.slug, 'contato', 'pombo'],
      [null, 'busca', 'talvez'],
      [null, 'clique', null],
      // Explorer 3D (0025): só os quatro detalhes, e nunca por empresa.
      [null, 'explorer', 'girar'],
      [b.slug, 'explorer', 'voo'],
      [null, 'explorer', null],
    ] as const) {
      await expect(record(c.slug, biz, metric, detail), `${metric}/${detail}`).rejects.toThrow(
        'analytics:evento_invalido',
      );
    }
  });

  it('o runtime não lê nem grava a tabela direto', async () => {
    await expect(as(null, (tx) => tx.query('SELECT * FROM mc.analytics_daily'))).rejects.toThrow(
      /permission denied|permissão negada/,
    );
  });
});

describe('resumo para a moderação', () => {
  it('só a moderação da cidade lê; dia a dia, canais e empresas mais procuradas', async () => {
    const c = await newCity();
    const a = await business(c.id, 'Alfa');
    const b = await business(c.id, 'Beta');
    await record(c.slug, null, 'visita', 'cidade');
    await record(c.slug, null, 'visita', 'mapa');
    for (let i = 0; i < 3; i++) await record(c.slug, a.slug, 'perfil', null);
    await record(c.slug, b.slug, 'perfil', null);
    await record(c.slug, b.slug, 'contato', 'telefone');
    await record(c.slug, null, 'busca', 'com_resultado');
    await record(c.slug, null, 'busca', 'sem_resultado');
    // Explorer 3D (0025)
    for (const acao of ['aberto', 'aberto', 'camada', 'voo', 'perfil'])
      expect(await record(c.slug, null, 'explorer', acao)).toBe(true);

    const summary = (user: string, days = 7) =>
      as(
        user,
        async (tx) =>
          (await tx.query<{ r: any }>('SELECT mc.analytics_summary($1, $2) AS r', [c.id, days]))
            .rows[0]!.r,
      );
    await expect(summary(w.users.consumer)).rejects.toThrow('numeros:sem_permissao');
    await expect(summary(c.mod, 0)).rejects.toThrow('numeros:periodo_invalido');
    const r = await summary(c.mod);
    expect(r.dias).toHaveLength(7);
    expect(r.dias.at(-1)).toMatchObject({
      visitas: 2,
      perfis: 4,
      contatos: 1,
      buscas_com: 1,
      buscas_sem: 1,
      explorer_aberto: 2,
      explorer_camadas: 1,
      explorer_voos: 1,
      explorer_perfis: 1,
    });
    expect(r.dias[0]).toMatchObject({ visitas: 0, perfis: 0, contatos: 0, explorer_aberto: 0 });
    expect(r.canais).toEqual({ telefone: 1 });
    // Contato pesa mais que visita ao perfil (métrica norte).
    expect(r.empresas.map((e: any) => e.nome)).toEqual(['Beta', 'Alfa']);
    expect(r.empresas[1]).toMatchObject({ slug: a.slug, perfis: 3, contatos: 0 });
  });
});

describe('retenção e desfazer', () => {
  it('o expurgo de 12 meses apaga as métricas antigas e mantém as recentes', async () => {
    const c = await newCity();
    await owner(
      `INSERT INTO mc.analytics_daily (day, city_id, metric, detail, count) VALUES
         (current_date - 400, $1, 'visita', 'cidade', 5), (current_date - 30, $1, 'visita', 'cidade', 7)`,
      [c.id],
    );
    const r = (await owner('SELECT mc.records_purge(12) AS r'))[0]!.r;
    expect(r.metricas).toBeGreaterThanOrEqual(1);
    const left = await owner(`SELECT count FROM mc.analytics_daily WHERE city_id = $1`, [c.id]);
    expect(left).toEqual([{ count: 7 }]);
  });

  it('a migração desfaz (o expurgo volta ao da 0018) e refaz', async () => {
    const fresh = await createTestDb({ migrate: false });
    try {
      const { loadMigrations, migrateUp, migrateDown } = await import('../src');
      const all = loadMigrations();
      await migrateUp(fresh.db, all);
      await migrateDown(fresh.db, all, {
        steps: all.length - all.findIndex((m) => m.id === '0021'),
      });
      const q = async (sql: string) => (await fresh.db.query<Record<string, any>>(sql)).rows;
      expect((await q(`SELECT to_regclass('mc.analytics_daily') AS t`))[0]!.t).toBeNull();
      const r = (await q('SELECT mc.records_purge(12) AS r'))[0]!.r;
      expect(r).not.toHaveProperty('metricas');
      await migrateUp(fresh.db, all);
    } finally {
      await fresh.close();
    }
  }, 120_000);
});

describe('rota até a empresa', () => {
  it('"traçar rota" conta como contato só quando o endereço com pin está público', async () => {
    const c = await newCity();
    const b = await business(c.id, 'Loja com Rota', true, false);
    expect(await record(c.slug, b.slug, 'contato', 'rota')).toBe(false); // sem endereço público
    await owner(
      `INSERT INTO mc.business_locations (business_id, city_id, street, geog, precision, source, visibility)
       VALUES ($1, $2, 'Rua da Rota', ST_SetSRID(ST_MakePoint(-39.5, -17), 4326)::geography, 'exata', 'sintetico', 'publica')`,
      [b.id, c.id],
    );
    expect(await record(c.slug, b.slug, 'contato', 'rota')).toBe(true);
    expect(await counts(c.id)).toEqual({ [`contato:rota:${b.id}`]: 1 });
  });
});
