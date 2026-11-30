/* eslint-disable @typescript-eslint/no-explicit-any -- respostas JSON de teste sem esquema */
/**
 * "CADASTRAR MINHA EMPRESA" (migração 0022, F1-08a): o dono pede a inclusão (MEI só entra assim — decisão de 29/11/2026),
 * a moderação decide como um pedido de posse; aprovar já aprova a empresa para publicação, rejeitar/cancelar arquiva.
 * Provado no banco com a identidade da sessão, como a API chama.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runInSession, type SqlExecutor } from '../src';
import { createTestDb, type TestDb } from '../src/testing';
import { buildWorld, syntheticCnpj } from './fixtures';

let t: TestDb;
const as = <T>(userId: string | null, fn: (tx: SqlExecutor) => Promise<T>) =>
  runInSession(t.db, { userId, mfa: false }, fn, { commit: true });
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
async function newCity(status: 'publica' | 'preparacao') {
  const n = ++seq;
  const slug = `inc-${status}-${n}`;
  const id = (
    await owner(
      `INSERT INTO mc.cities (ibge_code, uf, slug, name, timezone, boundary, status)
       VALUES ($1, 'BA', $2, $3, 'America/Bahia', ST_Multi(ST_SetSRID(ST_GeomFromGeoJSON($4), 4326)), $5::mc.city_status)
       RETURNING id`,
      [`29${String(40000 + n)}`, slug, `Cidade Inclusão ${n}`, SQUARE, status],
    )
  )[0]!.id as string;
  const mod = await newUser('mod-inc');
  await owner(`INSERT INTO mc.memberships (user_id, role, city_id) VALUES ($1, 'moderador', $2)`, [
    mod,
    id,
  ]);
  return { id, slug, mod };
}
async function newUser(label: string) {
  return (
    await owner(`INSERT INTO mc.users (email, display_name) VALUES ($1, $2) RETURNING id`, [
      `${label}-${++seq}@exemplo.test`,
      label,
    ])
  )[0]!.id as string;
}
const cnpj = () => syntheticCnpj(700_000 + ++seq);

interface Req {
  city: string;
  name?: string;
  slug?: string;
  cnpj?: string;
  category?: string;
  address?: Record<string, unknown> | null;
  contacts?: { channel: string; value: string }[];
}
const request = (user: string, r: Req) =>
  as(
    user,
    async (tx) =>
      (
        await tx.query<{ r: any }>(
          'SELECT mc.business_request($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8, $9, $10) AS r',
          [
            r.city,
            r.name ?? 'Doces da Ana',
            r.slug ?? 'doces-da-ana',
            r.cnpj ?? cnpj(),
            r.category ?? 'alimentacao',
            r.address === undefined
              ? JSON.stringify({
                  street: 'Rua das Flores',
                  number: '10',
                  postalCode: '45990-000',
                  publish: false,
                })
              : r.address === null
                ? null
                : JSON.stringify(r.address),
            JSON.stringify(r.contacts ?? [{ channel: 'whatsapp', value: '(73) 99999-0000' }]),
            'Bolos e doces por encomenda.',
            'proprietario',
            'Sou MEI desde 2020.',
          ],
        )
      ).rows[0]!.r,
  );
const evidence = (user: string, claim: string) =>
  as(user, (tx) =>
    tx.query('SELECT mc.claim_add_evidence($1, $2, $3, $4, $5::bytea)', [
      claim,
      'ccmei.pdf',
      'application/pdf',
      64,
      Buffer.alloc(64, 7),
    ]),
  );
const decide = (user: string, claim: string, approve: boolean, reason: string | null = null) =>
  as(user, (tx) => tx.query('SELECT mc.claim_decide($1, $2, $3)', [claim, approve, reason]));
const biz = async (slug: string, city: string) =>
  (
    await owner(
      `SELECT id, status::text AS status, claim_status::text AS claim, source, import_flags, approved_at
         FROM mc.businesses WHERE slug = $1 AND city_id = $2`,
      [slug, city],
    )
  )[0]!;

beforeAll(async () => {
  t = await createTestDb();
  await buildWorld(t.db); // categorias, papéis e cidades de base
}, 180_000);
afterAll(async () => t.close());

describe('pedido de inclusão (0022)', () => {
  it('cria a empresa invisível, com os dados do dono, e um pedido de posse do tipo inclusão', async () => {
    const c = await newCity('preparacao');
    const user = await newUser('dona');
    const r = await request(user, { city: c.slug });
    expect(r).toMatchObject({ status: 'criado', business_slug: 'doces-da-ana' });
    const b = await biz('doces-da-ana', c.id);
    expect(b).toMatchObject({
      status: 'em_revisao',
      claim: 'reivindicacao_pendente',
      source: 'comerciante',
      import_flags: ['cadastro_pelo_dono'],
      approved_at: null,
    });
    const loc = await owner(
      `SELECT street, postal_code, visibility::text v FROM mc.business_locations WHERE business_id = $1`,
      [b.id],
    );
    expect(loc).toEqual([{ street: 'Rua das Flores', postal_code: '45990000', v: 'privada' }]);
    const contacts = await owner(
      `SELECT channel::text ch, visibility::text v FROM mc.business_contacts WHERE business_id = $1`,
      [b.id],
    );
    expect(contacts).toEqual([{ ch: 'whatsapp', v: 'publica' }]);
    const claim = await owner(`SELECT kind, status::text s FROM mc.claims WHERE id = $1`, [
      r.claim_id,
    ]);
    expect(claim).toEqual([{ kind: 'inclusao', s: 'pendente' }]);
    // Ninguém de fora vê a empresa nova.
    const pub = await as(
      null,
      async (tx) =>
        (await tx.query('SELECT 1 FROM mc.v_public_businesses WHERE id = $1', [b.id])).rows,
    );
    expect(pub).toEqual([]);
    // Mesmo nome de novo: endereço diferente na URL.
    const r2 = await request(await newUser('outra'), { city: c.slug });
    expect(r2.business_slug).toBe('doces-da-ana-2');
  });

  it('CNPJ de candidato importado vira reivindicação dele; já no ar devolve o perfil', async () => {
    const c = await newCity('publica');
    const doc = cnpj();
    const cand = (
      await owner(
        `INSERT INTO mc.businesses (city_id, cnpj, name, slug, status, source) VALUES ($1, $2, 'Padaria Importada', 'padaria-importada', 'importado', 'receita_federal') RETURNING id`,
        [c.id, doc],
      )
    )[0]!.id as string;
    const user = await newUser('dono-cand');
    const r = await request(user, { city: c.slug, cnpj: doc, name: 'Outro Nome Qualquer' });
    expect(r).toMatchObject({ status: 'reivindicacao', business_slug: 'padaria-importada' });
    const claim = await owner(`SELECT kind, business_id FROM mc.claims WHERE id = $1`, [
      r.claim_id,
    ]);
    expect(claim).toEqual([{ kind: 'posse', business_id: cand }]);
    // O pedido não muda o candidato (o nome informado não vale até a moderação decidir).
    expect(
      await owner(`SELECT name, status::text s FROM mc.businesses WHERE id = $1`, [cand]),
    ).toEqual([{ name: 'Padaria Importada', s: 'importado' }]);
    await expect(request(user, { city: c.slug, cnpj: doc })).rejects.toThrow(
      'inclusao:ja_pendente',
    );

    // No ar: devolve o endereço do perfil (a reivindicação é pela página dele).
    const pubDoc = cnpj();
    await owner(
      `INSERT INTO mc.businesses (city_id, cnpj, name, slug, status, source) VALUES ($1, $2, 'Loja no Ar', 'loja-no-ar', 'importado', 'sintetico')`,
      [c.id, pubDoc],
    );
    await owner(
      `INSERT INTO mc.business_categories (business_id, city_id, category_id, is_primary)
       SELECT b.id, b.city_id, c.id, true FROM mc.businesses b, mc.categories c WHERE b.slug = 'loja-no-ar' AND c.slug = 'alimentacao'`,
    );
    await owner(`UPDATE mc.businesses SET status = 'em_revisao' WHERE slug = 'loja-no-ar'`);
    await owner(`UPDATE mc.businesses SET status = 'publicado' WHERE slug = 'loja-no-ar'`);
    expect(await request(await newUser('x'), { city: c.slug, cnpj: pubDoc })).toEqual({
      status: 'ja_no_guia',
      business_slug: 'loja-no-ar',
    });
  });

  it('recusa: cidade de teste/fechada, CNPJ de outra cidade ou suprimido, nome de falida, sem conteúdo', async () => {
    const c = await newCity('preparacao');
    const u = await newUser('recusa');
    await expect(request(u, { city: 'nao-existe' })).rejects.toThrow(
      'inclusao:cidade_indisponivel',
    );
    const other = await newCity('publica');
    const doc = cnpj();
    await request(await newUser('primeiro'), { city: other.slug, cnpj: doc, slug: 'primeira' });
    await expect(request(u, { city: c.slug, cnpj: doc })).rejects.toThrow('inclusao:outra_cidade');
    const sup = cnpj();
    await owner(
      `INSERT INTO mc.suppressions (cnpj, reason_code) VALUES ($1, 'solicitacao_titular')`,
      [sup],
    );
    await expect(request(u, { city: c.slug, cnpj: sup })).rejects.toThrow(
      'inclusao:fale_com_suporte',
    );
    await expect(
      request(u, { city: c.slug, name: 'Comercio Exemplo Ltda - Massa Falida', slug: 'massa' }),
    ).rejects.toThrow('inclusao:nome_indica_encerramento');
    await expect(
      request(u, { city: c.slug, contacts: [], address: { street: 'Rua A', publish: false } }),
    ).rejects.toThrow('inclusao:sem_conteudo');
    await expect(request(u, { city: c.slug, category: 'inventada' })).rejects.toThrow(
      'inclusao:categoria_invalida',
    );
    await expect(
      request(u, { city: c.slug, address: { postalCode: '123', publish: true } }),
    ).rejects.toThrow('inclusao:endereco_invalido');
    await expect(request(null as unknown as string, { city: c.slug })).rejects.toThrow(
      'inclusao:nao_autenticado',
    );
  });
});

describe('decisão', () => {
  it('cidade em preparação: aprovar dá a posse e deixa a empresa aprovada esperando a abertura', async () => {
    const c = await newCity('preparacao');
    const user = await newUser('aprova-prep');
    const r = await request(user, { city: c.slug, slug: 'aprova-prep' });
    await expect(decide(c.mod, r.claim_id, true)).rejects.toThrow('claim:sem_evidencia');
    await evidence(user, r.claim_id);
    await decide(c.mod, r.claim_id, true);
    const b = await biz('aprova-prep', c.id);
    expect(b.status).toBe('em_revisao');
    expect(b.claim).toBe('verificado');
    expect(b.approved_at).not.toBeNull();
    const m = await owner(
      `SELECT role::text r FROM mc.memberships WHERE user_id = $1 AND business_id = $2 AND status = 'ativo'`,
      [user, b.id],
    );
    expect(m).toEqual([{ r: 'proprietario' }]);
  });

  it('cidade aberta: aprovar publica na hora (perfil verificado e do dono)', async () => {
    const c = await newCity('publica');
    const user = await newUser('aprova-pub');
    const r = await request(user, {
      city: c.slug,
      slug: 'aprova-pub',
      address: { street: 'Av. Central', number: '5', publish: true },
    });
    await evidence(user, r.claim_id);
    await decide(c.mod, r.claim_id, true, 'CCMEI e documento conferidos.');
    const b = await biz('aprova-pub', c.id);
    expect(b).toMatchObject({ status: 'publicado', claim: 'verificado' });
    const pub = await as(
      null,
      async (tx) =>
        (await tx.query('SELECT name FROM mc.v_public_businesses WHERE id = $1', [b.id])).rows,
    );
    expect(pub).toEqual([{ name: 'Doces da Ana' }]);
    const hist = await owner(
      `SELECT kind, new_value FROM mc.business_history WHERE business_id = $1`,
      [b.id],
    );
    expect(hist).toEqual([{ kind: 'publicacao', new_value: { cadastro_pelo_dono: true } }]);
  });

  it('rejeitar ou cancelar arquiva a empresa nova (nada fica pendurado na fila)', async () => {
    const c = await newCity('preparacao');
    const u1 = await newUser('rejeita');
    const r1 = await request(u1, { city: c.slug, slug: 'rejeitada' });
    await decide(c.mod, r1.claim_id, false, 'O documento enviado é de outra empresa.');
    expect((await biz('rejeitada', c.id)).status).toBe('arquivado');

    const u2 = await newUser('cancela');
    const r2 = await request(u2, { city: c.slug, slug: 'cancelada' });
    await as(u2, (tx) => tx.query('SELECT mc.claim_cancel($1)', [r2.claim_id]));
    expect((await biz('cancelada', c.id)).status).toBe('arquivado');
    const hist = await owner(
      `SELECT actor_role, new_value FROM mc.business_history h JOIN mc.businesses b ON b.id = h.business_id
        WHERE b.slug = 'cancelada'`,
    );
    expect(hist).toEqual([
      { actor_role: 'proprietario', new_value: { pedido_de_inclusao: 'cancelado' } },
    ]);
  });

  it('a lista de pedidos diz o tipo e se a empresa está no ar', async () => {
    const c = await newCity('preparacao');
    const user = await newUser('lista');
    await request(user, { city: c.slug, slug: 'na-lista' });
    const mine = await as(
      user,
      async (tx) =>
        (
          await tx.query<{ kind: string; business_public: boolean; business_slug: string }>(
            `SELECT kind, business_public, business_slug FROM mc.claim_list('mine', NULL, NULL, 10, NULL, NULL)`,
          )
        ).rows,
    );
    expect(mine).toEqual([{ kind: 'inclusao', business_public: false, business_slug: 'na-lista' }]);
    const queue = await as(
      c.mod,
      async (tx) =>
        (
          await tx.query<{ kind: string }>(
            `SELECT kind FROM mc.claim_list('queue', $1, 'pendente', 10, NULL, NULL)`,
            [c.id],
          )
        ).rows,
    );
    expect(queue).toEqual([{ kind: 'inclusao' }]);
  });
});

describe('desfazer', () => {
  it('a migração desfaz (volta a 0014) e refaz', async () => {
    const fresh = await createTestDb({ migrate: false });
    try {
      const { loadMigrations, migrateUp, migrateDown } = await import('../src');
      const all = loadMigrations();
      await migrateUp(fresh.db, all);
      await migrateDown(fresh.db, all, {
        steps: all.length - all.findIndex((m) => m.id === '0022'),
      });
      const left = (
        await fresh.db.query<{ n: number }>(
          `SELECT count(*)::int n FROM pg_proc WHERE pronamespace = 'mc'::regnamespace
              AND proname IN ('business_request', 'business_request_close')`,
        )
      ).rows[0]!.n;
      expect(left).toBe(0);
      await migrateUp(fresh.db, all);
    } finally {
      await fresh.close();
    }
  }, 120_000);
});
