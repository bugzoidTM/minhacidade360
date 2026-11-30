/* eslint-disable @typescript-eslint/no-explicit-any -- respostas JSON de teste sem esquema */
/**
 * "Cadastrar minha empresa" (F1-08a): contrato HTTP — sessão e CSRF, CNPJ com dígito verificador, contatos no formato
 * do editor, URL da empresa, 409 com o endereço do perfil quando ela já está no guia, documentos pela rota da
 * reivindicação e a moderação decidindo na fila de posse. A regra está em packages/db/test/inclusao.test.ts.
 */
import { computeCnpjCheckDigits } from '@mc360/domain';
import { seedAll } from '@mc360/db';
import { createTestDb, type TestDb } from '@mc360/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp, type BuiltApp } from '../src/app';
import { AuthKey } from '../src/auth/keys';
import { Browser, authDeps, signUp } from './helpers';

let t: TestDb;
let app: BuiltApp;
const key = AuthKey.random();
const target = () => app;
const sql = async (q: string, p: unknown[] = []) =>
  (await t.db.query<Record<string, any>>(q, p)).rows;
let n = 0;
const cnpj = () => {
  const base = `ZZINCL${String(++n).padStart(6, '0')}`;
  return `${base}${computeCnpjCheckDigits(base)}`;
};
const PDF = Buffer.from('%PDF-1.4\n% CCMEI de teste\n%%EOF\n');
const body = (extra: Record<string, unknown> = {}) => ({
  cidade: 'cidade-prep-inc',
  nome: 'Doces da Ana',
  cnpj: cnpj(),
  categoria: 'alimentacao',
  endereco: {
    rua: 'Rua das Flores',
    numero: '10',
    bairro: 'Centro',
    cep: '45990-000',
    publico: false,
  },
  contatos: [{ canal: 'whatsapp', valor: '(73) 99999-0000' }],
  descricao: 'Bolos por encomenda.',
  vinculo: 'proprietario',
  mensagem: 'Sou MEI.',
  ...extra,
});

beforeAll(async () => {
  t = await createTestDb();
  await seedAll(t.db, { env: 'test', includeTestCity: true });
  const box = `MULTIPOLYGON(((-40 -17.5, -39 -17.5, -39 -16.5, -40 -16.5, -40 -17.5)))`;
  await sql(
    `INSERT INTO mc.cities (ibge_code, uf, slug, name, boundary, status, is_test)
     VALUES ('8800601', 'XX', 'cidade-prep-inc', 'Cidade Prep Inc', ST_GeomFromText($1, 4326), 'preparacao', false),
            ('8800602', 'XX', 'cidade-aberta-inc', 'Cidade Aberta Inc', ST_GeomFromText($1, 4326), 'publica', false)`,
    [box],
  );
  app = await buildApp({ db: t.db, version: 't', logLevel: 'silent', auth: authDeps(key) });
}, 180_000);
afterAll(async () => {
  await app.close();
  await t.close();
});

describe('GET /v1/empresas/cidades', () => {
  it('lista cidades abertas e em preparação (nunca de teste) e as categorias, sem sessão', async () => {
    const r = await new Browser(target).get('/v1/empresas/cidades');
    expect(r.status).toBe(200);
    const slugs = r.body.cities.map((c: any) => c.slug);
    expect(slugs).toEqual(expect.arrayContaining(['cidade-prep-inc', 'cidade-aberta-inc']));
    expect(r.body.cities.find((c: any) => c.slug === 'cidade-prep-inc').open).toBe(false);
    expect(r.body.cities.every((c: any) => !/teste/i.test(c.slug))).toBe(true);
    expect(r.body.categories.some((c: any) => c.slug === 'alimentacao')).toBe(true);
  });
});

describe('POST /v1/empresas/cadastro', () => {
  it('exige sessão e CSRF', async () => {
    expect((await new Browser(target).post('/v1/empresas/cadastro', body())).status).toBe(401);
    const u = await signUp(target, 'Sem Token');
    u.b.csrf = '';
    expect((await u.b.post('/v1/empresas/cadastro', body())).status).toBe(403);
  });

  it('valida CNPJ (dígito verificador) e contatos antes de ir ao banco', async () => {
    const u = await signUp(target, 'Validação');
    const badCnpj = await u.b.post('/v1/empresas/cadastro', body({ cnpj: '11.111.111/1111-11' }));
    expect(badCnpj.status).toBe(400);
    expect(badCnpj.body.error.code).toBe('inclusao_cnpj_invalido');
    const badContact = await u.b.post(
      '/v1/empresas/cadastro',
      body({ contatos: [{ canal: 'site', valor: 'ftp://exemplo.com' }] }),
    );
    expect(badContact.body.error.code).toBe('inclusao_contato_invalido');
    const empty = await u.b.post(
      '/v1/empresas/cadastro',
      body({ contatos: [], endereco: { rua: 'Rua A', publico: false } }),
    );
    expect(empty.status).toBe(400);
    expect(empty.body.error.code).toBe('inclusao_sem_conteudo');
  });

  it('cria o pedido; documento pela rota da reivindicação; a moderação vê e aprova na fila de posse', async () => {
    const u = await signUp(target, 'Ana Doceira');
    const doc = cnpj();
    // CNPJ formatado com pontuação também vale
    const formatted = `${doc.slice(0, 2)}.${doc.slice(2, 5)}.${doc.slice(5, 8)}/${doc.slice(8, 12)}-${doc.slice(12)}`;
    const r = await u.b.post('/v1/empresas/cadastro', body({ cnpj: formatted }));
    expect(r.status).toBe(201);
    expect(r.body).toEqual({
      claimId: expect.any(String),
      businessSlug: 'doces-da-ana',
      kind: 'inclusao',
    });
    const ev = await u.b.post(`/v1/claims/${r.body.claimId}/evidence`, {
      filename: 'ccmei.pdf',
      contentType: 'application/pdf',
      dataBase64: PDF.toString('base64'),
    });
    expect(ev.status).toBe(201);
    const mine = await u.b.get('/v1/me/claims');
    expect(mine.body.items[0]).toMatchObject({
      kind: 'inclusao',
      business: { slug: 'doces-da-ana', public: false },
    });

    const mod = await signUp(target, 'Moderação Inc');
    await sql(
      `INSERT INTO mc.memberships (user_id, role, city_id)
       SELECT $1, 'moderador', id FROM mc.cities WHERE slug = 'cidade-prep-inc'`,
      [mod.userId],
    );
    const queue = await mod.b.get('/v1/cities/cidade-prep-inc/claims?status=pendente');
    expect(queue.status).toBe(200);
    expect(queue.body.items[0]).toMatchObject({ kind: 'inclusao', evidenceCount: 1 });
    const decided = await mod.b.post(`/v1/claims/${r.body.claimId}/decision`, {
      decision: 'aprovar',
    });
    expect(decided.status).toBe(204);
    const b = await sql(
      `SELECT status::text s, claim_status::text c, approved_at IS NOT NULL a FROM mc.businesses WHERE cnpj = $1`,
      [doc],
    );
    expect(b).toEqual([{ s: 'em_revisao', c: 'verificado', a: true }]);
  });

  it('empresa já no guia: 409 com o endereço do perfil', async () => {
    const doc = cnpj();
    await sql(
      `INSERT INTO mc.businesses (city_id, cnpj, name, slug, status, source)
       SELECT id, $1, 'Loja no Ar Inc', 'loja-no-ar-inc', 'importado', 'sintetico' FROM mc.cities WHERE slug = 'cidade-aberta-inc'`,
      [doc],
    );
    await sql(
      `INSERT INTO mc.business_categories (business_id, city_id, category_id, is_primary)
       SELECT b.id, b.city_id, c.id, true FROM mc.businesses b, mc.categories c WHERE b.slug = 'loja-no-ar-inc' AND c.slug = 'alimentacao'`,
    );
    await sql(`UPDATE mc.businesses SET status = 'em_revisao' WHERE slug = 'loja-no-ar-inc'`);
    await sql(`UPDATE mc.businesses SET status = 'publicado' WHERE slug = 'loja-no-ar-inc'`);
    const u = await signUp(target, 'Dono Já no Ar');
    const r = await u.b.post(
      '/v1/empresas/cadastro',
      body({ cidade: 'cidade-aberta-inc', cnpj: doc }),
    );
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe('inclusao_ja_no_guia');
    expect(r.body.error.businessSlug).toBe('loja-no-ar-inc');
  });
});
