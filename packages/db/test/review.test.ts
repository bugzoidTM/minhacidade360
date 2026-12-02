/* eslint-disable @typescript-eslint/no-explicit-any -- respostas JSON de teste sem esquema */
/**
 * REVISÃO DE CANDIDATOS, DUPLICIDADES E DADOS CADASTRAIS (migração 0016, F1-06c).
 * Cada regra é provada no BANCO, com o papel de runtime e a identidade da sessão (como a API faz).
 * Cada bloco usa uma cidade própria: a detecção de duplicidade olha a cidade inteira.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runInSession, type SqlExecutor } from '../src';
import { createTestDb, type TestDb } from '../src/testing';
import { buildWorld, type World } from './fixtures';

let t: TestDb;
let w: World;

const as = <T>(userId: string | null, fn: (tx: SqlExecutor) => Promise<T>) =>
  runInSession(t.db, { userId, mfa: false }, fn, { commit: true });
const owner = async (sql: string, params: unknown[] = []) =>
  (await t.db.query<Record<string, any>>(sql, params)).rows;

const SQUARE = {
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
};

let seq = 0;
async function newUser(label: string): Promise<string> {
  return (
    await owner(`INSERT INTO mc.users (email, display_name) VALUES ($1, $2) RETURNING id`, [
      `${label}-${++seq}@exemplo.test`,
      label,
    ])
  )[0]!.id;
}

interface City {
  id: string;
  mod: string;
}
async function newCity(label: string, status: 'publica' | 'preparacao' = 'publica'): Promise<City> {
  const n = ++seq;
  const id = (
    await owner(
      `INSERT INTO mc.cities (ibge_code, uf, slug, name, timezone, boundary, status)
       VALUES ($1, 'BA', $2, $3, 'America/Bahia', ST_Multi(ST_SetSRID(ST_GeomFromGeoJSON($4), 4326)), $5::mc.city_status)
       RETURNING id`,
      [
        `29${String(80000 + n)}`,
        `rev-${label}-${n}`,
        `Cidade ${label} (teste)`,
        JSON.stringify(SQUARE),
        status,
      ],
    )
  )[0]!.id as string;
  const mod = await newUser(`mod-${label}`);
  await owner(`INSERT INTO mc.memberships (user_id, role, city_id) VALUES ($1, 'moderador', $2)`, [
    mod,
    id,
  ]);
  return { id, mod };
}

interface BizOpts {
  cnpj?: string | null;
  category?: string | null;
  street?: string | null;
  number?: string | null;
  cep?: string | null;
  hood?: string | null;
  point?: [lng: number, lat: number];
  phones?: string[];
  publicPhones?: boolean;
  flags?: string[];
  publish?: boolean;
  addressPublic?: boolean;
}
async function newBiz(city: string, name: string, o: BizOpts = {}): Promise<string> {
  const n = ++seq;
  const id = (
    await owner(
      `INSERT INTO mc.businesses (city_id, cnpj, name, slug, status, source, import_flags)
       VALUES ($1, $2, $3, $4, 'importado', 'sintetico', $5::text[]) RETURNING id`,
      [city, o.cnpj ?? null, name, `rev-${n}`, o.flags ?? []],
    )
  )[0]!.id as string;
  if (o.category !== null) {
    await owner(
      `INSERT INTO mc.business_categories (business_id, city_id, category_id, is_primary)
       SELECT $1, $2, id, true FROM mc.categories WHERE slug = $3`,
      [id, city, o.category ?? 'alimentacao'],
    );
  }
  const hasAddress = o.street !== undefined || o.cep !== undefined || o.hood !== undefined;
  if (hasAddress || o.point) {
    await owner(
      `INSERT INTO mc.business_locations
         (business_id, city_id, street, number, neighborhood, postal_code, geog, precision, source, visibility)
       VALUES ($1, $2, $3, $4, $5, $6,
               CASE WHEN $7::float8 IS NULL THEN NULL ELSE ST_SetSRID(ST_MakePoint($7, $8), 4326)::geography END,
               CASE WHEN $7::float8 IS NULL THEN 'desconhecida' ELSE 'exata' END::mc.location_precision,
               'sintetico', $9::mc.visibility)`,
      [
        id,
        city,
        o.street ?? null,
        o.number ?? null,
        o.hood ?? null,
        o.cep ?? null,
        o.point?.[0] ?? null,
        o.point?.[1] ?? null,
        o.addressPublic ? 'publica' : 'privada',
      ],
    );
  }
  for (const p of o.phones ?? []) {
    await owner(
      `INSERT INTO mc.business_contacts (business_id, city_id, channel, value, visibility, source)
       VALUES ($1, $2, 'telefone', $3, $4::mc.visibility, 'sintetico')`,
      [id, city, p, o.publicPhones === false ? 'privada' : 'publica'],
    );
  }
  if (o.publish) {
    await owner(`UPDATE mc.businesses SET status = 'em_revisao' WHERE id = $1`, [id]);
    await owner(`UPDATE mc.businesses SET status = 'publicado' WHERE id = $1`, [id]);
  }
  return id;
}

const list = (
  u: string | null,
  city: string,
  filter = 'revisar',
  x: { category?: string; q?: string; limit?: number; afterAt?: string; afterId?: string } = {},
) =>
  as(
    u,
    async (tx) =>
      (
        await tx.query<Record<string, any>>(
          'SELECT * FROM mc.candidate_list($1, $2, $3, $4, $5, $6::timestamptz, $7::uuid)',
          [
            city,
            filter,
            x.category ?? null,
            x.q ?? null,
            x.limit ?? 100,
            x.afterAt ?? null,
            x.afterId ?? null,
          ],
        )
      ).rows,
  );
const decide = (
  u: string | null,
  business: string,
  decision: string,
  publishAddress: boolean | null,
  reason: string | null = null,
  suppression: string | null = null,
) =>
  as(
    u,
    async (tx) =>
      (
        await tx.query<{ s: string }>('SELECT mc.candidate_decide($1, $2, $3, $4, $5) AS s', [
          business,
          decision,
          publishAddress,
          reason,
          suppression,
        ])
      ).rows[0]!.s,
  );
const statusOf = async (id: string) =>
  (
    await owner(
      'SELECT status::text s, approved_at, approved_by FROM mc.businesses WHERE id = $1',
      [id],
    )
  )[0]!;
const isPublic = (id: string) =>
  runInSession(
    t.db,
    { userId: null },
    async (tx) =>
      (await tx.query('SELECT 1 FROM mc.v_public_businesses WHERE id = $1', [id])).rows.length ===
      1,
  );
const history = (business: string) =>
  owner(
    `SELECT kind, field, actor_role, old_value, new_value, reason FROM mc.business_history WHERE business_id = $1 ORDER BY id`,
    [business],
  );

beforeAll(async () => {
  t = await createTestDb();
  w = await buildWorld(t.db);
}, 180_000);
afterAll(async () => t.close());

// =====================================================================================================
describe('fila de revisão de candidatos', () => {
  let open: City;
  let prep: City;
  beforeAll(async () => {
    open = await newCity('aberta');
    prep = await newCity('preparo', 'preparacao');
  });

  it('a moderação vê o candidato com os sinais para decidir; quem não modera a cidade, não', async () => {
    const b = await newBiz(open.id, 'Padaria Sinal', {
      street: 'Rua das Flores',
      number: '10',
      cep: '45900000',
      hood: 'Centro',
      flags: ['filial', 'sem_cep'],
      phones: ['73 3000-1111'],
      publicPhones: false,
    });
    const rows = await list(open.mod, open.id);
    const row = rows.find((r) => r.id === b)!;
    expect(row).toMatchObject({
      status: 'importado',
      category_slug: 'alimentacao',
      street: 'Rua das Flores',
      address_visibility: 'privada',
      has_pin: false,
      public_contacts: 0,
      private_contacts: 1,
      open_duplicates: 0,
      suppressed: false,
    });
    expect(row.import_flags).toEqual(['filial', 'sem_cep']);

    await expect(list(w.users.consumer, open.id)).rejects.toThrow('revisao:sem_permissao');
    await expect(list(prep.mod, open.id)).rejects.toThrow('revisao:sem_permissao');
    await expect(list(null, open.id)).rejects.toThrow('revisao:nao_autenticado');
    await expect(list(open.mod, open.id, 'tudo')).rejects.toThrow('revisao:consulta_invalida');
  });

  it('aprovar em cidade aberta PUBLICA na hora, decide o endereço e fica no histórico e na trilha', async () => {
    const b = await newBiz(open.id, 'Mercado Aprovado', { street: 'Av. Brasil', number: '200' });
    expect(await isPublic(b)).toBe(false);
    expect(await decide(open.mod, b, 'aprovar', true, 'Conferido na fachada.')).toBe('publicado');
    const s = await statusOf(b);
    expect(s.s).toBe('publicado');
    expect(s.approved_by).toBe(open.mod);
    expect(await isPublic(b)).toBe(true);
    const loc = await runInSession(
      t.db,
      { userId: null },
      async (tx) =>
        (await tx.query('SELECT street FROM mc.v_public_locations WHERE business_id = $1', [b]))
          .rows,
    );
    expect(loc).toEqual([{ street: 'Av. Brasil' }]);
    expect(await history(b)).toEqual([
      {
        kind: 'publicacao',
        field: null,
        actor_role: 'moderacao',
        old_value: null,
        new_value: { endereco_publico: true },
        reason: 'Conferido na fachada.',
      },
    ]);
    const audit = await owner(
      `SELECT metadata FROM mc.audit_logs WHERE action = 'candidato_aprovado' AND object_id = $1`,
      [b],
    );
    expect(audit[0]!.metadata).toEqual({ publicado: true, endereco_publico: true });
    // Publicado não é mais candidato.
    await expect(decide(open.mod, b, 'arquivar', null, 'tentando de novo')).rejects.toThrow(
      'revisao:nao_candidato',
    );
  });

  it('aprovar sem publicar o endereço mantém o endereço privado (precisa de contato público)', async () => {
    const b = await newBiz(open.id, 'Loja Só Telefone', {
      street: 'Rua Escondida',
      phones: ['73 3000-2222'],
    });
    expect(await decide(open.mod, b, 'aprovar', false)).toBe('publicado');
    const loc = await owner(
      'SELECT visibility::text v FROM mc.business_locations WHERE business_id = $1',
      [b],
    );
    expect(loc[0]!.v).toBe('privada');
    expect(await isPublic(b)).toBe(true);
  });

  it('em cidade que não abriu, aprovar deixa "aprovado, aguardando a cidade" (nada público)', async () => {
    const b = await newBiz(prep.id, 'Farmácia Aguardando', { street: 'Rua 1', number: '1' });
    expect(await decide(prep.mod, b, 'aprovar', true)).toBe('em_revisao');
    const s = await statusOf(b);
    expect(s.s).toBe('em_revisao');
    expect(s.approved_at).not.toBeNull();
    expect(await isPublic(b)).toBe(false);
    expect((await list(prep.mod, prep.id, 'aprovados')).map((r) => r.id)).toContain(b);
    expect((await list(prep.mod, prep.id, 'revisar')).map((r) => r.id)).not.toContain(b);
    expect((await history(b))[0]!.kind).toBe('aprovacao');
    await expect(decide(prep.mod, b, 'aprovar', true)).rejects.toThrow('revisao:ja_aprovado');
  });

  it('não vai ao ar perfil vazio, sem categoria, suprimido ou sem decisão sobre o endereço', async () => {
    const empty = await newBiz(open.id, 'Sem Nada');
    await expect(decide(open.mod, empty, 'aprovar', false)).rejects.toThrow('revisao:sem_conteudo');
    await expect(decide(open.mod, empty, 'aprovar', true)).rejects.toThrow('revisao:sem_endereco');
    await expect(decide(open.mod, empty, 'aprovar', null)).rejects.toThrow(
      'revisao:endereco_indefinido',
    );
    const noCat = await newBiz(open.id, 'Sem Categoria', { category: null, street: 'Rua 2' });
    await expect(decide(open.mod, noCat, 'aprovar', true)).rejects.toThrow('revisao:sem_categoria');
    const sup = await newBiz(open.id, 'Suprimida Antes', { street: 'Rua 3' });
    await owner(`INSERT INTO mc.suppressions (business_id, reason_code) VALUES ($1, 'outro')`, [
      sup,
    ]);
    await expect(decide(open.mod, sup, 'aprovar', true)).rejects.toThrow('revisao:suprimida');
    expect((await statusOf(empty)).s).toBe('importado');
  });

  it('possível pessoa física: tornar o endereço público exige explicar o que foi conferido', async () => {
    const b = await newBiz(open.id, 'Maria Doces', {
      street: 'Rua da Casa',
      number: '5',
      flags: ['possivel_pessoa_fisica'],
    });
    await expect(decide(open.mod, b, 'aprovar', true)).rejects.toThrow(
      'revisao:justificar_endereco',
    );
    await expect(decide(open.mod, b, 'aprovar', true, 'curto')).rejects.toThrow(
      'revisao:justificar_endereco',
    );
    expect(
      await decide(open.mod, b, 'aprovar', true, 'Ponto comercial com placa, visitado em 28/11.'),
    ).toBe('publicado');
  });

  it('arquivar e suprimir exigem motivo; suprimir impede a volta pela importação', async () => {
    const a = await newBiz(open.id, 'Arquivar Esta', { street: 'Rua 4' });
    await expect(decide(open.mod, a, 'arquivar', null, 'curto')).rejects.toThrow(
      'revisao:motivo_obrigatorio',
    );
    expect(await decide(open.mod, a, 'arquivar', null, 'Empresa fechou há anos.')).toBe(
      'arquivado',
    );
    expect((await history(a))[0]).toMatchObject({ kind: 'arquivamento', new_value: null });
    expect(await owner('SELECT 1 FROM mc.suppressions WHERE business_id = $1', [a])).toHaveLength(
      0,
    );

    const s = await newBiz(open.id, 'Suprimir Esta', { cnpj: 'ZZREV0000001AA', street: 'Rua 5' });
    await expect(
      decide(open.mod, s, 'suprimir', null, 'Endereço residencial.', 'x'),
    ).rejects.toThrow('revisao:supressao_invalida');
    expect(
      await decide(open.mod, s, 'suprimir', null, 'Endereço é residência.', 'residencial'),
    ).toBe('arquivado');
    const sup = await owner(
      'SELECT cnpj, reason_code, decided_by FROM mc.suppressions WHERE business_id = $1',
      [s],
    );
    expect(sup).toEqual([
      { cnpj: 'ZZREV0000001AA', reason_code: 'residencial', decided_by: open.mod },
    ]);
    expect((await history(s))[0]!.new_value).toEqual({ supressao: 'residencial' });
    await expect(decide(open.mod, s, 'aprovar', true)).rejects.toThrow('revisao:nao_candidato');
    await expect(decide(open.mod, s, 'apagar', null, 'qualquer motivo')).rejects.toThrow(
      'revisao:nao_candidato',
    );
  });

  it('decisão inválida, dono da empresa e moderação de outra cidade são recusados', async () => {
    const b = await newBiz(open.id, 'Recusas', { street: 'Rua 6' });
    await expect(decide(open.mod, b, 'apagar', null, 'qualquer motivo')).rejects.toThrow(
      'revisao:decisao_invalida',
    );
    await expect(decide(prep.mod, b, 'aprovar', true)).rejects.toThrow('revisao:sem_permissao');
    const dono = await newUser('dono-candidato');
    await owner(
      `INSERT INTO mc.memberships (user_id, role, city_id, business_id) VALUES ($1, 'proprietario', $2, $3)`,
      [dono, open.id, b],
    );
    await expect(decide(dono, b, 'aprovar', true)).rejects.toThrow('revisao:sem_permissao');
  });

  it('filtra por categoria e por nome (sem acento) e pagina por cursor sem repetir', async () => {
    const city = await newCity('filtro');
    const ids: string[] = [];
    for (let i = 0; i < 5; i++)
      ids.push(await newBiz(city.id, `Açougue Filtro ${i}`, { street: 'Rua F' }));
    const farm = await newBiz(city.id, 'Drogaria Filtro', {
      category: 'farmacias-e-saude',
      street: 'Rua G',
    });
    expect(
      (await list(city.mod, city.id, 'revisar', { category: 'farmacias-e-saude' })).map(
        (r) => r.id,
      ),
    ).toEqual([farm]);
    expect((await list(city.mod, city.id, 'revisar', { q: 'acougue' })).length).toBe(5);
    expect((await list(city.mod, city.id, 'revisar', { q: '100%' })).length).toBe(0);

    const seen: string[] = [];
    let after: { afterAt?: string; afterId?: string } = {};
    for (let guard = 0; guard < 10; guard++) {
      const page = await list(city.mod, city.id, 'revisar', { limit: 2, ...after });
      if (page.length === 0) break;
      seen.push(...page.map((r) => r.id as string));
      const last = page.at(-1)!;
      after = { afterAt: last.cursor_at, afterId: last.id };
    }
    expect(new Set(seen).size).toBe(6);
    expect(seen).toEqual(expect.arrayContaining([...ids, farm]));

    const counts = await as(
      city.mod,
      async (tx) => (await tx.query('SELECT * FROM mc.candidate_counts($1)', [city.id])).rows[0],
    );
    expect(counts).toEqual({ revisar: 6, aprovados: 0, publicados: 0, duplicidades: 0 });
  });
});

// =====================================================================================================
describe('duplicidades', () => {
  const detect = (city: string) =>
    runInSession(
      t.db,
      { role: 'mc_worker' },
      async (tx) =>
        (await tx.query<{ n: number }>('SELECT mc.duplicates_detect($1) AS n', [city])).rows[0]!.n,
      { commit: true },
    );
  const pairs = (city: string) =>
    owner(
      `SELECT business_a, business_b, score::float8 score, reasons, status FROM mc.duplicate_suspects WHERE city_id = $1`,
      [city],
    );
  const pairOf = async (city: string, x: string, y: string) =>
    (await pairs(city)).find(
      (p) => [p.business_a, p.business_b].sort().join() === [x, y].sort().join(),
    );
  const ddecide = (
    u: string,
    pair: string,
    same: boolean,
    keep: string | null,
    reason: string | null,
  ) =>
    as(u, async (tx) => {
      await tx.query('SELECT mc.duplicate_decide($1, $2, $3, $4)', [pair, same, keep, reason]);
    });
  const dlist = (u: string, city: string, status = 'aberta', after?: [number, string]) =>
    as(
      u,
      async (tx) =>
        (
          await tx.query<Record<string, any>>(
            'SELECT * FROM mc.duplicate_list($1, $2, $3, $4, $5::uuid)',
            [city, status, 100, after?.[0] ?? null, after?.[1] ?? null],
          )
        ).rows,
    );

  it('acha por endereço + nome parecido, telefone e proximidade, com motivos e pontuação', async () => {
    const c = await newCity('dup-sinais');
    const p1 = await newBiz(c.id, 'Padaria Pão Quente', {
      street: 'Rua A',
      number: '100',
      cep: '45900100',
    });
    const p2 = await newBiz(c.id, 'Padaria Pao Quente Ltda', {
      street: 'Rua A',
      number: '100',
      cep: '45900100',
    });
    const t1 = await newBiz(c.id, 'Oficina do Zé', { phones: ['(73) 99999-0001'] });
    const t2 = await newBiz(c.id, 'Auto Center Tranquilo', { phones: ['73999990001'] });
    const m1 = await newBiz(c.id, 'Sorveteria Gelada', { point: [-39.5, -17.0] });
    const m2 = await newBiz(c.id, 'Sorveteria Gelada Centro', { point: [-39.5005, -17.0] });
    // Galeria: mesmo endereço, nomes sem nada em comum — NÃO é suspeita.
    const g1 = await newBiz(c.id, 'Ótica Visão', {
      street: 'Rua A',
      number: '100',
      cep: '45900100',
    });
    // Longe e nome igual a outro de longe: NÃO é suspeita (sem bloco em comum).
    await newBiz(c.id, 'Sorveteria Gelada', { point: [-39.45, -16.95] });

    expect(await detect(c.id)).toBeGreaterThanOrEqual(3);
    const addr = await pairOf(c.id, p1, p2);
    expect(addr?.reasons).toEqual(['mesmo_endereco', 'nome_parecido']);
    expect(addr!.score).toBeGreaterThan(0.6);
    const tel = await pairOf(c.id, t1, t2);
    expect(tel?.reasons).toEqual(['mesmo_telefone']);
    expect(tel!.score).toBe(0.5);
    const near = await pairOf(c.id, m1, m2);
    expect(near?.reasons).toEqual(['nome_parecido', 'perto_no_mapa']);
    expect(await pairOf(c.id, p1, g1)).toBeUndefined();
    expect((await pairs(c.id)).length).toBe(3);

    // Reexecutar não duplica nem cria nada novo.
    expect(await detect(c.id)).toBe(0);
    expect((await pairs(c.id)).length).toBe(3);
  });

  it('CNPJs diferentes pesam contra; mesma raiz (filial) aparece como aviso', async () => {
    const c = await newCity('dup-cnpj');
    const a = await newBiz(c.id, 'Mercado Bom Preço', {
      cnpj: 'ZZRAIZ01000101',
      street: 'Rua B',
      number: '1',
      cep: '45900200',
    });
    const b = await newBiz(c.id, 'Mercado Bom Preço', {
      cnpj: 'ZZRAIZ01000202',
      street: 'Rua B',
      number: '1',
      cep: '45900200',
    });
    await detect(c.id);
    const p = await pairOf(c.id, a, b);
    expect(p?.reasons).toEqual(['mesmo_endereco', 'mesmo_nome', 'mesma_raiz_cnpj']);
    expect(p!.score).toBeCloseTo(0.6, 3);
  });

  it('a moderação decide: "distintas" não volta; "mesma empresa" arquiva, suprime e redireciona', async () => {
    const c = await newCity('dup-decide');
    const keep = await newBiz(c.id, 'Lanchonete Sabor', {
      street: 'Rua C',
      number: '9',
      cep: '45900300',
      publish: true,
      addressPublic: true,
    });
    const drop = await newBiz(c.id, 'Lanchonete Sabor Bom', {
      cnpj: 'ZZDUPL01000101',
      street: 'Rua C',
      number: '9',
      cep: '45900300',
    });
    const other = await newBiz(c.id, 'Lanchonete Sabor Bom Demais', {
      street: 'Rua C',
      number: '9',
      cep: '45900300',
    });
    await detect(c.id);
    const queue = await dlist(c.mod, c.id);
    expect(queue.length).toBe(3);
    // Ordenada por pontuação (maior primeiro), com os dois lados para comparar.
    expect(queue.map((q) => Number(q.score))).toEqual(
      [...queue.map((q) => Number(q.score))].sort((x, y) => y - x),
    );
    const side = queue[0]!.side_a;
    expect(Object.keys(side).sort()).toEqual(
      [
        'address',
        'category',
        'claim',
        'cnpj',
        'created_at',
        'has_pin',
        'id',
        'name',
        'phones',
        'responsible',
        'slug',
        'source',
        'status',
      ].sort(),
    );

    const po = (await pairOf(c.id, drop, other))!;
    const poId = (
      await owner(
        'SELECT id FROM mc.duplicate_suspects WHERE business_a = $1 AND business_b = $2',
        [po.business_a, po.business_b],
      )
    )[0]!.id;
    await ddecide(c.mod, poId, false, null, null);
    const pk = (await pairOf(c.id, keep, drop))!;
    const pkId = (
      await owner(
        'SELECT id FROM mc.duplicate_suspects WHERE business_a = $1 AND business_b = $2',
        [pk.business_a, pk.business_b],
      )
    )[0]!.id;

    await expect(ddecide(c.mod, pkId, true, keep, 'curto')).rejects.toThrow(
      'duplicidade:motivo_obrigatorio',
    );
    await expect(ddecide(c.mod, pkId, true, other, 'Mesmo CNPJ e fachada.')).rejects.toThrow(
      'duplicidade:manter_invalido',
    );
    await expect(ddecide(c.mod, pkId, true, drop, 'Mesma fachada e dono.')).rejects.toThrow(
      'duplicidade:manter_publicado',
    );
    const outsider = await newCity('dup-fora');
    await expect(ddecide(outsider.mod, pkId, true, keep, 'Mesma fachada e dono.')).rejects.toThrow(
      'duplicidade:sem_permissao',
    );

    await ddecide(c.mod, pkId, true, keep, 'Mesma fachada; o importado repetiu.');
    expect((await statusOf(drop)).s).toBe('arquivado');
    expect((await statusOf(keep)).s).toBe('publicado');
    expect(
      await owner('SELECT cnpj, reason_code FROM mc.suppressions WHERE business_id = $1', [drop]),
    ).toEqual([{ cnpj: 'ZZDUPL01000101', reason_code: 'duplicidade' }]);
    const dropSlug = (await owner('SELECT slug FROM mc.businesses WHERE id = $1', [drop]))[0]!.slug;
    const keepSlug = (await owner('SELECT slug FROM mc.businesses WHERE id = $1', [keep]))[0]!.slug;
    const redirect = await runInSession(
      t.db,
      { userId: null },
      async (tx) =>
        (
          await tx.query(
            'SELECT old_slug, new_slug FROM mc.v_public_redirects WHERE city_id = $1',
            [c.id],
          )
        ).rows,
    );
    expect(redirect).toEqual([{ old_slug: dropSlug, new_slug: keepSlug }]);
    expect((await history(drop)).at(-1)).toMatchObject({
      kind: 'arquivamento',
      new_value: { duplicata_de: keepSlug },
    });
    expect((await history(keep)).at(-1)).toMatchObject({
      kind: 'duplicidade',
      new_value: { arquivado: dropSlug },
    });
    await expect(ddecide(c.mod, pkId, false, null, null)).rejects.toThrow(
      'duplicidade:ja_decidida',
    );

    // Nada reabre: o par decidido continua decidido e o par com lado arquivado some da fila.
    await detect(c.id);
    expect((await pairOf(c.id, drop, other))!.status).toBe('distintas');
    expect((await pairOf(c.id, keep, drop))!.status).toBe('mesma_empresa');
    const open = await dlist(c.mod, c.id);
    expect(open.map((q) => [q.side_a.id, q.side_b.id].sort().join())).toEqual([
      [keep, other].sort().join(),
    ]);
    expect((await dlist(c.mod, c.id, 'mesma_empresa')).length).toBe(1);
    await expect(dlist(c.mod, c.id, 'todas')).rejects.toThrow('duplicidade:consulta_invalida');
  });

  it('perfil com responsável nunca é o arquivado; o redirecionamento acompanha arquivamentos em cadeia', async () => {
    const c = await newCity('dup-dono');
    const owned = await newBiz(c.id, 'Pizzaria Forno', { phones: ['73 98888-0001'] });
    const plain = await newBiz(c.id, 'Pizzaria Forno a Lenha', { phones: ['73 98888-0001'] });
    const third = await newBiz(c.id, 'Pizzaria do Forno', { phones: ['73 98888-0001'] });
    const dono = await newUser('dono-pizzaria');
    await owner(
      `INSERT INTO mc.memberships (user_id, role, city_id, business_id) VALUES ($1, 'proprietario', $2, $3)`,
      [dono, c.id, owned],
    );
    await detect(c.id);
    const id = async (x: string, y: string) => {
      const p = (await pairOf(c.id, x, y))!;
      return (
        await owner(
          'SELECT id FROM mc.duplicate_suspects WHERE business_a = $1 AND business_b = $2',
          [p.business_a, p.business_b],
        )
      )[0]!.id as string;
    };
    await expect(
      ddecide(c.mod, await id(owned, plain), true, plain, 'O dono pediu o outro.'),
    ).rejects.toThrow('duplicidade:arquivada_tem_dono');
    // third → plain; depois plain → owned: o endereço de third precisa apontar para owned.
    await ddecide(c.mod, await id(plain, third), true, plain, 'Mesmo telefone e nome.');
    await ddecide(c.mod, await id(owned, plain), true, owned, 'O responsável confirmou.');
    const r = await owner(
      `SELECT r.slug, b.slug AS target FROM mc.business_redirects r JOIN mc.businesses b ON b.id = r.business_id WHERE r.city_id = $1 ORDER BY r.slug`,
      [c.id],
    );
    const slugOf = async (x: string) =>
      (await owner('SELECT slug FROM mc.businesses WHERE id = $1', [x]))[0]!.slug;
    const ownedSlug = await slugOf(owned);
    expect(r.map((x) => x.target)).toEqual([ownedSlug, ownedSlug]);
    // Nenhum público: owned é importado, então a view pública não redireciona para ele.
    const pub = await runInSession(
      t.db,
      { userId: null },
      async (tx) =>
        (await tx.query('SELECT 1 FROM mc.v_public_redirects WHERE city_id = $1', [c.id])).rows,
    );
    expect(pub).toEqual([]);
  });

  it('a moderação roda a busca de novo; o papel de runtime não chama a detecção bruta', async () => {
    const c = await newCity('dup-scan');
    await newBiz(c.id, 'Bazar Estrela', { phones: ['73 97777-0001'] });
    await newBiz(c.id, 'Bazar Estrela Azul', { phones: ['73 97777-0001'] });
    const n = await as(
      c.mod,
      async (tx) =>
        (await tx.query<{ n: number }>('SELECT mc.duplicates_scan($1) AS n', [c.id])).rows[0]!.n,
    );
    expect(n).toBe(1);
    await expect(
      as(c.mod, (tx) => tx.query('SELECT mc.duplicates_detect($1)', [c.id])),
    ).rejects.toThrow(/permission denied|permissão negada/);
    await expect(
      as(w.users.consumer, (tx) => tx.query('SELECT mc.duplicates_scan($1)', [c.id])),
    ).rejects.toThrow('duplicidade:sem_permissao');
    const counts = await as(
      c.mod,
      async (tx) => (await tx.query('SELECT * FROM mc.candidate_counts($1)', [c.id])).rows[0],
    );
    expect(counts!.duplicidades).toBe(1);
    const rows = await list(c.mod, c.id);
    expect(rows.every((r) => r.open_duplicates === 1)).toBe(true);
  });
});

// =====================================================================================================
describe('dados cadastrais pela moderação (nome, categoria, endereço, pin)', () => {
  let c: City;
  beforeAll(async () => {
    c = await newCity('cadastro');
  });
  const core = (
    u: string,
    b: string,
    p: {
      name?: string;
      category?: string;
      address?: unknown;
      location?: unknown;
      reason?: string | null;
    },
  ) =>
    as(
      u,
      async (tx) =>
        (
          await tx.query<{ r: string[] }>(
            'SELECT mc.business_core_update($1, $2, $3, $4::jsonb, $5::jsonb, $6) AS r',
            [
              b,
              p.name ?? null,
              p.category ?? null,
              p.address === undefined ? null : JSON.stringify(p.address),
              p.location === undefined ? null : JSON.stringify(p.location),
              p.reason === undefined ? 'Conferido com o responsável.' : p.reason,
            ],
          )
        ).rows[0]!.r,
    );
  const loc = async (b: string) =>
    (
      await owner(
        `SELECT street, number, postal_code, visibility::text v, precision::text p, source,
                round(ST_Y(geog::geometry)::numeric, 4)::float8 lat, round(ST_X(geog::geometry)::numeric, 4)::float8 lng
           FROM mc.business_locations WHERE business_id = $1`,
        [b],
      )
    )[0];

  it('renomeia sem mudar o endereço da página; histórico com antes/depois, trilha só com os campos', async () => {
    const b = await newBiz(c.id, 'Nome Antigo', {
      street: 'Rua N',
      publish: true,
      addressPublic: true,
    });
    const slug = (await owner('SELECT slug FROM mc.businesses WHERE id = $1', [b]))[0]!.slug;
    expect(await core(c.mod, b, { name: '  Nome   Novo  ' })).toEqual(['nome']);
    expect(await owner('SELECT name, slug FROM mc.businesses WHERE id = $1', [b])).toEqual([
      { name: 'Nome Novo', slug },
    ]);
    expect((await history(b)).at(-1)).toMatchObject({
      field: 'nome',
      old_value: 'Nome Antigo',
      new_value: 'Nome Novo',
      reason: 'Conferido com o responsável.',
    });
    const audit = await owner(
      `SELECT metadata FROM mc.audit_logs WHERE action = 'cadastro_editado' AND object_id = $1`,
      [b],
    );
    expect(audit.at(-1)!.metadata).toEqual({ campos: ['nome'] });
    // Mesmo valor: nada muda.
    expect(await core(c.mod, b, { name: 'Nome Novo' })).toEqual([]);
  });

  it('troca a categoria principal (a página pública mostra a nova)', async () => {
    const b = await newBiz(c.id, 'Troca Categoria', {
      street: 'Rua K',
      publish: true,
      addressPublic: true,
    });
    expect(await core(c.mod, b, { category: 'farmacias-e-saude' })).toEqual(['categoria']);
    const pub = await runInSession(
      t.db,
      { userId: null },
      async (tx) =>
        (
          await tx.query(
            `SELECT c.slug FROM mc.v_public_business_categories bc JOIN mc.categories c ON c.id = bc.category_id WHERE bc.business_id = $1`,
            [b],
          )
        ).rows,
    );
    expect(pub).toEqual([{ slug: 'farmacias-e-saude' }]);
    expect((await history(b)).at(-1)).toMatchObject({
      field: 'categoria',
      old_value: 'alimentacao',
      new_value: 'farmacias-e-saude',
    });
    await expect(core(c.mod, b, { category: 'nao-existe' })).rejects.toThrow(
      'perfil:categoria_invalida',
    );
  });

  it('endereço com pin: mudar exige refazer, remover ou confirmar o pin; ponto fora da cidade é recusado', async () => {
    const b = await newBiz(c.id, 'Com Pin', {
      street: 'Rua Velha',
      number: '1',
      cep: '45900400',
      point: [-39.5, -17.0],
    });
    const novo = {
      street: 'Rua Nova',
      number: '22',
      postal_code: '45900-401',
      visibility: 'publica',
    };
    await expect(core(c.mod, b, { address: novo })).rejects.toThrow('perfil:pin_desatualizado');
    expect((await loc(b))!.street).toBe('Rua Velha');
    expect(
      await core(c.mod, b, { address: novo, location: { mode: 'manter', pin_conferido: true } }),
    ).toEqual(['endereco']);
    expect(await loc(b)).toMatchObject({
      street: 'Rua Nova',
      number: '22',
      postal_code: '45900401',
      v: 'publica',
      source: 'manual',
      lat: -17,
    });
    // Mexido por pessoa: sai do automático da importação.
    expect((await statusOf(b)).s).toBe('em_revisao');

    await expect(
      core(c.mod, b, { location: { mode: 'ponto', lat: -10, lng: -39.5 } }),
    ).rejects.toThrow('perfil:fora_da_cidade');
    await expect(
      core(c.mod, b, { location: { mode: 'ponto', lat: 'abc', lng: -39.5 } }),
    ).rejects.toThrow('perfil:coordenada_invalida');
    await expect(
      core(c.mod, b, { location: { mode: 'ponto', lat: -17, lng: -39.5, precision: 'bairro' } }),
    ).rejects.toThrow('perfil:coordenada_invalida');
    await expect(core(c.mod, b, { location: { mode: 'voar' } })).rejects.toThrow(
      'perfil:coordenada_invalida',
    );
    expect(
      await core(c.mod, b, {
        location: { mode: 'ponto', lat: -17.01, lng: -39.51, precision: 'aproximada' },
      }),
    ).toEqual(['localizacao']);
    expect(await loc(b)).toMatchObject({ lat: -17.01, lng: -39.51, p: 'aproximada' });
    expect((await history(b)).at(-1)).toMatchObject({
      field: 'localizacao',
      old_value: { lat: -17, lng: -39.5, precision: 'exata' },
      new_value: { lat: -17.01, lng: -39.51, precision: 'aproximada' },
    });
    expect(await core(c.mod, b, { location: { mode: 'remover' } })).toEqual(['localizacao']);
    expect(await loc(b)).toMatchObject({ lat: null, p: 'desconhecida' });
  });

  it('cria endereço e pin para quem não tinha; valida os campos', async () => {
    const b = await newBiz(c.id, 'Sem Endereço');
    await expect(
      core(c.mod, b, { address: { street: 'Rua X', postal_code: '123', visibility: 'publica' } }),
    ).rejects.toThrow('perfil:endereco_invalido');
    await expect(
      core(c.mod, b, { address: { number: '5', visibility: 'publica' } }),
    ).rejects.toThrow('perfil:endereco_invalido');
    expect(
      await core(c.mod, b, {
        address: {
          street: 'Rua Criada',
          number: '7',
          neighborhood: 'Centro',
          visibility: 'privada',
        },
        location: { mode: 'ponto', lat: -17.0, lng: -39.5 },
      }),
    ).toEqual(['endereco', 'localizacao']);
    expect(await loc(b)).toMatchObject({ street: 'Rua Criada', v: 'privada', p: 'exata' });
    await expect(core(c.mod, b, { name: 'X' })).rejects.toThrow('perfil:nome_invalido');
  });

  it('só a moderação, com motivo; o dono não renomeia nem mexe em endereço/categoria por escrita direta', async () => {
    const b = await newBiz(c.id, 'Do Dono', {
      street: 'Rua D',
      publish: true,
      addressPublic: true,
    });
    const dono = await newUser('dono-cadastro');
    await owner(
      `INSERT INTO mc.memberships (user_id, role, city_id, business_id) VALUES ($1, 'proprietario', $2, $3)`,
      [dono, c.id, b],
    );
    await expect(core(c.mod, b, { name: 'Outro Nome', reason: 'curto' })).rejects.toThrow(
      'perfil:motivo_obrigatorio',
    );
    await expect(core(dono, b, { name: 'Outro Nome' })).rejects.toThrow('perfil:sem_permissao');
    await expect(
      as(dono, (tx) => tx.query(`UPDATE mc.businesses SET name = 'Renomeado' WHERE id = $1`, [b])),
    ).rejects.toThrow(/restrito/);
    // 0026: a conferência em fonte oficial também é só da moderação (o dono não se dá o selo).
    await expect(
      as(dono, (tx) =>
        tx.query(
          `UPDATE mc.businesses SET official_source = 'cnes', official_checked_at = now() WHERE id = $1`,
          [b],
        ),
      ),
    ).rejects.toThrow(/restrito/);
    await expect(
      as(dono, (tx) => tx.query('SELECT mc.business_official_apply($1)', [b])),
    ).rejects.toThrow('revisao:sem_permissao');
    const upd = await as(dono, (tx) =>
      tx.query(
        `UPDATE mc.business_locations SET street = 'Rua Inventada' WHERE business_id = $1 RETURNING 1`,
        [b],
      ),
    );
    expect(upd.rows).toHaveLength(0);
    await expect(
      as(dono, (tx) =>
        tx.query(`DELETE FROM mc.business_categories WHERE business_id = $1 RETURNING 1`, [b]),
      ),
    ).resolves.toMatchObject({ rows: [] });
    // O dono continua lendo o próprio endereço privado.
    const read = await as(dono, (tx) =>
      tx.query('SELECT street FROM mc.business_locations WHERE business_id = $1', [b]),
    );
    expect(read.rows).toEqual([{ street: 'Rua D' }]);
    await owner(`UPDATE mc.businesses SET status = 'arquivado' WHERE id = $1`, [b]);
    await expect(core(c.mod, b, { name: 'Outro Nome' })).rejects.toThrow('perfil:indisponivel');
  });
});

// =====================================================================================================
describe('integridade geral da 0016', () => {
  it('RLS ligada, nenhuma função nova executável por PUBLIC e detecção bruta só do worker', async () => {
    const rls = await owner(
      `SELECT relname, relrowsecurity FROM pg_class WHERE relnamespace = 'mc'::regnamespace AND relname IN ('duplicate_suspects', 'business_redirects')`,
    );
    expect(rls).toHaveLength(2);
    expect(rls.every((r) => r.relrowsecurity)).toBe(true);
    const publicExec = await owner(
      `SELECT p.proname FROM pg_proc p WHERE p.pronamespace = 'mc'::regnamespace
          AND p.proname IN ('candidate_list','candidate_counts','candidate_decide','duplicates_detect','duplicates_scan','duplicate_side','duplicate_list','duplicate_decide','business_core_update')
          AND has_function_privilege('public', p.oid, 'EXECUTE')`,
    );
    expect(publicExec).toEqual([]);
    const grants = await owner(
      `SELECT has_function_privilege('mc_app', 'mc.duplicates_detect(uuid)', 'EXECUTE') app,
              has_function_privilege('mc_worker', 'mc.duplicates_detect(uuid)', 'EXECUTE') worker,
              has_function_privilege('mc_app', 'mc.duplicate_side(uuid)', 'EXECUTE') side`,
    );
    expect(grants[0]).toEqual({ app: false, worker: true, side: false });
  });

  it('visitante não lê suspeitas nem redirecionamentos crus (só a view pública)', async () => {
    const c = await newCity('anonimo');
    await newBiz(c.id, 'Casa Anônima', { phones: ['73 96666-0001'] });
    await newBiz(c.id, 'Casa Anônima Dois', { phones: ['73 96666-0001'] });
    await runInSession(
      t.db,
      { role: 'mc_worker' },
      (tx) => tx.query('SELECT mc.duplicates_detect($1)', [c.id]),
      { commit: true },
    );
    await runInSession(t.db, { userId: null }, async (tx) => {
      expect((await tx.query('SELECT 1 FROM mc.duplicate_suspects')).rows).toEqual([]);
      expect((await tx.query('SELECT 1 FROM mc.business_redirects')).rows).toEqual([]);
    });
    // Sinais do importador e aprovação nunca chegam à superfície pública.
    const cols = await owner(
      `SELECT column_name FROM information_schema.columns WHERE table_schema = 'mc' AND table_name = 'v_public_businesses'`,
    );
    const names = cols.map((r) => r.column_name as string);
    expect(names).not.toContain('import_flags');
    expect(names).not.toContain('approved_by');
  });

  it('migração 0016 desfaz e refaz sem sobrar objeto', async () => {
    const fresh = await createTestDb({ migrate: false });
    try {
      const { loadMigrations, migrateUp, migrateDown } = await import('../src');
      const all = loadMigrations();
      await migrateUp(fresh.db, all);
      await migrateDown(fresh.db, all, {
        steps: all.length - all.findIndex((m) => m.id === '0016'),
      });
      const left = (
        await fresh.db.query<{ n: string }>(
          `SELECT (SELECT count(*) FROM pg_class WHERE relnamespace = 'mc'::regnamespace
                     AND relname IN ('duplicate_suspects', 'business_redirects', 'v_public_redirects'))
                + (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'mc'
                     AND table_name = 'businesses' AND column_name IN ('import_flags', 'approved_at', 'approved_by'))
                + (SELECT count(*) FROM pg_proc WHERE pronamespace = 'mc'::regnamespace
                     AND proname IN ('candidate_list', 'duplicates_detect', 'business_core_update')) AS n`,
        )
      ).rows[0]!.n;
      expect(String(left)).toBe('0');
      await migrateUp(fresh.db, all);
    } finally {
      await fresh.close();
    }
  }, 120_000);
});
