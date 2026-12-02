/* eslint-disable @typescript-eslint/no-explicit-any -- respostas JSON de teste sem esquema */
/**
 * Rotas da F1-06c: fila de candidatos, duplicidades, dados cadastrais pela moderação e redirecionamento público.
 * A regra é do banco (review.test.ts no pacote db); aqui se prova o contrato HTTP: sessão, CSRF, validação, 404 para
 * quem não modera, tradução dos erros e o que cada resposta expõe.
 */
import { seedAll } from '@mc360/db';
import { createTestDb, type TestDb } from '@mc360/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp, type BuiltApp } from '../src/app';
import { AuthKey } from '../src/auth/keys';
import { Browser, authDeps, enrollMfa, signUp } from './helpers';

let t: TestDb;
let app: BuiltApp;
let openCity: string;
let prepCity: string;
const key = AuthKey.random();
const target = () => app;

const sql = async (q: string, p: unknown[] = []) =>
  (await t.db.query<Record<string, any>>(q, p)).rows;

let seq = 0;
async function candidate(
  city: string,
  name: string,
  o: { street?: string; cep?: string; number?: string; phone?: string; publish?: boolean } = {},
): Promise<{ id: string; slug: string }> {
  const slug = `rev-${++seq}`;
  const id = (
    await sql(
      `INSERT INTO mc.businesses (city_id, name, slug, status, source, import_flags) VALUES ($1, $2, $3, 'importado', 'sintetico', '{sem_cep}') RETURNING id`,
      [city, name, slug],
    )
  )[0]!.id as string;
  await sql(
    `INSERT INTO mc.business_categories (business_id, city_id, category_id, is_primary) SELECT $1, $2, id, true FROM mc.categories WHERE slug = 'alimentacao'`,
    [id, city],
  );
  if (o.street)
    await sql(
      `INSERT INTO mc.business_locations (business_id, city_id, street, number, postal_code, precision, source, visibility)
       VALUES ($1, $2, $3, $4, $5, 'desconhecida', 'sintetico', 'privada')`,
      [id, city, o.street, o.number ?? null, o.cep ?? null],
    );
  if (o.phone)
    await sql(
      `INSERT INTO mc.business_contacts (business_id, city_id, channel, value, visibility, source) VALUES ($1, $2, 'telefone', $3, 'publica', 'sintetico')`,
      [id, city, o.phone],
    );
  if (o.publish) {
    await sql(`UPDATE mc.businesses SET status = 'em_revisao' WHERE id = $1`, [id]);
    await sql(`UPDATE mc.businesses SET status = 'publicado' WHERE id = $1`, [id]);
  }
  return { id, slug };
}
async function moderator(city: string, label = 'Moderadora Revisão') {
  const u = await signUp(target, label);
  await sql(`INSERT INTO mc.memberships (user_id, role, city_id) VALUES ($1, 'moderador', $2)`, [
    u.userId,
    city,
  ]);
  return u;
}
const anon = async () => new Browser(target);

beforeAll(async () => {
  t = await createTestDb();
  await seedAll(t.db, { env: 'test', includeTestCity: true });
  // Quadrado em território brasileiro (a coordenada passa pela faixa do Brasil e pelo limite do município).
  const box = (h: number) =>
    `MULTIPOLYGON(((${-39.5 - h} ${-17 - h}, ${-39.5 + h} ${-17 - h}, ${-39.5 + h} ${-17 + h}, ${-39.5 - h} ${-17 + h}, ${-39.5 - h} ${-17 - h})))`;
  openCity = (
    await sql(
      `INSERT INTO mc.cities (ibge_code, uf, slug, name, boundary, status, is_test) VALUES ('8800401', 'XX', 'cidade-rev', 'Cidade Rev', ST_GeomFromText($1, 4326), 'publica', false) RETURNING id`,
      [box(0.5)],
    )
  )[0]!.id;
  prepCity = (
    await sql(
      `INSERT INTO mc.cities (ibge_code, uf, slug, name, boundary, status, is_test) VALUES ('8800402', 'XX', 'cidade-prep', 'Cidade Preparo', ST_GeomFromText($1, 4326), 'preparacao', false) RETURNING id`,
      [box(0.5)],
    )
  )[0]!.id;
  app = await buildApp({ db: t.db, version: 't', logLevel: 'silent', auth: authDeps(key) });
}, 180_000);
afterAll(async () => {
  await app.close();
  await t.close();
});

describe('fila de candidatos', () => {
  it('exige sessão; quem não modera a cidade recebe 404 (sem revelar se ela existe)', async () => {
    expect((await (await anon()).get('/v1/cities/cidade-rev/candidates')).status).toBe(401);
    const stranger = await signUp(target, 'Pessoa Qualquer');
    expect((await stranger.b.get('/v1/cities/cidade-rev/candidates')).status).toBe(404);
    expect((await stranger.b.get('/v1/cities/cidade-prep/moderation/overview')).status).toBe(404);
    const foreign = await moderator(prepCity, 'Moderadora de Fora');
    expect((await foreign.b.get('/v1/cities/cidade-rev/candidates')).status).toBe(404);
  });

  it('a moderação da cidade EM PREPARAÇÃO vê a fila e os contadores; aprovar não publica', async () => {
    const mod = await moderator(prepCity);
    const c = await candidate(prepCity, 'Padaria Preparada', { street: 'Rua P', number: '1' });
    const overview = await mod.b.get('/v1/cities/cidade-prep/moderation/overview');
    expect(overview.status).toBe(200);
    expect(overview.headers['cache-control']).toBe('no-store');
    expect(overview.body).toMatchObject({
      city: {
        slug: 'cidade-prep',
        name: 'Cidade Preparo',
        uf: 'XX',
        status: 'preparacao',
        public: false,
      },
      counts: { toReview: 1, approved: 0, published: 0, duplicates: 0 },
    });
    expect(overview.body.categories).toContainEqual({
      slug: 'alimentacao',
      name: expect.any(String),
    });
    const list = await mod.b.get('/v1/cities/cidade-prep/candidates');
    expect(list.status).toBe(200);
    expect(list.body.items).toHaveLength(1);
    expect(list.body.items[0]).toMatchObject({
      slug: c.slug,
      name: 'Padaria Preparada',
      status: 'importado',
      flags: ['sem_cep'],
      category: { slug: 'alimentacao' },
      address: { street: 'Rua P', number: '1', visibility: 'privada' },
      hasPin: false,
      publicContacts: 0,
      openDuplicates: 0,
      suppressed: false,
    });
    const url = `/v1/cities/cidade-prep/businesses/${c.slug}/review`;
    // CSRF obrigatório.
    expect(
      (
        await mod.b.post(
          url,
          { decision: 'aprovar', publishAddress: true },
          { 'x-csrf-token': 'x' },
        )
      ).status,
    ).toBe(403);
    const ok = await mod.b.post(url, { decision: 'aprovar', publishAddress: true });
    expect(ok.status).toBe(200);
    expect(ok.body).toEqual({ status: 'em_revisao' });
    const again = await mod.b.post(url, { decision: 'aprovar', publishAddress: true });
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('revisao_ja_aprovado');
    const approved = await mod.b.get('/v1/cities/cidade-prep/candidates?filter=aprovados');
    expect(approved.body.items.map((i: any) => i.slug)).toEqual([c.slug]);
    expect(approved.body.items[0].approvedAt).toEqual(expect.any(String));
  });

  it('cidade aberta: aprovar publica; erros de regra viram mensagem para a pessoa', async () => {
    const mod = await moderator(openCity);
    const c = await candidate(openCity, 'Mercado Aberto', { street: 'Rua A', number: '2' });
    const empty = await candidate(openCity, 'Sem Conteúdo');
    const url = (s: string) => `/v1/cities/cidade-rev/businesses/${s}/review`;
    const none = await mod.b.post(url(empty.slug), { decision: 'aprovar', publishAddress: false });
    expect(none.status).toBe(409);
    expect(none.body.error.code).toBe('revisao_sem_conteudo');
    expect(none.body.error.message).toMatch(/contato público/);
    expect((await mod.b.post(url(c.slug), { decision: 'aprovar' })).body.error.code).toBe(
      'revisao_endereco_indefinido',
    );
    expect((await mod.b.post(url(c.slug), { decision: 'publicar' })).status).toBe(400);
    const ok = await mod.b.post(url(c.slug), { decision: 'aprovar', publishAddress: true });
    expect(ok.body).toEqual({ status: 'publicado' });
    const profile = await (await anon()).get(`/v1/cities/cidade-rev/businesses/${c.slug}`);
    expect(profile.status).toBe(200);
    expect(profile.body.address).toMatchObject({ street: 'Rua A', number: '2' });
    // Já publicado: não é mais candidato.
    expect(
      (await mod.b.post(url(c.slug), { decision: 'arquivar', reason: 'Fechou há muito tempo.' }))
        .body.error.code,
    ).toBe('revisao_nao_candidato');
    // 0020: nome de empresa falida ou em liquidação não vai ao ar; arquivar continua possível.
    const falida = await candidate(openCity, 'Eletro Exemplo S.A. - Falido', { street: 'Rua B' });
    const refused = await mod.b.post(url(falida.slug), {
      decision: 'aprovar',
      publishAddress: true,
    });
    expect(refused.status).toBe(409);
    expect(refused.body.error.code).toBe('revisao_nome_indica_encerramento');
    expect(refused.body.error.message).toMatch(/falida ou em liquidação/);
    expect(
      (
        await mod.b.post(url(falida.slug), {
          decision: 'arquivar',
          reason: 'Massa falida: não funciona mais.',
        })
      ).body,
    ).toEqual({ status: 'arquivado' });
  });

  it('suprimir exige motivo e o código; o perfil sai da fila', async () => {
    const mod = await moderator(openCity, 'Moderadora Supressão');
    const c = await candidate(openCity, 'Casa Residencial', { street: 'Rua R' });
    const url = `/v1/cities/cidade-rev/businesses/${c.slug}/review`;
    expect((await mod.b.post(url, { decision: 'suprimir', reason: 'curto' })).body.error.code).toBe(
      'revisao_motivo_obrigatorio',
    );
    expect(
      (await mod.b.post(url, { decision: 'suprimir', reason: 'É uma residência.' })).body.error
        .code,
    ).toBe('revisao_supressao_invalida');
    const ok = await mod.b.post(url, {
      decision: 'suprimir',
      reason: 'É uma residência.',
      suppression: 'residencial',
    });
    expect(ok.body).toEqual({ status: 'arquivado' });
    const list = await mod.b.get('/v1/cities/cidade-rev/candidates?q=residencial');
    expect(list.body.items).toEqual([]);
  });

  it('pagina por cursor; cursor adulterado é recusado', async () => {
    const mod = await moderator(openCity, 'Moderadora Página');
    for (let i = 0; i < 3; i++)
      await candidate(openCity, `Página Cursor ${i}`, { street: 'Rua C' });
    const first = await mod.b.get('/v1/cities/cidade-rev/candidates?q=cursor&limit=2');
    expect(first.body.items).toHaveLength(2);
    expect(first.body.nextCursor).toEqual(expect.any(String));
    const second = await mod.b.get(
      `/v1/cities/cidade-rev/candidates?q=cursor&limit=2&cursor=${first.body.nextCursor}`,
    );
    expect(second.body.items).toHaveLength(1);
    expect(second.body.nextCursor).toBeNull();
    expect((await mod.b.get('/v1/cities/cidade-rev/candidates?cursor=bGl4bw')).status).toBe(400);
  });
});

describe('fila priorizada e sugestões do enriquecimento (0023, Etapa 2)', () => {
  async function sugestao(
    businessId: string,
    city: string,
    o: { rank: number | null; priority: number; service?: string; geo?: boolean; cnes?: string },
  ) {
    await sql(
      `INSERT INTO mc.business_enrichment (business_id, city_id, source_version, cnae, public_service,
         public_service_reason, priority, priority_reasons, signals, shortlist_rank, name_suggestion,
         geo, geo_level, geo_confidence, geo_radius_m, geo_method, geo_source, official_source, official_ref)
       VALUES ($1, $2, '2026-11', '4781400', $3, 'cnae_47', $4, '{atendimento:loja+40}', '{filial}', $5,
               'Nome Com Acentuação',
               CASE WHEN $6 THEN ST_SetSRID(ST_MakePoint(-39.5, -17.0), 4326)::geography END,
               CASE WHEN $6 THEN 'rua_bairro' END, CASE WHEN $6 THEN 'media' END, CASE WHEN $6 THEN 300 END,
               CASE WHEN $6 THEN 'rua+bairro' END, CASE WHEN $6 THEN 'osm-recorte' END, $7,
               CASE WHEN $7::text IS NULL THEN NULL ELSE '123' END)`,
      [businessId, city, o.service ?? 'loja', o.priority, o.rank, o.geo ?? false, o.cnes ?? null],
    );
  }

  it('lista curta primeiro, depois a nota; filtros, cursor e sigilo para quem não modera', async () => {
    const mod = await moderator(prepCity, 'Moderadora Fila');
    const a = await candidate(prepCity, 'Fila Prioridade Alta', { street: 'Rua A' });
    const b = await candidate(prepCity, 'Fila Prioridade Primeira', { street: 'Rua B' });
    const c = await candidate(prepCity, 'Fila Prioridade Fora', { street: 'Rua C' });
    await sugestao(a.id, prepCity, { rank: 2, priority: 90, geo: true, cnes: 'cnes' });
    await sugestao(b.id, prepCity, { rank: 1, priority: 60 });
    await sugestao(c.id, prepCity, { rank: null, priority: 95, service: 'no_cliente' });
    const url = '/v1/cities/cidade-prep/candidates/queue?q=fila%20prioridade';
    const r = await mod.b.get(url);
    expect(r.status).toBe(200);
    expect(r.body.items.map((i: any) => i.slug)).toEqual([b.slug, a.slug, c.slug]);
    expect(r.body.items[1]).toMatchObject({
      slug: a.slug,
      status: 'importado',
      address: { street: 'Rua A', visibility: 'privada' },
      publicContacts: 0,
      enrichment: {
        priority: 90,
        shortlistRank: 2,
        publicService: 'loja',
        verifiedBy: 'cnes',
        signals: ['filial'],
        suggests: {
          name: true,
          category: false,
          location: { level: 'rua_bairro', confidence: 'media' },
        },
      },
    });
    const semSugestao = await candidate(prepCity, 'Fila Prioridade Nova', { street: 'Rua D' });
    const fim = await mod.b.get(url);
    expect(fim.body.items.at(-1)).toMatchObject({ slug: semSugestao.slug, enrichment: null });
    const lista = await mod.b.get(`${url}&shortlist=1`);
    expect(lista.body.items.map((i: any) => i.slug)).toEqual([b.slug, a.slug]);
    const servico = await mod.b.get(`${url}&service=no_cliente`);
    expect(servico.body.items.map((i: any) => i.slug)).toEqual([c.slug]);
    const p1 = await mod.b.get(`${url}&limit=2`);
    expect(p1.body.nextCursor).toEqual(expect.any(String));
    const p2 = await mod.b.get(`${url}&limit=2&cursor=${p1.body.nextCursor}`);
    expect(p2.body.items.map((i: any) => i.slug)).toEqual([c.slug, semSugestao.slug]);
    expect((await mod.b.get(`${url}&service=qualquer`)).status).toBe(400);
    expect((await mod.b.get(`${url}&cursor=bGl4bw`)).status).toBe(400);
    expect((await (await anon()).get(url)).status).toBe(401);
    const stranger = await signUp(target, 'Estranha Fila');
    expect((await stranger.b.get(url)).status).toBe(404);
  });

  it('os dados cadastrais da moderação trazem as sugestões, sem aplicar nada', async () => {
    const mod = await moderator(prepCity, 'Moderadora Sugestão');
    const x = await candidate(prepCity, 'Nome Com Acentuacao', { street: 'Rua S' });
    await sugestao(x.id, prepCity, { rank: 7, priority: 77, geo: true, cnes: 'cnes' });
    const r = await mod.b.get(`/v1/cities/cidade-prep/businesses/${x.slug}/manage`);
    expect(r.status).toBe(200);
    expect(r.body.core.name).toBe('Nome Com Acentuacao');
    expect(r.body.core.location).toBeNull();
    expect(r.body.core.suggestions).toMatchObject({
      name: 'Nome Com Acentuação',
      publicService: 'loja',
      priority: 77,
      shortlistRank: 7,
      verification: { source: 'cnes', ref: '123' },
      location: { lat: -17, lng: -39.5, level: 'rua_bairro', confidence: 'media', radiusM: 300 },
    });
    const sem = await candidate(prepCity, 'Sem Sugestao', { street: 'Rua T' });
    const r2 = await mod.b.get(`/v1/cities/cidade-prep/businesses/${sem.slug}/manage`);
    expect(r2.body.core.suggestions).toBeNull();
  });

  it('aprovação com sugestões: aplica só o que foi marcado, com o valor do banco, pin sempre aproximado e histórico por campo', async () => {
    const mod = await moderator(prepCity, 'Moderadora Rápida');
    const x = await candidate(prepCity, 'NOME COM ACENTUACAO', { street: 'Rua Sao Joao' });
    await sugestao(x.id, prepCity, { rank: null, priority: 80, geo: true });
    await sql(
      `UPDATE mc.business_enrichment SET street_suggestion = 'Rua São João', category_suggestion = 'saude'
        WHERE business_id = $1`,
      [x.id],
    );
    const url = `/v1/cities/cidade-prep/businesses/${x.slug}/review`;
    // Só com "aprovar"; campo fora da lista é recusado pela validação.
    expect(
      (
        await mod.b.post(url, {
          decision: 'arquivar',
          reason: 'motivo qualquer aqui',
          apply: ['name'],
        })
      ).status,
    ).toBe(400);
    expect((await mod.b.post(url, { decision: 'aprovar', apply: ['cnpj'] })).status).toBe(400);

    const ok = await mod.b.post(url, {
      decision: 'aprovar',
      publishAddress: true,
      apply: ['name', 'street', 'location'], // a categoria sugerida NÃO foi marcada
      reason: 'Conferi a fachada pela foto da rua.',
    });
    expect(ok.status).toBe(200);
    expect(ok.body).toEqual({
      status: 'em_revisao',
      applied: ['nome', 'endereco', 'localizacao'],
    });
    const core = (await mod.b.get(`/v1/cities/cidade-prep/businesses/${x.slug}/manage`)).body.core;
    expect(core).toMatchObject({
      name: 'Nome Com Acentuação',
      category: 'alimentacao',
      address: { street: 'Rua São João', visibility: 'publica' },
      location: { lat: -17, lng: -39.5, precision: 'aproximada' },
    });
    expect(core.approvedAt).toEqual(expect.any(String));
    // Um registro por campo, todos com o mesmo motivo (que diz de onde veio), mais a decisão.
    const hist = await sql(
      `SELECT field, reason FROM mc.business_history WHERE business_id = $1 AND kind = 'edicao' ORDER BY field`,
      [x.id],
    );
    expect(hist.map((h) => h.field)).toEqual(['endereco', 'localizacao', 'nome']);
    for (const h of hist)
      expect(h.reason).toBe(
        'Aprovação com sugestões do enriquecimento (2026-11): nome com acentos, rua com acentos, pin aproximado. Conferi a fachada pela foto da rua.',
      );
    const audit = await sql(
      `SELECT action FROM mc.audit_logs WHERE object_id = $1 ORDER BY action`,
      [x.id],
    );
    expect(audit.map((a) => a.action)).toEqual(
      expect.arrayContaining(['cadastro_editado', 'candidato_aprovado']),
    );
  });

  it('conferência oficial (0026): aprovar o conferido no CNES grava o fato e o perfil público mostra a fonte; sem CNES, nada', async () => {
    const mod = await moderator(openCity, 'Moderadora CNES');
    const cnes = await candidate(openCity, 'Farmácia Conferida', { street: 'Rua C' });
    const comum = await candidate(openCity, 'Farmácia Comum', { street: 'Rua D' });
    await sugestao(cnes.id, openCity, { rank: null, priority: 90, cnes: 'cnes' });
    await sugestao(comum.id, openCity, { rank: null, priority: 90 });
    const url = (s: string) => `/v1/cities/cidade-rev/businesses/${s}/review`;
    // Antes de aprovar, a sugestão não vale nada fora da moderação.
    expect(
      (await sql('SELECT official_source FROM mc.businesses WHERE id = $1', [cnes.id]))[0]!
        .official_source,
    ).toBeNull();
    for (const x of [cnes, comum])
      expect(
        (await mod.b.post(url(x.slug), { decision: 'aprovar', publishAddress: true })).body,
      ).toEqual({ status: 'publicado' });
    const pub = await anon();
    const a = (await pub.get(`/v1/cities/cidade-rev/businesses/${cnes.slug}`)).body;
    expect(a.officialCheck).toEqual({ source: 'cnes', checkedAt: expect.any(String) });
    expect(a.claim).toBe('nao_reivindicado'); // status distinto de "verificado" (dono)
    expect(
      (await pub.get(`/v1/cities/cidade-rev/businesses/${comum.slug}`)).body.officialCheck,
    ).toBeNull();
    const audit = await sql(
      `SELECT metadata FROM mc.audit_logs WHERE object_id = $1 AND action = 'conferencia_oficial'`,
      [cnes.id],
    );
    expect(audit).toHaveLength(1);
    expect(audit[0]!.metadata).toMatchObject({ fonte: 'cnes', referencia: '123' });
    expect(
      await sql(
        `SELECT 1 FROM mc.audit_logs WHERE object_id = $1 AND action = 'conferencia_oficial'`,
        [comum.id],
      ),
    ).toHaveLength(0);
  });

  it('aprovação com sugestões: sugestão velha ou pin já existente são recusados, e nada muda', async () => {
    const mod = await moderator(prepCity, 'Moderadora Velha');
    const x = await candidate(prepCity, 'Nome Com Acentuacao', { street: 'Rua V' });
    await sugestao(x.id, prepCity, { rank: null, priority: 70, geo: true });
    const url = `/v1/cities/cidade-prep/businesses/${x.slug}/review`;
    // Alguém renomeou depois do enriquecimento: a sugestão de nome não vale mais.
    await mod.b.post(`/v1/cities/cidade-prep/businesses/${x.slug}/core`, {
      name: 'Outro Nome Qualquer',
      reason: 'O dono informou o nome fantasia.',
    });
    const velha = await mod.b.post(url, {
      decision: 'aprovar',
      publishAddress: true,
      apply: ['name'],
    });
    expect(velha.status).toBe(409);
    expect(velha.body.error.code).toBe('revisao_sugestao_desatualizada');
    // Com pin marcado à mão, o pin sugerido não o substitui.
    await mod.b.post(`/v1/cities/cidade-prep/businesses/${x.slug}/core`, {
      location: { mode: 'ponto', lat: -17.01, lng: -39.51, precision: 'exata' },
      reason: 'Marquei a porta no mapa.',
    });
    const pin = await mod.b.post(url, {
      decision: 'aprovar',
      publishAddress: true,
      apply: ['location'],
    });
    expect(pin.status).toBe(409);
    const core = (await mod.b.get(`/v1/cities/cidade-prep/businesses/${x.slug}/manage`)).body.core;
    expect(core.approvedAt).toBeNull(); // a transação inteira voltou: nem aprovou
    expect(core.location).toMatchObject({ precision: 'exata', lat: -17.01 });
    // Sem sugestões gravadas: recusa explicando.
    const sem = await candidate(prepCity, 'Sem Sugestao Rapida', { street: 'Rua W' });
    const r = await mod.b.post(`/v1/cities/cidade-prep/businesses/${sem.slug}/review`, {
      decision: 'aprovar',
      publishAddress: true,
      apply: ['name'],
    });
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe('revisao_sem_sugestoes');
  });
});

describe('duplicidades', () => {
  it('procura, lista os dois lados e decide; "mesma empresa" redireciona o endereço antigo', async () => {
    const mod = await moderator(openCity, 'Moderadora Duplicidade');
    const keep = await candidate(openCity, 'Açaí do Porto', {
      phone: '(73) 99111-0001',
      publish: true,
    });
    const drop = await candidate(openCity, 'Acai do Porto Ltda', { phone: '73 99111-0001' });
    expect((await (await anon()).post('/v1/cities/cidade-rev/duplicates/scan')).status).toBe(401);
    const scan = await mod.b.post('/v1/cities/cidade-rev/duplicates/scan');
    expect(scan.status).toBe(200);
    expect(scan.body.found).toBeGreaterThanOrEqual(1);
    const list = await mod.b.get('/v1/cities/cidade-rev/duplicates');
    const item = list.body.items.find(
      (i: any) => [i.a.id, i.b.id].sort().join() === [keep.id, drop.id].sort().join(),
    );
    expect(item).toMatchObject({ status: 'aberta', reasons: ['mesmo_telefone', 'nome_parecido'] });
    expect(item.score).toBeGreaterThan(0.5);
    expect(Object.keys(item.a).sort()).toEqual(
      [
        'address',
        'category',
        'claim',
        'cnpj',
        'createdAt',
        'hasPin',
        'id',
        'name',
        'phones',
        'responsible',
        'slug',
        'source',
        'status',
      ].sort(),
    );

    const url = `/v1/duplicates/${item.id}/decision`;
    expect(
      (await mod.b.post(url, { decision: 'mesma_empresa', keep: keep.id })).body.error.code,
    ).toBe('duplicidade_motivo_obrigatorio');
    expect((await mod.b.post(url, { decision: 'juntar' })).status).toBe(400);
    expect(
      (await mod.b.post('/v1/duplicates/nao-e-uuid/decision', { decision: 'distintas' })).status,
    ).toBe(404);
    const ok = await mod.b.post(url, {
      decision: 'mesma_empresa',
      keep: keep.id,
      reason: 'Mesmo telefone e mesma fachada.',
    });
    expect(ok.status).toBe(204);
    expect(
      (await mod.b.get('/v1/cities/cidade-rev/duplicates?status=mesma_empresa')).body.items[0],
    ).toMatchObject({
      status: 'mesma_empresa',
      keptId: keep.id,
      decisionReason: 'Mesmo telefone e mesma fachada.',
    });

    const visitor = await anon();
    expect((await visitor.get(`/v1/cities/cidade-rev/businesses/${drop.slug}`)).status).toBe(404);
    const redirect = await visitor.get(`/v1/cities/cidade-rev/redirects/${drop.slug}`);
    expect(redirect.status).toBe(200);
    expect(redirect.body).toEqual({ slug: keep.slug });
    expect((await visitor.get(`/v1/cities/cidade-rev/redirects/${keep.slug}`)).status).toBe(404);
    expect((await visitor.get('/v1/cities/cidade-rev/redirects/Nao_Slug')).status).toBe(404);
  });

  it('cursor de pontuação adulterado é recusado; quem não modera não lista', async () => {
    const mod = await moderator(openCity, 'Moderadora Cursor Dup');
    const bad = Buffer.from(JSON.stringify([2, 'x'])).toString('base64url');
    expect((await mod.b.get(`/v1/cities/cidade-rev/duplicates?cursor=${bad}`)).status).toBe(400);
    const stranger = await signUp(target, 'Curiosa');
    expect((await stranger.b.get('/v1/cities/cidade-rev/duplicates')).status).toBe(404);
  });
});

describe('dados cadastrais pela moderação', () => {
  it('a tela de edição traz os dados cadastrais só para a moderação; salvar exige motivo e registra o histórico', async () => {
    const mod = await moderator(openCity, 'Moderadora Cadastro');
    const c = await candidate(openCity, 'Nome Velho', {
      street: 'Rua Velha',
      number: '3',
      publish: true,
    });
    const base = `/v1/cities/cidade-rev/businesses/${c.slug}`;
    const manage = await mod.b.get(`${base}/manage`);
    expect(manage.body.access).toBe('moderacao');
    expect(manage.body.core).toMatchObject({
      name: 'Nome Velho',
      category: 'alimentacao',
      importFlags: ['sem_cep'],
      address: { street: 'Rua Velha', number: '3', visibility: 'privada' },
      location: null,
    });
    expect(manage.body.core.categoryOptions.map((c: any) => c.slug)).toContain('farmacias-e-saude');
    const dono = await signUp(target, 'Dono Cadastro');
    await sql(
      `INSERT INTO mc.memberships (user_id, role, city_id, business_id) VALUES ($1, 'proprietario', $2, $3)`,
      [dono.userId, openCity, c.id],
    );
    const own = await dono.b.get(`${base}/manage`);
    expect(own.body.access).toBe('proprietario');
    expect(own.body.core).toBeUndefined();
    expect(
      (await dono.b.post(`${base}/core`, { name: 'Outro', reason: 'Quero trocar o nome.' })).status,
    ).toBe(404);

    expect((await mod.b.post(`${base}/core`, { name: 'Nome Novo' })).status).toBe(400);
    expect(
      (await mod.b.post(`${base}/core`, { name: 'Nome Novo', reason: 'curto' })).body.error.code,
    ).toBe('perfil_motivo_obrigatorio');
    const saved = await mod.b.post(`${base}/core`, {
      name: 'Nome Novo',
      category: 'farmacias-e-saude',
      address: {
        street: 'Rua Nova',
        number: '30',
        complement: null,
        neighborhood: 'Centro',
        postalCode: '45900-000',
        visibility: 'publica',
      },
      location: { mode: 'ponto', lat: -17.01, lng: -39.51, precision: 'exata' },
      reason: 'Conferido com a correção aceita.',
    });
    expect(saved.status).toBe(200);
    expect(saved.body.changed).toEqual(['nome', 'categoria', 'endereco', 'localizacao']);
    const after = await mod.b.get(`${base}/manage`);
    expect(after.body.core).toMatchObject({
      name: 'Nome Novo',
      category: 'farmacias-e-saude',
      address: { street: 'Rua Nova', postalCode: '45900000', visibility: 'publica' },
      location: { lat: -17.01, lng: -39.51, precision: 'exata' },
    });
    expect(
      after.body.history
        .slice(0, 4)
        .map((h: any) => h.field)
        .sort(),
    ).toEqual(['categoria', 'endereco', 'localizacao', 'nome']);
    const pub = await (await anon()).get(base);
    expect(pub.body.name).toBe('Nome Novo');
    expect(pub.body.slug).toBe(c.slug);

    const moved = await mod.b.post(`${base}/core`, {
      address: { street: 'Rua Trocada', number: '1', visibility: 'publica' },
      reason: 'Mudou de endereço em dezembro.',
    });
    expect(moved.status).toBe(409);
    expect(moved.body.error.code).toBe('perfil_pin_desatualizado');
    const outside = await mod.b.post(`${base}/core`, {
      location: { mode: 'ponto', lat: -5, lng: -40, precision: 'exata' },
      reason: 'Ponto marcado no mapa.',
    });
    expect(outside.body.error.code).toBe('perfil_fora_da_cidade');
    expect(
      (
        await mod.b.post(`${base}/core`, {
          location: { mode: 'ponto', lat: 'x', lng: 0, precision: 'exata' },
          reason: 'Ponto marcado no mapa.',
        })
      ).status,
    ).toBe(400);
  });
});

describe('abertura da cidade (F1-06d)', () => {
  let abreCity: string;
  beforeAll(async () => {
    abreCity = (
      await sql(
        `INSERT INTO mc.cities (ibge_code, uf, slug, name, boundary, status, is_test) VALUES ('8800403', 'XX', 'cidade-abre', 'Cidade Abre', ST_GeomFromText($1, 4326), 'preparacao', false) RETURNING id`,
        ['MULTIPOLYGON(((-40 -17.5, -39 -17.5, -39 -16.5, -40 -16.5, -40 -17.5)))'],
      )
    )[0]!.id as string;
  });

  it('só o administrador com 2º fator vê a prévia, abre (publicando os aprovados) e tira a cidade do ar', async () => {
    const mod = await moderator(abreCity, 'Moderadora Abertura');
    const ready = await candidate(abreCity, 'Pronta Para Abrir', {
      street: 'Rua Abre',
      number: '1',
    });
    const empty = await candidate(abreCity, 'Sem Nada Público');
    expect(
      (
        await mod.b.post(`/v1/cities/cidade-abre/businesses/${ready.slug}/review`, {
          decision: 'aprovar',
          publishAddress: true,
        })
      ).body,
    ).toEqual({ status: 'em_revisao' });
    // Aprovado e depois esvaziado (o endereço voltou a privado): a abertura recusa e relata.
    await sql(`UPDATE mc.businesses SET status = 'em_revisao', approved_at = now() WHERE id = $1`, [
      empty.id,
    ]);

    const modOverview = await mod.b.get('/v1/cities/cidade-abre/moderation/overview');
    expect(modOverview.body.city.canManage).toBe(false);
    expect((await mod.b.get('/v1/cities/cidade-abre/opening')).body.error.code).toBe(
      'cidade_sem_permissao',
    );
    expect(
      (await mod.b.post('/v1/cities/cidade-abre/open', { reason: 'Moderação tentando abrir.' }))
        .status,
    ).toBe(403);

    const admin = await signUp(target, 'Administradora');
    await sql(
      `INSERT INTO mc.memberships (user_id, role, city_id) VALUES ($1, 'administrador', NULL)`,
      [admin.userId],
    );
    await enrollMfa(admin.b);
    const overview = await admin.b.get('/v1/cities/cidade-abre/moderation/overview');
    expect(overview.body.city).toMatchObject({
      status: 'preparacao',
      public: false,
      canManage: true,
    });

    const preview = await admin.b.get('/v1/cities/cidade-abre/opening');
    expect(preview.status).toBe(200);
    expect(preview.body).toMatchObject({
      status: 'preparacao',
      approved: 2,
      ready: 1,
      published: 0,
    });
    expect(preview.body.problems).toEqual([
      { slug: empty.slug, name: 'Sem Nada Público', reason: 'sem_conteudo' },
    ]);
    expect((await (await anon()).get('/v1/cities/cidade-abre')).status).toBe(404);

    expect((await admin.b.post('/v1/cities/cidade-abre/open', {})).status).toBe(400);
    expect(
      (await admin.b.post('/v1/cities/cidade-abre/open', { reason: 'curto' })).body.error.code,
    ).toBe('cidade_motivo_obrigatorio');
    const opened = await admin.b.post('/v1/cities/cidade-abre/open', {
      reason: 'Abertura autorizada pelo dono.',
    });
    expect(opened.status).toBe(200);
    expect(opened.body).toEqual({
      status: 'publica',
      published: 1,
      refused: [{ slug: empty.slug, name: 'Sem Nada Público', reason: 'sem_conteudo' }],
    });
    const visitor = await anon();
    expect((await visitor.get('/v1/cities/cidade-abre')).status).toBe(200);
    expect((await visitor.get(`/v1/cities/cidade-abre/businesses/${ready.slug}`)).status).toBe(200);
    expect((await visitor.get(`/v1/cities/cidade-abre/businesses/${empty.slug}`)).status).toBe(404);
    expect(
      (await admin.b.post('/v1/cities/cidade-abre/open', { reason: 'Abrindo de novo à toa.' })).body
        .error.code,
    ).toBe('cidade_nao_pode_abrir');

    expect(
      (await admin.b.post('/v1/cities/cidade-abre/close', { reason: 'Fora do ar para conferir.' }))
        .status,
    ).toBe(204);
    expect((await visitor.get('/v1/cities/cidade-abre')).status).toBe(404);
    expect((await visitor.get(`/v1/cities/cidade-abre/businesses/${ready.slug}`)).status).toBe(404);
    expect(
      (await admin.b.post('/v1/cities/cidade-abre/close', { reason: 'Fora do ar de novo.' })).body
        .error.code,
    ).toBe('cidade_nao_publica');
  });
});
