/* eslint-disable @typescript-eslint/no-explicit-any -- respostas JSON de teste sem esquema */
/**
 * Métricas de uso (F1-07c): contrato HTTP do evento anônimo (204 sempre que válido, sem revelar se contou), filtros
 * (robô, outro site, quem pede para não ser acompanhado, repetição do dia), equipe fora da conta e o resumo só para a
 * moderação. As regras de banco estão em packages/db/test/analytics.test.ts.
 */
import { seedAll } from '@mc360/db';
import { createTestDb, type TestDb } from '@mc360/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DailyDedup, countable } from '../src/analytics/filter';
import { buildApp, type BuiltApp } from '../src/app';
import { AuthKey } from '../src/auth/keys';
import { Browser, authDeps, signUp } from './helpers';

let t: TestDb;
let app: BuiltApp;
const key = AuthKey.random();
const target = () => app;
const sql = async (q: string, p: unknown[] = []) =>
  (await t.db.query<Record<string, any>>(q, p)).rows;
let cityId = '';

const CHROME =
  'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36';
const page = (extra: Record<string, string> = {}) => ({
  'user-agent': CHROME,
  'sec-fetch-site': 'same-origin',
  ...extra,
});
const send = (b: Browser, body: unknown, headers = page()) => b.post('/v1/eventos', body, headers);
const total = async (metric: string) =>
  Number(
    (
      await sql(
        `SELECT coalesce(sum(count), 0)::int AS n FROM mc.analytics_daily WHERE city_id = $1 AND metric = $2`,
        [cityId, metric],
      )
    )[0]!.n,
  );

beforeAll(async () => {
  t = await createTestDb();
  await seedAll(t.db, { env: 'test', includeTestCity: true });
  cityId = (
    await sql(
      `INSERT INTO mc.cities (ibge_code, uf, slug, name, boundary, status, is_test)
       VALUES ('8800501', 'XX', 'cidade-num', 'Cidade Num', ST_GeomFromText('MULTIPOLYGON(((-39.6 -17.1, -39.4 -17.1, -39.4 -16.9, -39.6 -16.9, -39.6 -17.1)))', 4326), 'publica', false)
       RETURNING id`,
    )
  )[0]!.id;
  const biz = (
    await sql(
      `INSERT INTO mc.businesses (city_id, name, slug, status, source) VALUES ($1, 'Padaria Num', 'padaria-num', 'importado', 'sintetico') RETURNING id`,
      [cityId],
    )
  )[0]!.id;
  await sql(
    `INSERT INTO mc.business_categories (business_id, city_id, category_id, is_primary) SELECT $1, $2, id, true FROM mc.categories WHERE slug = 'alimentacao'`,
    [biz, cityId],
  );
  await sql(
    `INSERT INTO mc.business_contacts (business_id, city_id, channel, value, visibility, source) VALUES ($1, $2, 'whatsapp', '73 99999-0000', 'publica', 'sintetico')`,
    [biz, cityId],
  );
  await sql(`UPDATE mc.businesses SET status = 'em_revisao' WHERE id = $1`, [biz]);
  await sql(`UPDATE mc.businesses SET status = 'publicado' WHERE id = $1`, [biz]);
  app = await buildApp({ db: t.db, version: 't', logLevel: 'silent', auth: authDeps(key) });
}, 180_000);
afterAll(async () => {
  await app.close();
  await t.close();
});

describe('filtro e deduplicação (memória)', () => {
  it('só conta quem parece pessoa, vindo da própria página, sem pedir para não ser acompanhado', () => {
    const ok = { userAgent: CHROME, secFetchSite: 'same-origin', gpc: undefined, dnt: undefined };
    expect(countable(ok)).toBe(true);
    expect(countable({ ...ok, secFetchSite: 'cross-site' })).toBe(false);
    expect(countable({ ...ok, secFetchSite: undefined })).toBe(false);
    expect(countable({ ...ok, gpc: '1' })).toBe(false);
    expect(countable({ ...ok, dnt: '1' })).toBe(false);
    for (const ua of [
      'Googlebot/2.1 (+http://www.google.com/bot.html)',
      'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 HeadlessChrome/131.0 Safari/537.36',
      'curl/8.5.0',
      'WhatsApp/2.23.20.0',
      'python-requests/2.31',
      'x',
    ])
      expect(countable({ ...ok, userAgent: ua }), ua).toBe(false);
  });

  it('uma vez por dia por pessoa; no dia seguinte o sal muda e tudo recomeça; teto não infla a conta', () => {
    let now = new Date('2026-11-29T12:00:00-03:00');
    const d = new DailyDedup(3, () => now);
    expect(d.first(['ip', 'ua', 'perfil', 'x'])).toBe(true);
    expect(d.first(['ip', 'ua', 'perfil', 'x'])).toBe(false);
    expect(d.first(['ip', 'ua', 'perfil', 'y'])).toBe(true);
    now = new Date('2026-11-30T00:30:00-03:00'); // outro dia no fuso da Bahia
    expect(d.first(['ip', 'ua', 'perfil', 'x'])).toBe(true);
    expect(d.first(['a'])).toBe(true);
    expect(d.first(['b'])).toBe(true);
    expect(d.first(['c'])).toBe(false); // teto de 3 no dia: o excesso não conta
  });
});

describe('POST /v1/eventos', () => {
  it('conta visita, perfil (uma vez), contato e busca; responde 204 sem corpo', async () => {
    const b = new Browser(target);
    const r = await send(b, { tipo: 'visita', cidade: 'cidade-num', pagina: 'cidade' });
    expect(r.status).toBe(204);
    expect(r.text).toBe('');
    await send(b, { tipo: 'perfil', cidade: 'cidade-num', empresa: 'padaria-num' });
    await send(b, { tipo: 'perfil', cidade: 'cidade-num', empresa: 'padaria-num' }); // repetição do dia
    await send(b, {
      tipo: 'contato',
      cidade: 'cidade-num',
      empresa: 'padaria-num',
      canal: 'whatsapp',
    });
    await send(b, { tipo: 'busca', cidade: 'cidade-num', resultado: 'sem' });
    await send(b, { tipo: 'busca', cidade: 'cidade-num', resultado: 'sem' }); // busca conta toda vez
    expect(await total('visita')).toBe(1);
    expect(await total('perfil')).toBe(1);
    expect(await total('contato')).toBe(1);
    expect(await total('busca')).toBe(2);
    // Explorer 3D (0025): uma vez por pessoa por dia, como visita e perfil.
    await send(b, { tipo: 'explorer', cidade: 'cidade-num', acao: 'aberto' });
    await send(b, { tipo: 'explorer', cidade: 'cidade-num', acao: 'aberto' });
    await send(b, { tipo: 'explorer', cidade: 'cidade-num', acao: 'voo' });
    expect(await total('explorer')).toBe(2);
  });

  it('robô, outro site e quem pede para não ser acompanhado recebem 204 e não contam', async () => {
    const b = new Browser(target);
    const before = await total('visita');
    const ev = { tipo: 'visita', cidade: 'cidade-num', pagina: 'mapa' };
    expect((await send(b, ev, page({ 'user-agent': 'Googlebot/2.1' }))).status).toBe(204);
    expect((await send(b, ev, page({ 'sec-fetch-site': 'cross-site' }))).status).toBe(204);
    expect((await send(b, ev, page({ 'sec-gpc': '1' }))).status).toBe(204);
    expect(await total('visita')).toBe(before);
  });

  it('equipe não conta (sessão de moderação)', async () => {
    const mod = await signUp(target, 'Moderadora Num');
    await sql(`INSERT INTO mc.memberships (user_id, role, city_id) VALUES ($1, 'moderador', $2)`, [
      mod.userId,
      cityId,
    ]);
    const before = await total('visita');
    expect(
      (
        await send(
          mod.b,
          { tipo: 'visita', cidade: 'cidade-num', pagina: 'mapa' },
          page({ 'user-agent': `${CHROME} equipe` }),
        )
      ).status,
    ).toBe(204);
    expect(await total('visita')).toBe(before);
  });

  it('corpo inválido é 400 (tipo, cidade ou canal fora do contrato)', async () => {
    const b = new Browser(target);
    for (const body of [
      {},
      { tipo: 'clique', cidade: 'cidade-num' },
      { tipo: 'visita', cidade: 'Cidade Num', pagina: 'cidade' },
      { tipo: 'contato', cidade: 'cidade-num', empresa: 'padaria-num', canal: 'pombo' },
      { tipo: 'explorer', cidade: 'cidade-num', acao: 'girar' },
    ])
      expect((await send(b, body)).status, JSON.stringify(body)).toBe(400);
  });
});

describe('GET /v1/cities/:city/numeros', () => {
  it('só a moderação da cidade lê o resumo; o período é validado', async () => {
    const anon = new Browser(target);
    expect((await anon.get('/v1/cities/cidade-num/numeros')).status).toBe(401);
    const consumer = await signUp(target, 'Visitante Num');
    expect((await consumer.b.get('/v1/cities/cidade-num/numeros')).status).toBe(404);

    const mod = await signUp(target, 'Moderador Números');
    await sql(`INSERT INTO mc.memberships (user_id, role, city_id) VALUES ($1, 'moderador', $2)`, [
      mod.userId,
      cityId,
    ]);
    expect((await mod.b.get('/v1/cities/cidade-num/numeros?dias=0')).status).toBe(400);
    const r = await mod.b.get('/v1/cities/cidade-num/numeros?dias=7');
    expect(r.status).toBe(200);
    expect(r.headers['cache-control']).toBe('no-store');
    expect(r.body.days).toHaveLength(7);
    expect(r.body.days.at(-1)).toMatchObject({
      visits: 1,
      profiles: 1,
      contacts: 1,
      explorerOpens: 1,
      explorerFlights: 1,
      explorerLayers: 0,
    });
    expect(r.body.contactsByChannel).toEqual({ whatsapp: 1 });
    expect(r.body.businesses).toEqual([
      { slug: 'padaria-num', name: 'Padaria Num', profiles: 1, contacts: 1 },
    ]);
  });
});
