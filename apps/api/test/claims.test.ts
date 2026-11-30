import { seedAll } from '@mc360/db';
import { createTestDb, type TestDb } from '@mc360/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp, type BuiltApp } from '../src/app';
import { AuthKey } from '../src/auth/keys';
import { Browser, PASSWORD, authDeps, enrollMfa, signUp } from './helpers';

let t: TestDb;
let app: BuiltApp;
let cityId: string;
let otherCityId: string;
const key = AuthKey.random();
const target = () => app;

const sql = async (q: string, p: unknown[] = []) =>
  (await t.db.query<Record<string, any>>(q, p)).rows; // eslint-disable-line @typescript-eslint/no-explicit-any
const b64 = (b: Buffer) => b.toString('base64');
const PDF = Buffer.from('%PDF-1.4\n% documento de teste (contrato social)\n%%EOF\n');
const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.alloc(40, 3),
]);
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(40, 5)]);

let seq = 0;
async function newBusiness(label: string, city = cityId): Promise<{ id: string; slug: string }> {
  const slug = `empresa-${label}-${++seq}`;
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

/** Moderador da cidade: conta comum + vínculo concedido pelo operador (aqui, direto no banco). */
async function newModerator(city: string | null = cityId, label = 'Moda Moderadora') {
  const u = await signUp(target, label);
  await sql(`INSERT INTO mc.memberships (user_id, role, city_id) VALUES ($1, 'moderador', $2)`, [
    u.userId,
    city,
  ]);
  return u;
}

const claimUrl = (slug: string, city = 'cidade-claims') =>
  `/v1/cities/${city}/businesses/${slug}/claims`;
const upload = (
  b: Browser,
  claim: string,
  data: Buffer,
  contentType = 'application/pdf',
  filename = 'contrato.pdf',
) => b.post(`/v1/claims/${claim}/evidence`, { filename, contentType, dataBase64: b64(data) });

beforeAll(async () => {
  t = await createTestDb();
  await seedAll(t.db, { env: 'test', includeTestCity: true });
  const box = (h: number) =>
    `MULTIPOLYGON(((${-h} ${-h}, ${h} ${-h}, ${h} ${h}, ${-h} ${h}, ${-h} ${-h})))`;
  cityId = (
    await sql(
      `INSERT INTO mc.cities (ibge_code, uf, slug, name, boundary, status, is_test) VALUES ('8800201', 'XX', 'cidade-claims', 'Cidade Claims', ST_GeomFromText($1, 4326), 'publica', false) RETURNING id`,
      [box(0.5)],
    )
  )[0]!.id;
  otherCityId = (
    await sql(
      `INSERT INTO mc.cities (ibge_code, uf, slug, name, boundary, status, is_test) VALUES ('8800202', 'XX', 'outra-claims', 'Outra Claims', ST_GeomFromText($1, 4326), 'publica', false) RETURNING id`,
      [box(0.5)],
    )
  )[0]!.id;
  app = await buildApp({ db: t.db, version: 't', logLevel: 'silent', auth: authDeps(key) });
}, 180_000);
afterAll(async () => {
  await app.close();
  await t.close();
});

describe('pedir', () => {
  it('exige sessão e token de CSRF; valida o corpo; empresa ou cidade inexistente => 404', async () => {
    const biz = await newBusiness('pedir');
    expect(
      (await new Browser(target).post(claimUrl(biz.slug), { relationship: 'proprietario' })).status,
    ).toBe(401);
    const { b } = await signUp(target);
    const csrf = b.csrf;
    b.csrf = '';
    expect((await b.post(claimUrl(biz.slug), { relationship: 'proprietario' })).status).toBe(403);
    b.csrf = csrf;
    expect((await b.post(claimUrl(biz.slug), { relationship: 'dono do prédio' })).status).toBe(400);
    expect(
      (
        await b.post(claimUrl(biz.slug), {
          relationship: 'proprietario',
          message: 'x'.repeat(1001),
        })
      ).status,
    ).toBe(400);
    expect(
      (await b.post(claimUrl('nao-existe'), { relationship: 'proprietario' })).body.error.code,
    ).toBe('claim_empresa_indisponivel');
    expect(
      (await b.post(claimUrl(biz.slug, 'cidade-fantasma'), { relationship: 'proprietario' }))
        .status,
    ).toBe(404);
    expect(
      (await b.post(claimUrl('Slug Inválido!'), { relationship: 'proprietario' })).status,
    ).toBe(400);
  });

  it('cria o pedido pendente; o perfil público NÃO muda o selo; repetir dá 409', async () => {
    const biz = await newBusiness('pedido-ok');
    const { b } = await signUp(target);
    const res = await b.post(claimUrl(biz.slug), {
      relationship: 'socio',
      message: 'Sou sócio da padaria.',
    });
    expect(res.status).toBe(201);
    expect(res.body).toEqual({ id: expect.any(String), status: 'pendente' });
    expect(res.headers['cache-control']).toBe('no-store');
    const profile = await new Browser(target).get(
      `/v1/cities/cidade-claims/businesses/${biz.slug}`,
    );
    expect(profile.body.claim).toBe('nao_reivindicado'); // pendente não vira selo público
    const again = await b.post(claimUrl(biz.slug), { relationship: 'socio' });
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('claim_ja_pendente');
  });

  it('o 2º fator pendente trava o pedido (403), como em qualquer rota da conta', async () => {
    const biz = await newBusiness('mfa-pendente');
    const { b, email } = await signUp(target);
    await enrollMfa(b);
    const login = new Browser(target);
    await login.post('/v1/auth/login', { email, password: PASSWORD });
    const res = await login.post(claimUrl(biz.slug), { relationship: 'proprietario' });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('mfa_pendente');
  });
});

describe('evidências (documentos de prova)', () => {
  it('aceita PDF, PNG e JPEG pelo CONTEÚDO, no máximo 3; recusa o resto', async () => {
    const biz = await newBusiness('evid');
    const { b } = await signUp(target);
    const claim = (await b.post(claimUrl(biz.slug), { relationship: 'proprietario' })).body
      .id as string;
    expect((await upload(b, claim, PDF)).status).toBe(201);
    expect((await upload(b, claim, PNG, 'image/png', 'foto.png')).status).toBe(201);
    expect((await upload(b, claim, JPEG, 'image/jpeg', 'foto.jpg')).status).toBe(201);
    const fourth = await upload(b, claim, PDF);
    expect(fourth.status).toBe(409);
    expect(fourth.body.error.code).toBe('claim_limite_evidencias');

    const other = await newBusiness('evid-tipos');
    const c2 = (await b.post(claimUrl(other.slug), { relationship: 'proprietario' })).body
      .id as string;
    const lie = await upload(
      b,
      c2,
      Buffer.from('MZ\x90\x00 isto é um executável'),
      'application/pdf',
      'virus.pdf',
    );
    expect(lie.status).toBe(415);
    expect((await upload(b, c2, PNG, 'application/pdf')).status).toBe(415); // PNG disfarçado de PDF
    expect(
      (
        await b.post(`/v1/claims/${c2}/evidence`, {
          filename: 'a.html',
          contentType: 'text/html',
          dataBase64: b64(PDF),
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await b.post(`/v1/claims/${c2}/evidence`, {
          filename: 'a.pdf',
          contentType: 'application/pdf',
          dataBase64: '%%%não-é-base64%%%',
        })
      ).status,
    ).toBeGreaterThanOrEqual(400);
  });

  it('limite de 2 MB (413), inclusive acima do limite do corpo', async () => {
    const biz = await newBusiness('grande');
    const { b } = await signUp(target);
    const claim = (await b.post(claimUrl(biz.slug), { relationship: 'proprietario' })).body
      .id as string;
    const justOver = Buffer.concat([Buffer.from('%PDF-'), Buffer.alloc(2 * 1024 * 1024)]);
    expect((await upload(b, claim, justOver)).status).toBe(413);
    const huge = Buffer.concat([Buffer.from('%PDF-'), Buffer.alloc(4 * 1024 * 1024)]);
    expect((await upload(b, claim, huge)).status).toBe(413);
  });

  it('o documento é gravado CIFRADO; só solicitante e moderação da cidade baixam, como anexo e sem execução', async () => {
    const biz = await newBusiness('download');
    const { b } = await signUp(target);
    const claim = (await b.post(claimUrl(biz.slug), { relationship: 'proprietario' })).body
      .id as string;
    const ev = (await upload(b, claim, PDF, 'application/pdf', '../../etc/passwd\r\n.pdf')).body
      .id as string;

    const stored = (
      await sql('SELECT data, filename, size_bytes FROM mc.claim_evidence WHERE id = $1', [ev])
    )[0]!;
    expect(Buffer.from(stored.data).includes(Buffer.from('%PDF-'))).toBe(false); // nada legível no banco
    expect(Buffer.from(stored.data).length).toBe(PDF.length + 29);
    expect(stored.filename).not.toMatch(/[/\\\r\n]/);
    expect(stored.size_bytes).toBe(PDF.length);

    const mod = await newModerator();
    const own = await b.get(`/v1/claims/${claim}/evidence/${ev}`);
    expect(own.status).toBe(200);
    expect(own.raw.equals(PDF)).toBe(true);
    expect(own.headers['content-type']).toBe('application/pdf');
    expect(String(own.headers['content-disposition'])).toMatch(
      /^attachment; filename="evidencia-[0-9a-f-]{36}\.pdf"$/,
    );
    expect(own.headers['x-content-type-options']).toBe('nosniff');
    expect(String(own.headers['content-security-policy'])).toContain('sandbox');
    expect(own.headers['cache-control']).toBe('no-store');
    expect((await mod.b.get(`/v1/claims/${claim}/evidence/${ev}`)).raw.equals(PDF)).toBe(true);

    const stranger = await signUp(target);
    expect((await stranger.b.get(`/v1/claims/${claim}/evidence/${ev}`)).status).toBe(404);
    const otherCityMod = await newModerator(otherCityId, 'Moderadora de Fora');
    expect((await otherCityMod.b.get(`/v1/claims/${claim}/evidence/${ev}`)).status).toBe(404);
    expect((await new Browser(target).get(`/v1/claims/${claim}/evidence/${ev}`)).status).toBe(401);
    expect((await b.get(`/v1/claims/${claim}/evidence/not-a-uuid`)).status).toBe(404);
  });

  it('só o solicitante anexa ao seu pedido aberto', async () => {
    const biz = await newBusiness('anexo-alheio');
    const { b } = await signUp(target);
    const claim = (await b.post(claimUrl(biz.slug), { relationship: 'proprietario' })).body
      .id as string;
    const intruder = await signUp(target);
    expect((await upload(intruder.b, claim, PDF)).status).toBe(404);
    const mod = await newModerator();
    expect((await upload(mod.b, claim, PDF)).status).toBe(404);
  });
});

describe('acesso da sessão (atalhos das telas)', () => {
  it('lista as cidades em que modera e as empresas pelas quais responde; quem não tem nada recebe listas vazias', async () => {
    const plain = await signUp(target);
    expect((await plain.b.get('/v1/me/access')).body).toEqual({ moderation: [], businesses: [] });
    expect((await new Browser(target).get('/v1/me/access')).status).toBe(401);

    const mod = await newModerator();
    expect((await mod.b.get('/v1/me/access')).body.moderation).toEqual([
      { slug: 'cidade-claims', name: 'Cidade Claims' },
    ]);
    const foreign = await newModerator(otherCityId, 'Moderadora Fora');
    expect((await foreign.b.get('/v1/me/access')).body.moderation).toEqual([
      { slug: 'outra-claims', name: 'Outra Claims' },
    ]);
    const global = await newModerator(null, 'Moderadora Geral');
    expect(
      (await global.b.get('/v1/me/access')).body.moderation
        .map((c: { slug: string }) => c.slug)
        .sort(),
    ).toEqual(['cidade-claims', 'outra-claims']);

    const biz = await newBusiness('acesso');
    const owner = await signUp(target);
    await sql(
      `INSERT INTO mc.memberships (user_id, role, city_id, business_id) VALUES ($1, 'proprietario', $2, $3)`,
      [owner.userId, cityId, biz.id],
    );
    expect((await owner.b.get('/v1/me/access')).body).toEqual({
      moderation: [],
      businesses: [
        { city: 'cidade-claims', slug: biz.slug, name: expect.stringContaining('Empresa') },
      ],
    });
  });
});

describe('listas e detalhe', () => {
  it('"meus pedidos" mostra os meus, sem e-mail; o detalhe traz as evidências (só metadados) e some para estranhos', async () => {
    const biz = await newBusiness('listas');
    const { b } = await signUp(target);
    const claim = (await b.post(claimUrl(biz.slug), { relationship: 'representante_legal' })).body
      .id as string;
    await upload(b, claim, PDF);
    const mine = await b.get('/v1/me/claims');
    expect(mine.status).toBe(200);
    expect(mine.body.items).toHaveLength(1);
    expect(mine.body.items[0]).toMatchObject({
      id: claim,
      status: 'pendente',
      relationship: 'representante_legal',
      evidenceCount: 1,
      business: { slug: biz.slug, city: 'cidade-claims' },
    });
    expect(JSON.stringify(mine.body)).not.toMatch(/requester|@exemplo/);
    const detail = await b.get(`/v1/claims/${claim}`);
    expect(detail.body.evidence).toEqual([
      {
        id: expect.any(String),
        filename: 'contrato.pdf',
        contentType: 'application/pdf',
        sizeBytes: PDF.length,
        createdAt: expect.any(String),
      },
    ]);
    expect(JSON.stringify(detail.body)).not.toContain('data');
    expect((await (await signUp(target)).b.get(`/v1/claims/${claim}`)).status).toBe(404);
    expect((await new Browser(target).get('/v1/me/claims')).status).toBe(401);
  });

  it('a fila da cidade é só da moderação da cidade; paginação por cursor; solicitante visível só para ela', async () => {
    const mod = await newModerator();
    for (let i = 0; i < 4; i++) {
      const biz = await newBusiness(`fila${i}`);
      await (await signUp(target)).b.post(claimUrl(biz.slug), { relationship: 'proprietario' });
    }
    const seen: string[] = [];
    let cursor: string | null = null;
    for (let guard = 0; guard < 30; guard++) {
      const page: Awaited<ReturnType<Browser['get']>> = await mod.b.get(
        `/v1/cities/cidade-claims/claims?limit=3${cursor ? `&cursor=${cursor}` : ''}`,
      );
      expect(page.status).toBe(200);
      for (const item of page.body.items) {
        expect(item.status).toBe('pendente');
        expect(item.requester.email).toMatch(/@exemplo\.test$/);
        seen.push(item.id);
      }
      cursor = page.body.nextCursor;
      if (!cursor) break;
    }
    expect(seen.length).toBeGreaterThanOrEqual(4);
    expect(new Set(seen).size).toBe(seen.length);

    const plain = await signUp(target);
    // Quem não modera recebe 404 (não revela se a cidade existe; mesmo padrão das filas de revisão — 0022).
    expect((await plain.b.get('/v1/cities/cidade-claims/claims')).status).toBe(404);
    const foreign = await newModerator(otherCityId, 'Fora');
    // Moderador de OUTRA cidade também não enxerga esta (404, nunca a lista).
    expect((await foreign.b.get('/v1/cities/cidade-claims/claims')).status).toBe(404);
    expect((await mod.b.get('/v1/cities/cidade-claims/claims?cursor=lixo')).status).toBe(400);
    expect((await mod.b.get('/v1/cities/cidade-claims/claims?status=inventado')).status).toBe(400);
    expect((await mod.b.get('/v1/cities/cidade-fantasma/claims')).status).toBe(404);
  });
});

describe('decisão', () => {
  it('APROVAR: exige CSRF, poder na cidade e evidência; vira "verificado" no perfil público e o solicitante vira dono', async () => {
    const biz = await newBusiness('aprovar');
    const owner = await signUp(target, 'Dona da Padaria');
    const claim = (await owner.b.post(claimUrl(biz.slug), { relationship: 'proprietario' })).body
      .id as string;
    const mod = await newModerator();
    const decision = (b: Browser, body: unknown) => b.post(`/v1/claims/${claim}/decision`, body);

    const noEvidence = await decision(mod.b, { decision: 'aprovar' });
    expect(noEvidence.status).toBe(422);
    expect(noEvidence.body.error.code).toBe('claim_sem_evidencia');
    await upload(owner.b, claim, PDF);

    const csrf = mod.b.csrf;
    mod.b.csrf = '';
    expect((await decision(mod.b, { decision: 'aprovar' })).status).toBe(403); // sem CSRF
    mod.b.csrf = csrf;
    expect((await decision(owner.b, { decision: 'aprovar' })).body.error.code).toBe(
      'claim_sem_permissao',
    ); // o dono não se aprova
    const foreign = await newModerator(otherCityId, 'Fora 2');
    expect((await decision(foreign.b, { decision: 'aprovar' })).status).toBe(403); // moderação de outra cidade
    expect((await decision(mod.b, { decision: 'talvez' })).status).toBe(400);

    expect(
      (await decision(mod.b, { decision: 'aprovar', reason: 'Contrato social conferido.' })).status,
    ).toBe(204);
    const profile = await new Browser(target).get(
      `/v1/cities/cidade-claims/businesses/${biz.slug}`,
    );
    expect(profile.body.claim).toBe('verificado');
    const mine = await owner.b.get('/v1/me/claims');
    expect(mine.body.items[0]).toMatchObject({
      status: 'aprovada',
      decisionReason: 'Contrato social conferido.',
    });
    const member = await sql(
      `SELECT role::text r, granted_by FROM mc.memberships WHERE user_id = $1 AND business_id = $2`,
      [owner.userId, biz.id],
    );
    expect(member).toEqual([
      {
        r: 'proprietario',
        granted_by: (await sql('SELECT id FROM mc.users WHERE email = $1', [mod.email]))[0]!.id,
      },
    ]);
    expect((await decision(mod.b, { decision: 'aprovar' })).body.error.code).toBe(
      'claim_ja_decidido',
    );
    expect((await upload(owner.b, claim, PDF)).status).toBe(404); // pedido decidido não recebe mais anexo
  });

  it('REJEITAR: o motivo é obrigatório e aparece para o solicitante; o perfil continua sem selo', async () => {
    const biz = await newBusiness('rejeitar');
    const asker = await signUp(target);
    const claim = (await asker.b.post(claimUrl(biz.slug), { relationship: 'socio' })).body
      .id as string;
    const mod = await newModerator();
    expect(
      (await mod.b.post(`/v1/claims/${claim}/decision`, { decision: 'rejeitar' })).body.error.code,
    ).toBe('claim_motivo_obrigatorio');
    expect(
      (
        await mod.b.post(`/v1/claims/${claim}/decision`, {
          decision: 'rejeitar',
          reason: 'Os documentos não comprovam o vínculo.',
        })
      ).status,
    ).toBe(204);
    const mine = await asker.b.get('/v1/me/claims');
    expect(mine.body.items[0]).toMatchObject({
      status: 'rejeitada',
      decisionReason: 'Os documentos não comprovam o vínculo.',
    });
    expect(
      (await new Browser(target).get(`/v1/cities/cidade-claims/businesses/${biz.slug}`)).body.claim,
    ).toBe('nao_reivindicado');
    const retry = await asker.b.post(claimUrl(biz.slug), { relationship: 'socio' });
    expect(retry.status).toBe(201); // pode pedir de novo, com provas melhores
  });

  it('CANCELAR: só o solicitante, sem CSRF não vale, e a evidência some', async () => {
    const biz = await newBusiness('cancelar');
    const asker = await signUp(target);
    const claim = (await asker.b.post(claimUrl(biz.slug), { relationship: 'proprietario' })).body
      .id as string;
    await upload(asker.b, claim, PDF);
    const mod = await newModerator();
    expect((await mod.b.post(`/v1/claims/${claim}/cancel`)).status).toBe(404); // moderação não cancela o pedido de outro
    const csrf = asker.b.csrf;
    asker.b.csrf = '';
    expect((await asker.b.post(`/v1/claims/${claim}/cancel`)).status).toBe(403);
    asker.b.csrf = csrf;
    expect((await asker.b.post(`/v1/claims/${claim}/cancel`)).status).toBe(204);
    expect(
      (await sql('SELECT count(*)::int n FROM mc.claim_evidence WHERE claim_id = $1', [claim]))[0]!
        .n,
    ).toBe(0);
    expect((await asker.b.post(`/v1/claims/${claim}/cancel`)).status).toBe(404);
  });

  it('limites viram 429 com mensagem clara; perfil já verificado vira 409', async () => {
    const busy = await newBusiness('concorrida');
    for (let i = 0; i < 3; i++)
      expect(
        (await (await signUp(target)).b.post(claimUrl(busy.slug), { relationship: 'proprietario' }))
          .status,
      ).toBe(201);
    const late = await (
      await signUp(target)
    ).b.post(claimUrl(busy.slug), { relationship: 'proprietario' });
    expect(late.status).toBe(429);
    expect(late.body.error.code).toBe('claim_limite_empresa');
    expect(late.body.error.message).toMatch(/3 pedidos/);

    const taken = await newBusiness('ja-tem-dono');
    await sql(`UPDATE mc.businesses SET claim_status = 'reivindicacao_pendente' WHERE id = $1`, [
      taken.id,
    ]);
    await sql(`UPDATE mc.businesses SET claim_status = 'verificado' WHERE id = $1`, [taken.id]);
    const res = await (
      await signUp(target)
    ).b.post(claimUrl(taken.slug), { relationship: 'proprietario' });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('claim_ja_reivindicada');
  });

  it('a auditoria registra pedido e decisão sem o texto livre nem o nome do arquivo', async () => {
    const biz = await newBusiness('auditoria');
    const asker = await signUp(target);
    const claim = (
      await asker.b.post(claimUrl(biz.slug), {
        relationship: 'proprietario',
        message: 'texto-livre-secreto-123',
      })
    ).body.id as string;
    await upload(asker.b, claim, PDF, 'application/pdf', 'rg-da-maria-silva.pdf');
    const logs = JSON.stringify(
      await sql(
        `SELECT action, object_type, metadata FROM mc.audit_logs WHERE (object_type = 'claims' AND object_id = $1) OR (object_type = 'claim_evidence' AND metadata::text LIKE $2)`,
        [claim, `%${claim}%`],
      ),
    );
    expect(logs).toContain('claims');
    expect(logs).toContain('claim_evidence');
    expect(logs).not.toMatch(/texto-livre-secreto|rg-da-maria|exemplo\.test/);
  });
});
