/* eslint-disable @typescript-eslint/no-explicit-any -- respostas de teste sem esquema */
/**
 * RETENÇÃO (migração 0018): correções/denúncias decididas e histórico de mudanças vivem 12 meses e são apagados pelo
 * expurgo do operador. Em análise nunca some; o histórico segue somente-acréscimo fora do expurgo.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runInSession } from '../src';
import { createTestDb, type TestDb } from '../src/testing';
import { buildWorld, type World } from './fixtures';

let t: TestDb;
let w: World;
const owner = async (sql: string, params: unknown[] = []) =>
  (await t.db.query<Record<string, any>>(sql, params)).rows;

beforeAll(async () => {
  t = await createTestDb();
  w = await buildWorld(t.db);
}, 180_000);
afterAll(async () => t.close());

const count = async (sql: string, p: unknown[] = []) => Number((await owner(sql, p))[0]!.n);

describe('retenção de 12 meses (0018)', () => {
  it('apaga só o que foi decidido há mais de 12 meses; em análise e recente ficam', async () => {
    const b = w.biz.N1;
    const city = w.cities.neighbor;
    const u = w.users.consumer;
    const corr = async (status: string, decidedMonthsAgo: number | null, field: string) =>
      (
        await owner(
          `INSERT INTO mc.corrections (business_id, city_id, user_id, field, proposed, status, decided_at, decision_reason)
           VALUES ($1, $2, $3, $4, 'texto da correção', $5,
                   CASE WHEN $6::int IS NULL THEN NULL ELSE now() - make_interval(months => $6::int) END,
                   CASE WHEN $5 = 'rejeitada' THEN 'motivo da rejeição' END)
           RETURNING id`,
          [b, city, u, field, status, decidedMonthsAgo],
        )
      )[0]!.id as string;
    const velhaAceita = await corr('aceita', 13, 'nome');
    const velhaRejeitada = await corr('rejeitada', 14, 'endereco');
    const recente = await corr('aceita', 2, 'contato');
    const emAnalise = await corr('aberta', null, 'horario');
    await owner(`UPDATE mc.corrections SET created_at = now() - interval '3 years' WHERE id = $1`, [
      emAnalise,
    ]);

    const rep = async (status: string, decidedMonthsAgo: number) =>
      (
        await owner(
          `INSERT INTO mc.reports (business_id, city_id, user_id, reason, status, decided_at, decision_reason)
           VALUES ($1, $2, $3, 'duplicada', $4, now() - make_interval(months => $5::int), 'conferido pela moderação')
           RETURNING id`,
          [b, city, w.users.ownerA1, status, decidedMonthsAgo],
        )
      )[0]!.id as string;
    const velhaDen = await rep('improcedente', 13);
    const novaDen = await rep('procedente', 1);

    const hist = async (monthsAgo: number) =>
      (
        await owner(
          `INSERT INTO mc.business_history (at, business_id, city_id, actor_role, kind, field, old_value, new_value)
           VALUES (now() - make_interval(months => $3::int), $1, $2, 'moderacao', 'edicao', 'descricao', '"a"', '"b"')
           RETURNING id`,
          [b, city, monthsAgo],
        )
      )[0]!.id.toString() as string; // bigint: compara como texto
    const histVelho = await hist(13);
    const histNovo = await hist(6);

    const r = (await owner('SELECT mc.records_purge(12) AS r'))[0]!.r;
    expect(r.meses).toBe(12);
    expect(r.correcoes).toBeGreaterThanOrEqual(2);
    expect(r.denuncias).toBeGreaterThanOrEqual(1);
    expect(r.historico).toBeGreaterThanOrEqual(1);

    const left = async (table: string, ids: string[]) =>
      (await owner(`SELECT id::text FROM mc.${table} WHERE id::text = ANY($1::text[])`, [ids])).map(
        (x) => x.id,
      );
    expect(await left('corrections', [velhaAceita, velhaRejeitada, recente, emAnalise])).toEqual(
      expect.arrayContaining([recente, emAnalise]),
    );
    expect(await left('corrections', [velhaAceita, velhaRejeitada])).toEqual([]);
    expect(await left('reports', [velhaDen, novaDen])).toEqual([novaDen]);
    expect(await left('business_history', [histVelho, histNovo])).toEqual([histNovo]);

    const audit = await owner(
      `SELECT metadata FROM mc.audit_logs WHERE action = 'expurgo_retencao' ORDER BY id DESC LIMIT 1`,
    );
    expect(audit[0]!.metadata).toMatchObject({ meses: 12 });
    // Rodar de novo não acha mais nada vencido.
    const again = (await owner('SELECT mc.records_purge(12) AS r'))[0]!.r;
    expect(again).toMatchObject({ correcoes: 0, denuncias: 0, historico: 0 });
  });

  it('fora do expurgo o histórico continua somente-acréscimo (nem o dono do esquema apaga)', async () => {
    const id = (
      await owner(
        `INSERT INTO mc.business_history (at, business_id, city_id, actor_role, kind, field, old_value, new_value)
         VALUES (now() - interval '5 years', $1, $2, 'moderacao', 'edicao', 'descricao', '"x"', '"y"') RETURNING id`,
        [w.biz.N1, w.cities.neighbor],
      )
    )[0]!.id;
    await expect(owner('DELETE FROM mc.business_history WHERE id = $1', [id])).rejects.toThrow(
      'append-only',
    );
    await expect(
      owner('UPDATE mc.business_history SET reason = $1 WHERE id = $2', ['x', id]),
    ).rejects.toThrow('append-only');
    // Ligar a chave à mão não abre exceção para linha recente.
    const recent = (
      await owner(
        `INSERT INTO mc.business_history (business_id, city_id, actor_role, kind) VALUES ($1, $2, 'moderacao', 'suspensao') RETURNING id`,
        [w.biz.N1, w.cities.neighbor],
      )
    )[0]!.id;
    await expect(
      t.db.transaction(async (tx) => {
        await tx.query(`SELECT set_config('mc.expurgo', 'on', true)`);
        await tx.query('DELETE FROM mc.business_history WHERE id = $1', [recent]);
      }),
    ).rejects.toThrow('append-only');
    expect(await count('SELECT count(*) n FROM mc.business_history WHERE id = $1', [recent])).toBe(
      1,
    );
  });

  it('o runtime não roda o expurgo; prazo inválido é recusado; migração desfaz e refaz', async () => {
    await expect(
      runInSession(t.db, { userId: w.users.admin, mfa: true }, (tx) =>
        tx.query('SELECT mc.records_purge(12)'),
      ),
    ).rejects.toThrow(/permission denied|permissão negada/);
    await expect(owner('SELECT mc.records_purge(0)')).rejects.toThrow('retencao:prazo_invalido');

    const fresh = await createTestDb({ migrate: false });
    try {
      const { loadMigrations, migrateUp, migrateDown } = await import('../src');
      const all = loadMigrations();
      await migrateUp(fresh.db, all);
      await migrateDown(fresh.db, all, {
        steps: all.length - all.findIndex((m) => m.id === '0018'),
      });
      const left = (
        await fresh.db.query<{ n: string }>(
          `SELECT count(*)::text n FROM pg_proc WHERE pronamespace = 'mc'::regnamespace
              AND proname IN ('records_purge', 'business_history_guard')`,
        )
      ).rows[0]!.n;
      expect(left).toBe('0');
      await migrateUp(fresh.db, all);
    } finally {
      await fresh.close();
    }
  }, 120_000);
});
