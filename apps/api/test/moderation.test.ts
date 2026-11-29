/* eslint-disable @typescript-eslint/no-explicit-any -- respostas JSON de teste sem esquema */
import { seedAll } from '@mc360/db';
import { createTestDb, type TestDb } from '@mc360/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp, type BuiltApp } from '../src/app';
import { validContact } from '../src/moderation/routes';
import { AuthKey } from '../src/auth/keys';
import { Browser, authDeps, signUp } from './helpers';

let t: TestDb;
let app: BuiltApp;
let cityId: string;
let otherCityId: string;
const key = AuthKey.random();
const target = () => app;

const sql = async (q: string, p: unknown[] = []) =>
  (await t.db.query<Record<string, any>>(q, p)).rows;

let seq = 0;
async function newBusiness(label: string, city = cityId): Promise<{ id: string; slug: string }> {
  const slug = `mod-${label}-${++seq}`;
  const id = (
    await sql(
      `INSERT INTO mc.businesses (city_id, name, slug, status, source) VALUES ($1, $2, $3, 'importado', 'sintetico') RETURNING id`,
      [city, `Empresa ${label}`, slug],
    )
  )[0]!.id as string;
  await sql(
    `INSERT INTO mc.business_categories (business_id, city_id, category_id, is_primary) SELECT $1, $2, id, true FROM mc.categories WHERE slug = 'alimentacao'`,
    [id, city],
  );
  await sql(`UPDATE mc.businesses SET status = 'em_revisao' WHERE id = $1`, [id]);
  await sql(`UPDATE mc.businesses SET status = 'publicado' WHERE id = $1`, [id]);
  return { id, slug };
}
async function newModerator(city: string | null = cityId, label = 'Moda Moderadora') {
  const u = await signUp(target, label);
  await sql(`INSERT INTO mc.memberships (user_id, role, city_id) VALUES ($1, 'moderador', $2)`, [
    u.userId,
    city,
  ]);
  return u;
}
async function newOwner(businessId: string, label = 'Dona Dona') {
  const u = await signUp(target, label);
  await sql(
    `INSERT INTO mc.memberships (user_id, role, city_id, business_id) VALUES ($1, 'proprietario', $2, $3)`,
    [u.userId, cityId, businessId],
  );
  return u;
}

const base = (slug: string, city = 'cidade-mod') => `/v1/cities/${city}/businesses/${slug}`;
/** Visitante sem sessão. */
const anon = async () => new Browser(target);

const PROFILE = {
  description: 'Padaria de bairro desde 1998.',
  contacts: [
    { channel: 'telefone', value: '(73) 3000-0001', visibility: 'publica' },
    { channel: 'email', value: 'interno@exemplo.test', visibility: 'privada' },
  ],
  hours: [{ weekday: 1, opens: '07:00', closes: '18:00' }],
};

beforeAll(async () => {
  t = await createTestDb();
  await seedAll(t.db, { env: 'test', includeTestCity: true });
  const box = (h: number) =>
    `MULTIPOLYGON(((${-h} ${-h}, ${h} ${-h}, ${h} ${h}, ${-h} ${h}, ${-h} ${-h})))`;
  cityId = (
    await sql(
      `INSERT INTO mc.cities (ibge_code, uf, slug, name, boundary, status, is_test) VALUES ('8800301', 'XX', 'cidade-mod', 'Cidade Mod', ST_GeomFromText($1, 4326), 'publica', false) RETURNING id`,
      [box(0.5)],
    )
  )[0]!.id;
  otherCityId = (
    await sql(
      `INSERT INTO mc.cities (ibge_code, uf, slug, name, boundary, status, is_test) VALUES ('8800302', 'XX', 'outra-mod', 'Outra Mod', ST_GeomFromText($1, 4326), 'publica', false) RETURNING id`,
      [box(0.5)],
    )
  )[0]!.id;
  app = await buildApp({ db: t.db, version: 't', logLevel: 'silent', auth: authDeps(key) });
}, 180_000);
afterAll(async () => {
  await app.close();
  await t.close();
});

describe('contatos utilizáveis (espelham o que a página consegue linkar)', () => {
  it('aceita telefone, WhatsApp, e-mail e endereços http(s); recusa o resto', () => {
    expect(validContact('telefone', '(73) 3000-0001')).toBe(true);
    expect(validContact('telefone', '3000-0001')).toBe(true);
    expect(validContact('whatsapp', '+55 73 99999-0001')).toBe(true);
    expect(validContact('whatsapp', '3000-0001')).toBe(false); // WhatsApp exige DDD
    expect(validContact('telefone', 'ligue 73 3000-0001')).toBe(false);
    expect(validContact('telefone', '12345')).toBe(false);
    expect(validContact('email', 'contato@padaria.com.br')).toBe(true);
    expect(validContact('email', 'sem-arroba.com')).toBe(false);
    expect(validContact('email', 'a b@c.d')).toBe(false);
    expect(validContact('site', 'padaria.com.br')).toBe(true);
    expect(validContact('site', 'https://padaria.com.br/menu?x=1')).toBe(true);
    expect(validContact('instagram', 'instagram.com/padaria')).toBe(true);
    expect(validContact('site', 'javascript:alert(1)')).toBe(false);
    expect(validContact('site', 'data:text/html,<script>1</script>')).toBe(false);
    expect(validContact('site', 'ftp://padaria.com.br')).toBe(false);
    expect(validContact('site', 'https://user:senha@padaria.com.br')).toBe(false);
    expect(validContact('site', '   ')).toBe(false);
    expect(validContact('telegram', '@x')).toBe(false);
  });
});

describe('editar o perfil (dono ou moderação)', () => {
  it('exige sessão; quem não edita nem modera recebe 404 (a empresa nem "existe" para ele)', async () => {
    const biz = await newBusiness('manage');
    expect((await (await anon()).get(`${base(biz.slug)}/manage`)).status).toBe(401);
    const stranger = await signUp(target);
    expect((await stranger.b.get(`${base(biz.slug)}/manage`)).status).toBe(404);
    const otherOwner = await newOwner((await newBusiness('manage-outra')).id);
    expect((await otherOwner.b.get(`${base(biz.slug)}/manage`)).status).toBe(404);
    const foreignMod = await newModerator(otherCityId, 'Moderadora de fora');
    expect((await foreignMod.b.get(`${base(biz.slug)}/manage`)).status).toBe(404);
    expect((await stranger.b.get(`${base('nao-existe')}/manage`)).status).toBe(404);
  });

  it('o dono salva; o perfil público mostra só o público; o histórico guarda antes/depois; reenviar igual não muda nada', async () => {
    const biz = await newBusiness('salva');
    const { b } = await newOwner(biz.id);

    const empty = await b.get(`${base(biz.slug)}/manage`);
    expect(empty.status).toBe(200);
    expect(empty.headers['cache-control']).toBe('no-store');
    expect(empty.body).toMatchObject({
      access: 'proprietario',
      description: null,
      contacts: [],
      hours: [],
      history: [],
    });

    const csrf = b.csrf;
    b.csrf = '';
    expect((await b.post(`${base(biz.slug)}/profile`, PROFILE)).status).toBe(403); // sem CSRF
    b.csrf = csrf;
    const saved = await b.post(`${base(biz.slug)}/profile`, PROFILE);
    expect(saved.status).toBe(200);
    expect((saved.body.changed as string[]).sort()).toEqual(['contatos', 'descricao', 'horarios']);

    const pub = await (await anon()).get(base(biz.slug));
    expect(pub.status).toBe(200);
    expect(pub.body.description).toBe('Padaria de bairro desde 1998.');
    expect(pub.body.contacts).toEqual([{ channel: 'telefone', value: '(73) 3000-0001' }]);
    expect(JSON.stringify(pub.body)).not.toContain('interno@exemplo.test');
    expect(pub.body.hours).toEqual([{ weekday: 1, opens: '07:00', closes: '18:00' }]);

    const after = await b.get(`${base(biz.slug)}/manage`);
    expect(after.body.contacts).toHaveLength(2); // o dono vê também o contato privado
    expect(after.body.history.map((h: any) => [h.kind, h.field, h.actor])).toEqual(
      expect.arrayContaining([
        ['edicao', 'descricao', 'proprietario'],
        ['edicao', 'contatos', 'proprietario'],
        ['edicao', 'horarios', 'proprietario'],
      ]),
    );

    expect((await b.post(`${base(biz.slug)}/profile`, PROFILE)).body.changed).toEqual([]);
    const second = await b.post(`${base(biz.slug)}/profile`, {
      ...PROFILE,
      description: 'Agora com bolos.',
    });
    expect(second.body.changed).toEqual(['descricao']);
    const hist = (await b.get(`${base(biz.slug)}/manage`)).body.history as any[];
    expect(hist[0]).toMatchObject({
      field: 'descricao',
      old: 'Padaria de bairro desde 1998.',
      new: 'Agora com bolos.',
    });
  });

  it('entradas inválidas viram 400 com texto claro, sem tocar no perfil', async () => {
    const biz = await newBusiness('invalida');
    const { b } = await newOwner(biz.id);
    const post = (body: unknown) => b.post(`${base(biz.slug)}/profile`, body);
    const ok = { description: 'ok', contacts: [], hours: [] };
    expect(
      (
        await post({
          ...ok,
          contacts: [{ channel: 'site', value: 'javascript:alert(1)', visibility: 'publica' }],
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await post({
          ...ok,
          contacts: [{ channel: 'telefone', value: 'ligue já', visibility: 'publica' }],
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await post({
          ...ok,
          contacts: [{ channel: 'telegram', value: '@x', visibility: 'publica' }],
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await post({
          ...ok,
          contacts: Array.from({ length: 9 }, (_, i) => ({
            channel: 'telefone',
            value: `7330000${i}01`,
            visibility: 'publica',
          })),
        })
      ).status,
    ).toBe(400);
    expect(
      (await post({ ...ok, hours: [{ weekday: 8, opens: '07:00', closes: '18:00' }] })).status,
    ).toBe(400);
    expect(
      (await post({ ...ok, hours: [{ weekday: 1, opens: '7:00', closes: '18:00' }] })).status,
    ).toBe(400);
    expect(
      (await post({ ...ok, hours: [{ weekday: 1, opens: '07:00', closes: '07:00' }] })).status,
    ).toBe(400);
    expect((await post({ description: 'ok' })).status).toBe(400); // faltam campos
    const long = await post({ ...ok, description: 'x'.repeat(601) });
    expect(long.status).toBe(400);
    expect(long.body.error.code).toBe('perfil_descricao_longa');
    const dupes = await post({
      ...ok,
      contacts: [
        { channel: 'telefone', value: '7330000001', visibility: 'publica' },
        { channel: 'telefone', value: '7330000001', visibility: 'privada' },
      ],
    });
    expect(dupes.body.error.code).toBe('perfil_contatos_invalidos');
    expect((await b.get(`${base(biz.slug)}/manage`)).body.history).toEqual([]);
  });

  it('estranho e dono de outra empresa não editam (404); a moderação da cidade edita e fica registrado', async () => {
    const biz = await newBusiness('quem-edita');
    const stranger = await signUp(target);
    expect((await stranger.b.post(`${base(biz.slug)}/profile`, PROFILE)).status).toBe(404);
    const mod = await newModerator();
    const res = await mod.b.post(`${base(biz.slug)}/profile`, { ...PROFILE, contacts: [] });
    expect(res.status).toBe(200);
    const view = await mod.b.get(`${base(biz.slug)}/manage`);
    expect(view.body.access).toBe('moderacao');
    expect(view.body.history[0].actor).toBe('moderacao');
  });

  it('dono que veio de uma reivindicação aprovada edita (fluxo real, sem atalho no banco)', async () => {
    const biz = await newBusiness('fluxo-real');
    const mod = await newModerator();
    const candidate = await signUp(target, 'Candidata Real');
    const claim = await candidate.b.post(`${base(biz.slug)}/claims`, {
      relationship: 'proprietario',
    });
    expect(claim.status).toBe(201);
    const pdf = Buffer.from('%PDF-1.4\n% prova\n%%EOF\n').toString('base64');
    await candidate.b.post(`/v1/claims/${claim.body.id}/evidence`, {
      filename: 'p.pdf',
      contentType: 'application/pdf',
      dataBase64: pdf,
    });
    expect((await candidate.b.post(`${base(biz.slug)}/profile`, PROFILE)).status).toBe(404); // ainda não é dona
    expect(
      (await mod.b.post(`/v1/claims/${claim.body.id}/decision`, { decision: 'aprovar' })).status,
    ).toBe(204);
    expect((await candidate.b.post(`${base(biz.slug)}/profile`, PROFILE)).status).toBe(200);
  });
});

describe('despublicação imediata', () => {
  it('só a moderação da cidade; com motivo; o perfil some do público na hora e volta ao reabrir', async () => {
    const biz = await newBusiness('suspende');
    const owner = await newOwner(biz.id);
    const mod = await newModerator();
    const foreign = await newModerator(otherCityId, 'Moderadora de fora');
    const url = `${base(biz.slug)}/suspend`;
    const reason = { reason: 'Dados pessoais expostos no perfil.' };

    expect((await (await anon()).post(url, reason)).status).toBe(401);
    expect((await owner.b.post(url, reason)).status).toBe(403);
    expect((await foreign.b.post(url, reason)).status).toBe(403);
    expect((await mod.b.post(url, { reason: 'curto' })).status).toBe(400);
    expect((await mod.b.post(url, {})).status).toBe(400);
    expect((await (await anon()).get(base(biz.slug))).status).toBe(200);

    expect((await mod.b.post(url, reason)).status).toBe(204);
    expect((await (await anon()).get(base(biz.slug))).status).toBe(404);
    expect((await mod.b.post(url, reason)).body.error.code).toBe('moderacao_nao_publicada');

    // o dono não reedita um perfil suspenso; a moderação sim
    const blocked = await owner.b.post(`${base(biz.slug)}/profile`, PROFILE);
    expect(blocked.status).toBe(409);
    expect(blocked.body.error.code).toBe('perfil_indisponivel');
    expect(
      (await mod.b.post(`${base(biz.slug)}/profile`, { ...PROFILE, contacts: [] })).status,
    ).toBe(200);

    const list = await mod.b.get('/v1/cities/cidade-mod/moderation/suspended');
    expect(list.status).toBe(200);
    expect(list.body.items.find((i: any) => i.slug === biz.slug)).toMatchObject({
      reason: reason.reason,
    });
    expect((await owner.b.get('/v1/cities/cidade-mod/moderation/suspended')).status).toBe(403);
    expect((await foreign.b.get('/v1/cities/cidade-mod/moderation/suspended')).status).toBe(403);

    expect(
      (await owner.b.post(`${base(biz.slug)}/reopen`, { reason: 'Dados removidos e conferidos.' }))
        .status,
    ).toBe(403);
    expect(
      (await mod.b.post(`${base(biz.slug)}/reopen`, { reason: 'Dados removidos e conferidos.' }))
        .status,
    ).toBe(204);
    expect((await (await anon()).get(base(biz.slug))).status).toBe(200);
    expect(
      (await mod.b.post(`${base(biz.slug)}/reopen`, { reason: 'Dados removidos e conferidos.' }))
        .body.error.code,
    ).toBe('moderacao_nao_suspensa');
  });
});

describe('correções', () => {
  it('qualquer pessoa sugere; a fila é da moderação (com quem sugeriu); decisão exige CSRF e motivo ao rejeitar', async () => {
    const biz = await newBusiness('corrige');
    const author = await signUp(target, 'Autora da Correção');
    const mod = await newModerator();
    const foreign = await newModerator(otherCityId, 'Moderadora de fora');
    const url = `${base(biz.slug)}/corrections`;
    const body = {
      field: 'endereco',
      proposed: 'Agora fica na Rua B, 20',
      note: 'Vi a placa nova',
    };

    expect((await (await anon()).post(url, body)).status).toBe(401);
    const csrf = author.b.csrf;
    author.b.csrf = '';
    expect((await author.b.post(url, body)).status).toBe(403);
    author.b.csrf = csrf;
    expect((await author.b.post(url, { field: 'preco', proposed: 'x' })).status).toBe(400);
    expect((await author.b.post(`${base('nao-existe')}/corrections`, body)).status).toBe(404);
    const created = await author.b.post(url, body);
    expect(created.status).toBe(201);
    expect((await author.b.post(url, body)).body.error.code).toBe('correcao_ja_aberta');

    const mine = await author.b.get('/v1/me/corrections');
    expect(mine.body.items).toHaveLength(1);
    expect(mine.body.items[0].requester).toBeUndefined();

    const queue = await mod.b.get('/v1/cities/cidade-mod/corrections');
    const item = queue.body.items.find((i: any) => i.id === created.body.id);
    expect(item).toMatchObject({
      field: 'endereco',
      business: { slug: biz.slug },
      requester: { name: 'Autora da Correção' },
    });
    expect((await author.b.get('/v1/cities/cidade-mod/corrections')).status).toBe(403);
    expect((await foreign.b.get('/v1/cities/cidade-mod/corrections')).status).toBe(403);
    expect((await mod.b.get('/v1/cities/cidade-mod/corrections?status=quase')).status).toBe(400);

    const decision = `/v1/corrections/${created.body.id}/decision`;
    expect((await author.b.post(decision, { decision: 'aceitar' })).status).toBe(403);
    expect((await foreign.b.post(decision, { decision: 'aceitar' })).status).toBe(403);
    const noReason = await mod.b.post(decision, { decision: 'rejeitar' });
    expect(noReason.status).toBe(400);
    expect(noReason.body.error.code).toBe('correcao_motivo_obrigatorio');
    expect(
      (
        await mod.b.post(decision, {
          decision: 'rejeitar',
          reason: 'Não conseguimos confirmar este endereço.',
        })
      ).status,
    ).toBe(204);
    expect((await mod.b.post(decision, { decision: 'aceitar' })).body.error.code).toBe(
      'correcao_ja_decidida',
    );

    const after = await author.b.get('/v1/me/corrections');
    expect(after.body.items[0]).toMatchObject({
      status: 'rejeitada',
      decisionReason: 'Não conseguimos confirmar este endereço.',
    });
  });

  it('cancelar é só do autor; dono e moderação editam direto em vez de sugerir', async () => {
    const biz = await newBusiness('corrige2');
    const author = await signUp(target);
    const other = await signUp(target);
    const created = await author.b.post(`${base(biz.slug)}/corrections`, {
      field: 'nome',
      proposed: 'Nome novo da padaria',
    });
    expect((await other.b.post(`/v1/corrections/${created.body.id}/cancel`)).status).toBe(404);
    expect((await author.b.post(`/v1/corrections/${created.body.id}/cancel`)).status).toBe(204);
    expect((await author.b.get('/v1/me/corrections')).body.items[0].status).toBe('cancelada');

    const owner = await newOwner(biz.id);
    const mod = await newModerator();
    for (const who of [owner, mod]) {
      const r = await who.b.post(`${base(biz.slug)}/corrections`, {
        field: 'nome',
        proposed: 'Nome qualquer',
      });
      expect(r.status).toBe(409);
      expect(r.body.error.code).toBe('correcao_edite_direto');
    }
  });

  it('paginação por cursor da fila (sem repetir nem perder)', async () => {
    const biz = await newBusiness('corrige-paginas');
    const mod = await newModerator();
    const ids: string[] = [];
    for (let i = 0; i < 4; i++) {
      const p = await signUp(target, `Sugestora ${i}`);
      ids.push(
        (await p.b.post(`${base(biz.slug)}/corrections`, { field: 'nome', proposed: `Nome ${i}` }))
          .body.id,
      );
    }
    const seen: string[] = [];
    let cursor = '';
    for (let page = 0; page < 200; page++) {
      const r = await mod.b.get(
        `/v1/cities/cidade-mod/corrections?limit=2${cursor ? `&cursor=${cursor}` : ''}`,
      );
      expect(r.status).toBe(200);
      seen.push(...r.body.items.map((i: any) => i.id));
      if (!r.body.nextCursor) break;
      cursor = r.body.nextCursor;
    }
    expect(new Set(seen).size).toBe(seen.length);
    for (const id of ids) expect(seen).toContain(id);
    expect((await mod.b.get('/v1/cities/cidade-mod/corrections?cursor=lixo')).status).toBe(400);
  });
});

describe('denúncias', () => {
  it('qualquer pessoa denuncia; a fila mostra detalhes e prioridade só à moderação; quem denuncia vê só a situação', async () => {
    const biz = await newBusiness('denuncia');
    const author = await signUp(target, 'Denunciante');
    const mod = await newModerator();
    const url = `${base(biz.slug)}/reports`;

    expect((await (await anon()).post(url, { reason: 'golpe_fraude' })).status).toBe(401);
    expect((await author.b.post(url, { reason: 'porque sim' })).status).toBe(400);
    const outro = await author.b.post(url, { reason: 'outro', details: 'curto' });
    expect(outro.status).toBe(400);
    expect(outro.body.error.code).toBe('denuncia_detalhes_invalidos');
    expect(
      (await author.b.post(`${base('nao-existe')}/reports`, { reason: 'golpe_fraude' })).status,
    ).toBe(404);
    const created = await author.b.post(url, {
      reason: 'dados_pessoais',
      details: 'Mostra o telefone pessoal do dono',
    });
    expect(created.status).toBe(201);
    expect((await author.b.post(url, { reason: 'golpe_fraude' })).body.error.code).toBe(
      'denuncia_ja_aberta',
    );

    const mine = await author.b.get('/v1/me/reports');
    expect(mine.body.items[0]).toMatchObject({
      status: 'aberta',
      reason: 'dados_pessoais',
      details: null,
    });
    expect(mine.body.items[0].reporter).toBeUndefined();

    const queue = await mod.b.get('/v1/cities/cidade-mod/reports');
    const item = queue.body.items.find((i: any) => i.id === created.body.id);
    expect(item).toMatchObject({
      priority: true,
      details: 'Mostra o telefone pessoal do dono',
      reporter: { name: 'Denunciante' },
      openForBusiness: 1,
    });
    expect((await author.b.get('/v1/cities/cidade-mod/reports')).status).toBe(403);
  });

  it('dono e moderação não denunciam a própria empresa', async () => {
    const biz = await newBusiness('denuncia-propria');
    const owner = await newOwner(biz.id);
    const mod = await newModerator();
    for (const who of [owner, mod]) {
      const r = await who.b.post(`${base(biz.slug)}/reports`, { reason: 'duplicada' });
      expect(r.status).toBe(409);
      expect(r.body.error.code).toBe('denuncia_propria_empresa');
    }
  });

  it('várias denúncias não tiram o perfil do ar sozinhas; a decisão procedente com suspensão tira, na hora', async () => {
    const biz = await newBusiness('denuncia-massa');
    const mod = await newModerator();
    const foreign = await newModerator(otherCityId, 'Moderadora de fora');
    const reports: string[] = [];
    for (let i = 0; i < 3; i++) {
      const p = await signUp(target, `Rival ${i}`);
      reports.push(
        (await p.b.post(`${base(biz.slug)}/reports`, { reason: 'golpe_fraude' })).body.id,
      );
    }
    expect((await (await anon()).get(base(biz.slug))).status).toBe(200);

    const decision = `/v1/reports/${reports[0]}/decision`;
    expect(
      (
        await foreign.b.post(decision, {
          decision: 'procedente',
          reason: 'Golpe confirmado pela moderação.',
          suspend: true,
        })
      ).status,
    ).toBe(403);
    expect(
      (await mod.b.post(decision, { decision: 'procedente', reason: 'curto', suspend: true }))
        .status,
    ).toBe(400);
    expect(
      (
        await mod.b.post(decision, {
          decision: 'improcedente',
          reason: 'Sem fundamento algum aqui.',
          suspend: true,
        })
      ).body.error.code,
    ).toBe('denuncia_suspender_exige_procedente');
    expect((await (await anon()).get(base(biz.slug))).status).toBe(200); // nada pela metade

    expect(
      (
        await mod.b.post(decision, {
          decision: 'procedente',
          reason: 'Golpe confirmado pela moderação.',
          suspend: true,
        })
      ).status,
    ).toBe(204);
    expect((await (await anon()).get(base(biz.slug))).status).toBe(404);
    expect(
      (
        await mod.b.post(decision, {
          decision: 'improcedente',
          reason: 'Tentando decidir de novo aqui.',
        })
      ).body.error.code,
    ).toBe('denuncia_ja_decidida');
    // as outras denúncias da mesma empresa continuam abertas, para a moderação fechar com o mesmo critério
    const open = (await mod.b.get('/v1/cities/cidade-mod/reports?limit=100')).body.items.filter(
      (i: any) => i.business.slug === biz.slug,
    );
    expect(open).toHaveLength(2);
    expect(open[0].business.status).toBe('suspenso');
  });

  it('lista decidida e paginação com cursor; consulta inválida => 400', async () => {
    const mod = await newModerator();
    const r = await mod.b.get('/v1/cities/cidade-mod/reports?status=procedente&limit=1');
    expect(r.status).toBe(200);
    expect(r.body.items.length).toBeLessThanOrEqual(1);
    expect((await mod.b.get('/v1/cities/cidade-mod/reports?limit=0')).status).toBe(400);
    expect((await mod.b.get('/v1/cities/cidade-mod/reports?cursor=lixo')).status).toBe(400);
    expect((await mod.b.get('/v1/cities/cidade-fantasma/reports')).status).toBe(404);
  });
});
