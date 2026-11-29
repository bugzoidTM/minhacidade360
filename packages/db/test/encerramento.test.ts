/* eslint-disable @typescript-eslint/no-explicit-any -- respostas JSON de teste sem esquema */
/**
 * EMPRESA FALIDA OU EM LIQUIDAÇÃO FORA DO GUIA (migração 0020; decisão do dono, 29/11/2026) e retirada pelo importador
 * do que a fonte diz não pertencer mais ao guia. Provado no banco, com os papéis de runtime (como a API e o ETL chamam).
 */
import { WINDING_UP_CASES } from '@mc360/domain';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runInSession, type SqlExecutor } from '../src';
import { createTestDb, type TestDb } from '../src/testing';
import { buildWorld, syntheticCnpj, type World } from './fixtures';

let t: TestDb;
let w: World;

const as = <T>(userId: string | null, fn: (tx: SqlExecutor) => Promise<T>, mfa = true) =>
  runInSession(t.db, { userId, mfa }, fn, { commit: true });
const worker = <T>(fn: (tx: SqlExecutor) => Promise<T>) =>
  runInSession(t.db, { role: 'mc_worker' }, fn, { commit: true });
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
async function newCity(
  label: string,
  status: 'publica' | 'preparacao' = 'preparacao',
): Promise<{ id: string; mod: string }> {
  const n = ++seq;
  const id = (
    await owner(
      `INSERT INTO mc.cities (ibge_code, uf, slug, name, timezone, boundary, status)
       VALUES ($1, 'BA', $2, $3, 'America/Bahia', ST_Multi(ST_SetSRID(ST_GeomFromGeoJSON($4), 4326)), $5::mc.city_status)
       RETURNING id`,
      [`29${String(60000 + n)}`, `enc-${label}-${n}`, `Cidade ${label}`, SQUARE, status],
    )
  )[0]!.id as string;
  const mod = (
    await owner(`INSERT INTO mc.users (email, display_name) VALUES ($1, 'mod') RETURNING id`, [
      `mod-enc-${n}@exemplo.test`,
    ])
  )[0]!.id as string;
  await owner(`INSERT INTO mc.memberships (user_id, role, city_id) VALUES ($1, 'moderador', $2)`, [
    mod,
    id,
  ]);
  return { id, mod };
}

/** Candidato importado com categoria e endereço (pronto para aprovar). */
async function candidate(
  city: string,
  name: string,
  o: { cnpj?: string | null; source?: string } = {},
): Promise<string> {
  const id = (
    await owner(
      `INSERT INTO mc.businesses (city_id, cnpj, name, slug, status, source)
       VALUES ($1, $2, $3, $4, 'importado', $5) RETURNING id`,
      [city, o.cnpj ?? null, name, `enc-${++seq}`, o.source ?? 'sintetico'],
    )
  )[0]!.id as string;
  await owner(
    `INSERT INTO mc.business_categories (business_id, city_id, category_id, is_primary)
     SELECT $1, $2, id, true FROM mc.categories WHERE slug = 'alimentacao'`,
    [id, city],
  );
  await owner(
    `INSERT INTO mc.business_locations (business_id, city_id, street, postal_code, precision, source, visibility)
     VALUES ($1, $2, 'Rua do Teste', '45995000', 'desconhecida', 'sintetico', 'privada')`,
    [id, city],
  );
  return id;
}

const approve = (mod: string, id: string) =>
  as(
    mod,
    async (tx) =>
      (
        await tx.query<{ s: string }>('SELECT mc.candidate_decide($1, $2, $3, $4, $5) AS s', [
          id,
          'aprovar',
          true,
          null,
          null,
        ])
      ).rows[0]!.s,
    false,
  );
const rename = (mod: string, id: string, name: string) =>
  as(
    mod,
    (tx) =>
      tx.query('SELECT mc.business_core_update($1, $2, NULL, NULL, NULL, $3)', [
        id,
        name,
        'Nome conferido no cartão CNPJ',
      ]),
    false,
  );
const statusOf = async (id: string) =>
  (await owner('SELECT status::text s FROM mc.businesses WHERE id = $1', [id]))[0]!.s as string;
/** Simula um perfil antigo (de antes da regra) com nome de empresa em encerramento. */
const legacyName = async (id: string, name: string) => {
  await owner('ALTER TABLE mc.businesses DISABLE TRIGGER businesses_winding_up');
  try {
    await owner('UPDATE mc.businesses SET name = $2 WHERE id = $1', [id, name]);
  } finally {
    await owner('ALTER TABLE mc.businesses ENABLE TRIGGER businesses_winding_up');
  }
};

beforeAll(async () => {
  t = await createTestDb();
  w = await buildWorld(t.db);
}, 180_000);
afterAll(async () => t.close());

describe('regra do nome (0020)', () => {
  it('a função do banco dá o mesmo resultado que a regra do domínio para o nome de exibição', async () => {
    for (const [name, display] of WINDING_UP_CASES) {
      const got = (await owner('SELECT mc.name_indicates_winding_up($1) AS v', [name]))[0]!.v;
      expect(got, name).toBe(display);
    }
    expect((await owner('SELECT mc.name_indicates_winding_up(NULL) AS v'))[0]!.v).toBe(false);
  });
});

describe('guarda: aprovar, publicar e renomear', () => {
  it('a moderação não aprova candidato com nome de falida ou em liquidação; nome comum segue aprovando', async () => {
    const c = await newCity('aprova');
    const falida = await candidate(c.id, 'Comercio Exemplo Ltda - Massa Falida');
    await expect(approve(c.mod, falida)).rejects.toThrow('revisao:nome_indica_encerramento');
    expect(await statusOf(falida)).toBe('importado'); // nada mudou (a transação inteira voltou)
    const comum = await candidate(c.id, 'Tudo em Liquidação Calçados'); // promoção, não situação da empresa
    expect(await approve(c.mod, comum)).toBe('em_revisao');
  });

  it('não renomeia para isso um perfil aprovado ou no ar; candidato ainda em revisão pode ser renomeado', async () => {
    const c = await newCity('renomeia');
    const aprovado = await candidate(c.id, 'Mercado Exemplo');
    await approve(c.mod, aprovado);
    await expect(rename(c.mod, aprovado, 'Mercado Exemplo Falido')).rejects.toThrow(
      'revisao:nome_indica_encerramento',
    );
    const emRevisao = await candidate(c.id, 'Outro Mercado');
    await rename(c.mod, emRevisao, 'Outro Mercado (Falido)');
    // ...mas não passa da aprovação
    await expect(approve(c.mod, emRevisao)).rejects.toThrow('revisao:nome_indica_encerramento');
  });

  it('perfil antigo no ar com esse nome sai do ar normalmente, mas não volta', async () => {
    const c = await newCity('antigo', 'publica');
    const id = await candidate(c.id, 'Padaria Exemplo');
    expect(await approve(c.mod, id)).toBe('publicado');
    await legacyName(id, 'Padaria Exemplo Massa Falida');
    await owner(`UPDATE mc.businesses SET status = 'suspenso' WHERE id = $1`, [id]);
    expect(await statusOf(id)).toBe('suspenso');
    await expect(
      owner(`UPDATE mc.businesses SET status = 'publicado' WHERE id = $1`, [id]),
    ).rejects.toThrow('revisao:nome_indica_encerramento');
    await owner(`UPDATE mc.businesses SET status = 'arquivado' WHERE id = $1`, [id]);
    expect(await statusOf(id)).toBe('arquivado');
  });

  it('na abertura da cidade, aprovado antigo com esse nome fica de fora e entra no relatório', async () => {
    const c = await newCity('abre');
    const ok = await candidate(c.id, 'Farmácia Exemplo');
    const velho = await candidate(c.id, 'Loja Exemplo');
    await approve(c.mod, ok);
    await approve(c.mod, velho);
    await legacyName(velho, 'Loja Exemplo Ltda em Liquidação');
    const r = await as(
      w.users.admin,
      async (tx) =>
        (
          await tx.query<{ r: any }>('SELECT mc.city_open($1, $2) AS r', [
            c.id,
            'Abertura do teste da regra de encerramento',
          ])
        ).rows[0]!.r,
    );
    expect(r.publicados).toBe(1);
    expect(r.recusados).toEqual([
      expect.objectContaining({
        name: 'Loja Exemplo Ltda em Liquidação',
        motivo: 'recusado_pela_guarda',
      }),
    ]);
    expect(await statusOf(ok)).toBe('publicado');
    expect(await statusOf(velho)).toBe('em_revisao');
  });
});

describe('retirada pelo importador (import_withdraw)', () => {
  it('arquiva SÓ o candidato importado que ninguém tocou, da mesma cidade e origem, com histórico e auditoria', async () => {
    const c = await newCity('retira');
    const outra = await newCity('retira-outra');
    const cnpj = (n: number) => syntheticCnpj(900_000 + n);
    const intocado = await candidate(c.id, 'Empresa Intocada', { cnpj: cnpj(1) });
    const emRevisao = await candidate(c.id, 'Empresa em Revisão', { cnpj: cnpj(2) });
    await owner(`UPDATE mc.businesses SET status = 'em_revisao' WHERE id = $1`, [emRevisao]);
    const aprovado = await candidate(c.id, 'Empresa Aprovada', { cnpj: cnpj(3) });
    await approve(c.mod, aprovado);
    const reivindicado = await candidate(c.id, 'Empresa com Pedido de Posse', { cnpj: cnpj(4) });
    await owner(`UPDATE mc.businesses SET claim_status = 'reivindicacao_pendente' WHERE id = $1`, [
      reivindicado,
    ]);
    const outraCidade = await candidate(outra.id, 'Empresa de Outra Cidade', { cnpj: cnpj(5) });
    const outraOrigem = await candidate(c.id, 'Empresa Real', {
      cnpj: cnpj(6),
      source: 'receita_federal',
    });

    const n = await worker(
      async (tx) =>
        (
          await tx.query<{ n: number }>('SELECT mc.import_withdraw($1, $2, $3, $4::text[]) AS n', [
            c.id,
            'sintetico',
            'nome_indica_encerramento',
            [1, 2, 3, 4, 5, 6, 7].map(cnpj),
          ])
        ).rows[0]!.n,
    );
    expect(n).toBe(1);
    expect(await statusOf(intocado)).toBe('arquivado');
    expect(await statusOf(emRevisao)).toBe('em_revisao');
    expect(await statusOf(aprovado)).toBe('em_revisao');
    expect(await statusOf(reivindicado)).toBe('importado');
    expect(await statusOf(outraCidade)).toBe('importado');
    expect(await statusOf(outraOrigem)).toBe('importado');

    const hist = await owner(
      `SELECT actor_role, kind, reason, new_value FROM mc.business_history WHERE business_id = $1`,
      [intocado],
    );
    expect(hist).toEqual([
      {
        actor_role: 'importador',
        kind: 'arquivamento',
        reason: 'A importação retirou o candidato: o nome indica empresa falida ou em liquidação.',
        new_value: { retirado_pela_importacao: 'nome_indica_encerramento' },
      },
    ]);
    const audit = await owner(
      `SELECT actor_kind, metadata FROM mc.audit_logs WHERE action = 'importacao_retirou_candidatos' AND city_id = $1`,
      [c.id],
    );
    expect(audit).toEqual([
      {
        actor_kind: 'sistema',
        metadata: { motivo: 'nome_indica_encerramento', origem: 'sintetico', quantidade: 1 },
      },
    ]);

    // Repetir não arquiva de novo nem duplica o histórico.
    const again = await worker(
      async (tx) =>
        (
          await tx.query<{ n: number }>('SELECT mc.import_withdraw($1, $2, $3, $4::text[]) AS n', [
            c.id,
            'sintetico',
            'situacao_nao_ativa',
            [cnpj(1)],
          ])
        ).rows[0]!.n,
    );
    expect(again).toBe(0);
  });

  it('só o importador chama; motivo, origem e lote inválidos são recusados', async () => {
    const c = await newCity('retira-permissao');
    await expect(
      as(
        c.mod,
        (tx) =>
          tx.query('SELECT mc.import_withdraw($1, $2, $3, $4::text[])', [
            c.id,
            'sintetico',
            'situacao_nao_ativa',
            [],
          ]),
        false,
      ),
    ).rejects.toThrow(/permission denied|permissão negada/);
    const call = (reason: string, source: string, cnpjs: string[]) =>
      worker((tx) =>
        tx.query('SELECT mc.import_withdraw($1, $2, $3, $4::text[])', [
          c.id,
          source,
          reason,
          cnpjs,
        ]),
      );
    await expect(call('falida', 'sintetico', [])).rejects.toThrow('importacao:motivo_invalido');
    await expect(call('situacao_nao_ativa', 'manual', [])).rejects.toThrow(
      'importacao:origem_invalida',
    );
    await expect(
      call(
        'situacao_nao_ativa',
        'sintetico',
        Array.from({ length: 5001 }, (_, i) => syntheticCnpj(i)),
      ),
    ).rejects.toThrow('importacao:lote_invalido');
  });
});

describe('saneamento dos candidatos já gravados e desfazer', () => {
  it('a migração arquiva os candidatos intocados com nome de encerramento; desfaz e refaz', async () => {
    const fresh = await createTestDb({ migrate: false });
    try {
      const { loadMigrations, migrateUp, migrateDown } = await import('../src');
      const all = loadMigrations();
      const idx = all.findIndex((m) => m.id === '0020');
      await migrateUp(fresh.db, all.slice(0, idx));
      const q = async (sql: string, p: unknown[] = []) =>
        (await fresh.db.query<Record<string, any>>(sql, p)).rows;
      const city = (
        await q(
          `INSERT INTO mc.cities (ibge_code, uf, slug, name, timezone, boundary, status)
           VALUES ('2960001', 'BA', 'enc-saneia', 'Cidade Saneia', 'America/Bahia',
                   ST_Multi(ST_SetSRID(ST_GeomFromGeoJSON($1), 4326)), 'preparacao') RETURNING id`,
          [SQUARE],
        )
      )[0]!.id as string;
      const biz = async (name: string, status = 'importado') => {
        const id = (
          await q(
            `INSERT INTO mc.businesses (city_id, name, slug, status, source)
             VALUES ($1, $2, $3, 'importado', 'receita_federal') RETURNING id`,
            [city, name, `saneia-${++seq}`],
          )
        )[0]!.id as string;
        if (status !== 'importado')
          await q(`UPDATE mc.businesses SET status = $2::mc.business_status WHERE id = $1`, [
            id,
            status,
          ]);
        return id;
      };
      const falida = await biz('Massa Falida de Comercio Exemplo');
      const liquidacao = await biz('Exemplo S/A em Liquidação');
      const tocada = await biz('Outra Ltda Falida', 'em_revisao');
      const comum = await biz('Tudo em Liquidação');

      await migrateUp(fresh.db, all);
      const st = async (id: string) =>
        (await q('SELECT status::text s FROM mc.businesses WHERE id = $1', [id]))[0]!.s;
      expect(await st(falida)).toBe('arquivado');
      expect(await st(liquidacao)).toBe('arquivado');
      expect(await st(tocada)).toBe('em_revisao');
      expect(await st(comum)).toBe('importado');
      const hist = await q(
        `SELECT count(*)::int n FROM mc.business_history WHERE actor_role = 'importador' AND kind = 'arquivamento'`,
      );
      expect(hist[0]!.n).toBe(2);
      const audit = await q(
        `SELECT metadata FROM mc.audit_logs WHERE action = 'importacao_retirou_candidatos'`,
      );
      expect(audit).toEqual([
        { metadata: { motivo: 'nome_indica_encerramento', quantidade: 2, migracao: '0020' } },
      ]);

      await migrateDown(fresh.db, all, {
        steps: all.length - all.findIndex((m) => m.id === '0020'),
      });
      const left = await q(
        `SELECT count(*)::int n FROM pg_proc WHERE pronamespace = 'mc'::regnamespace
            AND proname IN ('name_indicates_winding_up', 'import_withdraw', 'businesses_winding_up_guard')`,
      );
      expect(left[0]!.n).toBe(0);
      expect(await st(falida)).toBe('arquivado'); // o que foi arquivado continua arquivado
      await migrateUp(fresh.db, all);
    } finally {
      await fresh.close();
    }
  }, 120_000);
});
