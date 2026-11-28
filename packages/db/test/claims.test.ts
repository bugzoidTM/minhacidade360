/**
 * REIVINDICAÇÃO (migração 0014): ninguém assume um perfil por conhecer o CNPJ. Cada regra é provada no BANCO,
 * com o papel de runtime e a identidade da sessão (como a API faz), nunca como dono do esquema.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runInSession, type SqlExecutor } from '../src';
import { createTestDb, type TestDb } from '../src/testing';
import { buildWorld, type World } from './fixtures';

let t: TestDb;
let w: World;
const bytes = (n = 64) => Buffer.alloc(n, 7);

/** Executa como `userId` (commit real: os passos da história dependem uns dos outros). */
const as = <T>(userId: string | null, fn: (tx: SqlExecutor) => Promise<T>, mfa = false) =>
  runInSession(t.db, { userId, mfa }, fn, { commit: true });
const owner = async (sql: string, params: unknown[] = []) =>
  (await t.db.query<Record<string, any>>(sql, params)).rows; // eslint-disable-line @typescript-eslint/no-explicit-any

const create = (
  u: string | null,
  business: string,
  rel = 'proprietario',
  msg: string | null = null,
) =>
  as(
    u,
    async (tx) =>
      (
        await tx.query<{ id: string }>('SELECT mc.claim_create($1, $2, $3) AS id', [
          business,
          rel,
          msg,
        ])
      ).rows[0]!.id,
  );
const addEvidence = (u: string, claim: string, type = 'application/pdf') =>
  as(u, (tx) =>
    tx.query('SELECT mc.claim_add_evidence($1, $2, $3, $4, $5::bytea)', [
      claim,
      'prova.pdf',
      type,
      64,
      bytes(),
    ]),
  );
const decide = (
  u: string,
  claim: string,
  approve: boolean,
  reason: string | null = null,
  mfa = false,
) => as(u, (tx) => tx.query('SELECT mc.claim_decide($1, $2, $3)', [claim, approve, reason]), mfa);
const cancel = (u: string, claim: string) =>
  as(u, (tx) => tx.query('SELECT mc.claim_cancel($1)', [claim]));
const businessStatus = async (id: string) =>
  (await owner('SELECT claim_status::text s FROM mc.businesses WHERE id = $1', [id]))[0]!
    .s as string;

let seq = 0;
async function newUser(label: string): Promise<string> {
  return (
    await owner(`INSERT INTO mc.users (email, display_name) VALUES ($1, $2) RETURNING id`, [
      `${label}-${++seq}@exemplo.test`,
      label,
    ])
  )[0]!.id;
}
/** Empresa PÚBLICA na cidade vizinha (a única pública do mundo de teste). */
async function newBusiness(label: string): Promise<string> {
  const id = (
    await owner(
      `INSERT INTO mc.businesses (city_id, name, slug, status, source) VALUES ($1, $2, $3, 'importado', 'sintetico') RETURNING id`,
      [w.cities.neighbor, `Empresa ${label}`, `claim-${label}-${++seq}`],
    )
  )[0]!.id as string;
  await owner(
    `INSERT INTO mc.business_categories (business_id, city_id, category_id, is_primary) VALUES ($1, $2, $3, true)`,
    [id, w.cities.neighbor, w.categories.alimentacao],
  );
  await owner(`UPDATE mc.businesses SET status = 'em_revisao' WHERE id = $1`, [id]);
  await owner(`UPDATE mc.businesses SET status = 'publicado' WHERE id = $1`, [id]);
  return id;
}

beforeAll(async () => {
  t = await createTestDb();
  w = await buildWorld(t.db);
}, 180_000);
afterAll(async () => t.close());

describe('pedir a reivindicação', () => {
  it('só quem está autenticado; empresa não pública (ou de cidade em preparação/teste) não aceita pedido', async () => {
    await expect(create(null, w.biz.N1)).rejects.toThrow('claim:nao_autenticado');
    for (const hidden of [w.biz.N2, w.biz.A1, w.biz.T1]) {
      await expect(create(w.users.consumer, hidden)).rejects.toThrow('claim:empresa_indisponivel');
    }
    await expect(create(w.users.consumer, w.biz.N1, 'dono_do_vizinho')).rejects.toThrow(
      'claim:vinculo_invalido',
    );
  });

  it('o pedido nasce pendente e o selo da empresa vira "reivindicação pendente"; a auditoria não guarda o texto livre', async () => {
    expect(await businessStatus(w.biz.N1)).toBe('nao_reivindicado');
    const id = await create(
      w.users.consumer,
      w.biz.N1,
      'socio',
      'Sou sócia desde 2019. Segredo: meu CPF 123.456.789-09',
    );
    expect(await businessStatus(w.biz.N1)).toBe('reivindicacao_pendente');
    const claim = (
      await owner('SELECT status::text s, relationship FROM mc.claims WHERE id = $1', [id])
    )[0]!;
    expect(claim).toEqual({ s: 'pendente', relationship: 'socio' });
    const audit = JSON.stringify(
      await owner(
        `SELECT action, object_type, metadata FROM mc.audit_logs WHERE object_type = 'claims' AND object_id = $1`,
        [id],
      ),
    );
    expect(audit).toContain('insert');
    expect(audit).not.toMatch(/CPF|123\.456|Sou sócia/); // texto livre nunca vai para a trilha
  });

  it('não repete pedido aberto da mesma pessoa para a mesma empresa', async () => {
    await expect(create(w.users.consumer, w.biz.N1)).rejects.toThrow('claim:ja_pendente');
  });

  it('quem já é responsável não pede de novo', async () => {
    const b = await newBusiness('ja-vinculado');
    await owner(
      `INSERT INTO mc.memberships (user_id, role, city_id, business_id) VALUES ($1, 'proprietario', $2, $3)`,
      [w.users.ownerA2, w.cities.neighbor, b],
    );
    await expect(create(w.users.ownerA2, b)).rejects.toThrow('claim:ja_vinculado');
  });

  it('limites: 5 pedidos abertos por pessoa e 3 por empresa', async () => {
    const heavy = await newUser('pedidor');
    for (let i = 0; i < 5; i++) await create(heavy, await newBusiness(`lote${i}`));
    await expect(create(heavy, await newBusiness('lote-extra'))).rejects.toThrow(
      'claim:limite_usuario',
    );

    const busy = await newBusiness('concorrida');
    for (let i = 0; i < 3; i++) await create(await newUser(`rival${i}`), busy);
    await expect(create(await newUser('rival-extra'), busy)).rejects.toThrow(
      'claim:limite_empresa',
    );
  });
});

describe('quem enxerga o quê (RLS)', () => {
  it('o pedido é visível ao solicitante e à moderação DA CIDADE — a de outra cidade, o admin sem 2º fator e estranhos não veem', async () => {
    const seen = async (u: string, mfa = false) =>
      (
        await as(
          u,
          (tx) => tx.query('SELECT id FROM mc.claims WHERE business_id = $1', [w.biz.N1]),
          mfa,
        )
      ).rows.length;
    expect(await seen(w.users.consumer)).toBe(1);
    expect(await seen(w.users.modNeighbor)).toBe(1);
    expect(await seen(w.users.admin, true)).toBe(1);
    expect(await seen(w.users.admin, false)).toBe(0); // administrador sem MFA não tem poder
    expect(await seen(w.users.modTdf)).toBe(0);
    expect(await seen(w.users.ownerA1)).toBe(0);
    expect(await seen(await newUser('estranho'))).toBe(0);
  });

  it('a escrita direta nas tabelas é impossível; o worker nem lê', async () => {
    await expect(
      as(w.users.consumer, (tx) => tx.query(`UPDATE mc.claims SET status = 'aprovada'`)),
    ).rejects.toThrow(/permission denied/);
    await expect(
      as(w.users.consumer, (tx) =>
        tx.query(
          `INSERT INTO mc.claims (business_id, city_id, user_id, relationship) VALUES ($1, $2, $3, 'proprietario')`,
          [w.biz.N1, w.cities.neighbor, w.users.consumer],
        ),
      ),
    ).rejects.toThrow(/permission denied/);
    await expect(
      as(w.users.consumer, (tx) => tx.query('DELETE FROM mc.claim_evidence')),
    ).rejects.toThrow(/permission denied/);
    await expect(
      runInSession(t.db, { role: 'mc_worker' }, (tx) => tx.query('SELECT 1 FROM mc.claims')),
    ).rejects.toThrow(/permission denied/);
  });
});

describe('evidências', () => {
  let claim: string;
  beforeAll(async () => {
    claim = (
      await owner(`SELECT id FROM mc.claims WHERE business_id = $1 AND user_id = $2`, [
        w.biz.N1,
        w.users.consumer,
      ])
    )[0]!.id;
  });

  it('só o solicitante anexa, só a PDF/JPEG/PNG, no máximo 3', async () => {
    await expect(addEvidence(w.users.modNeighbor, claim)).rejects.toThrow('claim:nao_encontrado'); // nem a moderação anexa no lugar do dono
    await expect(addEvidence(w.users.consumer, claim, 'text/html')).rejects.toThrow(
      /check constraint/,
    );
    await addEvidence(w.users.consumer, claim);
    await addEvidence(w.users.consumer, claim, 'image/png');
    await addEvidence(w.users.consumer, claim, 'image/jpeg');
    await expect(addEvidence(w.users.consumer, claim)).rejects.toThrow('claim:limite_evidencias');
    expect(
      (
        await owner('SELECT count(*)::int n FROM mc.claim_evidence WHERE claim_id = $1', [claim])
      )[0]!.n,
    ).toBe(3);
  });

  it('as evidências só aparecem ao solicitante e à moderação da cidade', async () => {
    const count = async (u: string) =>
      (
        await as(u, (tx) =>
          tx.query('SELECT id FROM mc.claim_evidence WHERE claim_id = $1', [claim]),
        )
      ).rows.length;
    expect(await count(w.users.consumer)).toBe(3);
    expect(await count(w.users.modNeighbor)).toBe(3);
    expect(await count(w.users.modTdf)).toBe(0);
    expect(await count(w.users.ownerA1)).toBe(0);
  });

  it('o limite de tamanho do documento é do banco (2 MB)', async () => {
    await expect(
      owner(
        `INSERT INTO mc.claim_evidence (claim_id, city_id, filename, content_type, size_bytes, data) VALUES ($1, $2, 'x.pdf', 'application/pdf', 3000000, $3::bytea)`,
        [claim, w.cities.neighbor, bytes(10)],
      ),
    ).rejects.toThrow(/check constraint/);
  });
});

describe('decisão da moderação', () => {
  it('quem não tem o poder NA CIDADE não decide: moderador de outra cidade, dono, admin sem 2º fator', async () => {
    const claim = (
      await owner(`SELECT id FROM mc.claims WHERE business_id = $1 AND user_id = $2`, [
        w.biz.N1,
        w.users.consumer,
      ])
    )[0]!.id as string;
    await expect(decide(w.users.modTdf, claim, true)).rejects.toThrow('claim:sem_permissao');
    await expect(decide(w.users.consumer, claim, true)).rejects.toThrow('claim:sem_permissao');
    await expect(decide(w.users.ownerA1, claim, true)).rejects.toThrow('claim:sem_permissao');
    await expect(decide(w.users.admin, claim, true, null, false)).rejects.toThrow(
      'claim:sem_permissao',
    );
    await expect(
      decide(w.users.modNeighbor, '00000000-0000-4000-8000-000000000000', true),
    ).rejects.toThrow('claim:nao_encontrado');
  });

  it('o moderador não decide o PRÓPRIO pedido', async () => {
    const b = await newBusiness('moderador-pede');
    const mine = await create(w.users.modNeighbor, b);
    await addEvidence(w.users.modNeighbor, mine);
    await expect(decide(w.users.modNeighbor, mine, true)).rejects.toThrow('claim:proprio_pedido');
    await expect(
      decide(w.users.modNeighbor, mine, false, 'Tentando rejeitar o meu próprio pedido'),
    ).rejects.toThrow('claim:proprio_pedido');
  });

  it('não aprova sem evidência; para rejeitar, o motivo é obrigatório (10+ caracteres)', async () => {
    const b = await newBusiness('sem-prova');
    const noProof = await create(await newUser('sem-prova'), b);
    await expect(decide(w.users.modNeighbor, noProof, true)).rejects.toThrow('claim:sem_evidencia');
    await expect(decide(w.users.modNeighbor, noProof, false)).rejects.toThrow(
      'claim:motivo_obrigatorio',
    );
    await expect(decide(w.users.modNeighbor, noProof, false, 'curto')).rejects.toThrow(
      'claim:motivo_obrigatorio',
    );
    expect(
      (await owner('SELECT status::text s FROM mc.claims WHERE id = $1', [noProof]))[0]!.s,
    ).toBe('pendente');
  });

  it('rejeitar: o motivo fica visível ao solicitante, o selo vira "rejeitado" e ele pode pedir de novo', async () => {
    const b = await newBusiness('rejeitada');
    const userId = await newUser('rejeitado');
    const claim = await create(userId, b);
    await decide(
      w.users.modNeighbor,
      claim,
      false,
      'Os documentos não mostram o vínculo com esta empresa.',
    );
    const mine = (
      await as(userId, (tx) =>
        tx.query<{ status: string; decision_reason: string }>(
          'SELECT status, decision_reason FROM mc.claim_list($1, NULL, NULL, 10, NULL, NULL)',
          ['mine'],
        ),
      )
    ).rows[0]!;
    expect(mine).toEqual({
      status: 'rejeitada',
      decision_reason: 'Os documentos não mostram o vínculo com esta empresa.',
    });
    expect(await businessStatus(b)).toBe('rejeitado');
    await expect(decide(w.users.modNeighbor, claim, true)).rejects.toThrow('claim:ja_decidido');
    const again = await create(userId, b); // a transição rejeitado → pendente é válida
    expect(await businessStatus(b)).toBe('reivindicacao_pendente');
    expect(again).not.toBe(claim);
  });

  it('APROVAR cria o vínculo de proprietário, dá o selo "verificado", encerra os rivais e libera a edição do perfil', async () => {
    const claim = (
      await owner(`SELECT id FROM mc.claims WHERE business_id = $1 AND user_id = $2`, [
        w.biz.N1,
        w.users.consumer,
      ])
    )[0]!.id as string;
    const rival = await create(await newUser('rival-aprovacao'), w.biz.N1);
    const canEdit = (u: string) =>
      as(
        u,
        async (tx) =>
          (
            await tx.query<{ c: boolean }>('SELECT mc.can($1, $2, $3) AS c', [
              'business.edit_profile',
              w.cities.neighbor,
              w.biz.N1,
            ])
          ).rows[0]!.c,
      );
    expect(await canEdit(w.users.consumer)).toBe(false); // ainda não: pedir não dá poder

    await decide(w.users.modNeighbor, claim, true, 'Contrato social conferido.');

    expect(await canEdit(w.users.consumer)).toBe(true);
    expect(await businessStatus(w.biz.N1)).toBe('verificado');
    const membership = (
      await owner(
        `SELECT role::text r, status::text s, granted_by FROM mc.memberships WHERE user_id = $1 AND business_id = $2`,
        [w.users.consumer, w.biz.N1],
      )
    )[0]!;
    expect(membership).toEqual({ r: 'proprietario', s: 'ativo', granted_by: w.users.modNeighbor });
    const rivalRow = (
      await owner('SELECT status::text s, decision_reason r FROM mc.claims WHERE id = $1', [rival])
    )[0]!;
    expect(rivalRow).toEqual({ s: 'rejeitada', r: 'Outro pedido para esta empresa foi aprovado.' });
    await expect(decide(w.users.modNeighbor, claim, true)).rejects.toThrow('claim:ja_decidido');
    // perfil já verificado: novos pedidos são barrados
    await expect(create(await newUser('atrasado'), w.biz.N1)).rejects.toThrow(
      'claim:ja_reivindicada',
    );
    // o dono NÃO enxerga o que é de outra empresa
    const other = (
      await as(w.users.consumer, (tx) =>
        tx.query<{ c: boolean }>('SELECT mc.can($1, $2, $3) AS c', [
          'business.edit_profile',
          w.cities.neighbor,
          w.biz.N2,
        ]),
      )
    ).rows[0]!.c;
    expect(other).toBe(false);
  });

  it('a trilha de auditoria registra a decisão com quem decidiu', async () => {
    const rows = await owner(
      `SELECT action, actor_id, metadata->'status'->>'new' AS novo FROM mc.audit_logs WHERE object_type = 'claims' AND metadata ? 'status' AND metadata->'status'->>'new' = 'aprovada'`,
    );
    expect(rows.length).toBeGreaterThanOrEqual(1);
    expect(rows[0]!.actor_id).toBe(w.users.modNeighbor);
  });
});

describe('cancelar', () => {
  it('o solicitante cancela: o selo volta, as evidências somem e ninguém mais cancela o pedido dele', async () => {
    const b = await newBusiness('cancelada');
    const userId = await newUser('desistente');
    const claim = await create(userId, b);
    await addEvidence(userId, claim);
    await expect(cancel(w.users.modNeighbor, claim)).rejects.toThrow('claim:nao_encontrado');
    await cancel(userId, claim);
    expect(await businessStatus(b)).toBe('nao_reivindicado');
    expect(
      (
        await owner('SELECT count(*)::int n FROM mc.claim_evidence WHERE claim_id = $1', [claim])
      )[0]!.n,
    ).toBe(0);
    expect((await owner('SELECT status::text s FROM mc.claims WHERE id = $1', [claim]))[0]!.s).toBe(
      'cancelada',
    );
    await expect(cancel(userId, claim)).rejects.toThrow('claim:nao_encontrado');
  });

  it('com outro pedido ainda aberto, o selo continua "pendente"', async () => {
    const b = await newBusiness('dois-pedidos');
    const a = await create(await newUser('a'), b);
    const bUser = await newUser('b');
    await create(bUser, b);
    const aOwner = (await owner('SELECT user_id FROM mc.claims WHERE id = $1', [a]))[0]!
      .user_id as string;
    await cancel(aOwner, a);
    expect(await businessStatus(b)).toBe('reivindicacao_pendente');
  });
});

describe('listas', () => {
  it('a fila da moderação traz o solicitante só para quem decide; "meus pedidos" não devolve e-mail; outra cidade é negada', async () => {
    const queue = (u: string, city = w.cities.neighbor) =>
      as(u, (tx) =>
        tx.query<{ requester_email: string | null; status: string }>(
          'SELECT * FROM mc.claim_list($1, $2, $3, 50, NULL, NULL)',
          ['queue', city, 'pendente'],
        ),
      );
    const q = await queue(w.users.modNeighbor);
    expect(q.rows.length).toBeGreaterThan(3);
    expect(
      q.rows.every((r) => r.status === 'pendente' && /@exemplo./.test(r.requester_email ?? '')),
    ).toBe(true);
    await expect(queue(w.users.modTdf)).rejects.toThrow('claim:sem_permissao');
    await expect(queue(w.users.consumer)).rejects.toThrow('claim:sem_permissao');
    const mine = await as(w.users.consumer, (tx) =>
      tx.query<{ requester_email: string | null; business_slug: string }>(
        'SELECT * FROM mc.claim_list($1, NULL, NULL, 50, NULL, NULL)',
        ['mine'],
      ),
    );
    expect(mine.rows.length).toBeGreaterThanOrEqual(1);
    expect(mine.rows.every((r) => r.requester_email === null)).toBe(true);
  });

  it('a paginação por cursor não repete nem perde pedidos', async () => {
    const seen: string[] = [];
    let at: string | null = null;
    let id: string | null = null;
    for (let guard = 0; guard < 30; guard++) {
      const rows = (
        await as(w.users.modNeighbor, (tx) =>
          tx.query<{ id: string; created_at: string }>(
            'SELECT * FROM mc.claim_list($1, $2, NULL, 4, $3::timestamptz, $4::uuid)',
            ['queue', w.cities.neighbor, at, id],
          ),
        )
      ).rows;
      if (rows.length === 0) break;
      seen.push(...rows.map((r) => r.id));
      at = new Date(rows.at(-1)!.created_at).toISOString();
      id = rows.at(-1)!.id;
    }
    const total = (
      await owner('SELECT count(*)::int n FROM mc.claims WHERE city_id = $1', [w.cities.neighbor])
    )[0]!.n;
    expect(new Set(seen).size).toBe(seen.length);
    expect(seen.length).toBe(total);
  });

  it('claim_get: o solicitante vê o seu; estranho não vê; a moderação vê o solicitante', async () => {
    const claim = (
      await owner(`SELECT id FROM mc.claims WHERE business_id = $1 AND user_id = $2`, [
        w.biz.N1,
        w.users.consumer,
      ])
    )[0]!.id as string;
    const get = (u: string) =>
      as(u, (tx) =>
        tx.query<{ requester_email: string | null; is_staff: boolean }>(
          'SELECT * FROM mc.claim_get($1)',
          [claim],
        ),
      );
    const own = (await get(w.users.consumer)).rows[0]!;
    expect(own).toMatchObject({ requester_email: null, is_staff: false });
    expect((await get(await newUser('curioso'))).rows).toHaveLength(0);
    expect((await get(w.users.modTdf)).rows).toHaveLength(0);
    expect((await get(w.users.modNeighbor)).rows[0]).toMatchObject({
      is_staff: true,
      requester_email: expect.stringMatching(/@exemplo./),
    });
  });
});

describe('manutenção', () => {
  it('a limpeza de evidências antigas só roda como dono do esquema e só apaga pedidos DECIDIDOS e antigos', async () => {
    await expect(
      as(w.users.admin, (tx) => tx.query('SELECT mc.claims_purge_evidence(90)'), true),
    ).rejects.toThrow(/permission denied/);
    const claim = (
      await owner(`SELECT id FROM mc.claims WHERE business_id = $1 AND user_id = $2`, [
        w.biz.N1,
        w.users.consumer,
      ])
    )[0]!.id as string;
    const before = (
      await owner('SELECT count(*)::int n FROM mc.claim_evidence WHERE claim_id = $1', [claim])
    )[0]!.n;
    expect(before).toBe(3);
    expect((await owner('SELECT mc.claims_purge_evidence(90) AS n'))[0]!.n).toBe(0); // decidido há instantes: fica
    await owner(`UPDATE mc.claims SET decided_at = now() - interval '91 days' WHERE id = $1`, [
      claim,
    ]);
    expect((await owner('SELECT mc.claims_purge_evidence(90) AS n'))[0]!.n).toBe(3);
    // pedido ainda pendente nunca perde a evidência
    const b = await newBusiness('pendente-antigo');
    const u = await newUser('pendente');
    const open = await create(u, b);
    await addEvidence(u, open);
    await owner(`UPDATE mc.claims SET created_at = now() - interval '400 days' WHERE id = $1`, [
      open,
    ]);
    await owner('SELECT mc.claims_purge_evidence(90)');
    expect(
      (await owner('SELECT count(*)::int n FROM mc.claim_evidence WHERE claim_id = $1', [open]))[0]!
        .n,
    ).toBe(1);
  });
});
