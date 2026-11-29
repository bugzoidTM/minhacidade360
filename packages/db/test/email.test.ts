/* eslint-disable @typescript-eslint/no-explicit-any -- respostas de teste sem esquema */
/**
 * E-MAIL DO SISTEMA (migração 0019): links de uso único (confirmar e-mail, redefinir senha) e fila de avisos das decisões,
 * gravada pelo gatilho na mesma transação da decisão.
 */
import { createHash, randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runInSession, type SqlExecutor } from '../src';
import { createTestDb, type TestDb } from '../src/testing';
import { buildWorld, type World } from './fixtures';

let t: TestDb;
let w: World;
const owner = async (sql: string, params: unknown[] = []) =>
  (await t.db.query<Record<string, any>>(sql, params)).rows;
const app = <T>(fn: (tx: SqlExecutor) => Promise<T>) =>
  runInSession(t.db, { role: 'mc_app' }, fn, { commit: true });

const newToken = () => {
  const raw = randomBytes(32).toString('base64url');
  return { raw, hash: createHash('sha256').update(raw).digest('hex') };
};
const HASH = '$argon2id$v=19$m=19456,t=2,p=1$c2FsdHNhbHQ$aGFzaGhhc2hoYXNoaGFzaA';

let seq = 0;
async function newUser(label: string, status = 'ativo'): Promise<{ id: string; email: string }> {
  const email = `${label}-${++seq}@exemplo.test`;
  const id = (
    await owner(
      `INSERT INTO mc.users (email, display_name, status) VALUES ($1, $2, $3) RETURNING id`,
      [email, label, status],
    )
  )[0]!.id as string;
  await owner(`INSERT INTO mc.user_credentials (user_id, password_hash) VALUES ($1, $2)`, [
    id,
    HASH,
  ]);
  return { id, email };
}
const issue = (email: string, purpose: string, hash: string, ttl = '30 minutes') =>
  app(
    async (tx) =>
      (
        await tx.query<Record<string, any>>(
          'SELECT * FROM mc.auth_token_issue($1, $2, $3, $4::interval)',
          [email, purpose, hash, ttl],
        )
      ).rows,
  );

beforeAll(async () => {
  t = await createTestDb();
  w = await buildWorld(t.db);
}, 180_000);
afterAll(async () => t.close());

describe('links de uso único (0019)', () => {
  it('emite só para conta ativa de pessoa; não revela quem não existe; só o último link vale; 3 por hora', async () => {
    const u = await newUser('ana');
    const suspensa = await newUser('suspensa', 'suspenso');
    expect(await issue('ninguem@exemplo.test', 'redefinir_senha', newToken().hash)).toEqual([]);
    expect(await issue(suspensa.email, 'redefinir_senha', newToken().hash)).toEqual([]);
    const a = newToken();
    const rows = await issue(`  ${u.email.toUpperCase()} `, 'redefinir_senha', a.hash);
    expect(rows).toEqual([{ user_id: u.id, email: u.email, display_name: 'ana' }]);
    const b = newToken();
    await issue(u.email, 'redefinir_senha', b.hash);
    const c = newToken();
    await issue(u.email, 'redefinir_senha', c.hash);
    // 4º na mesma hora: silêncio (sem erro, sem token).
    const d = newToken();
    expect(await issue(u.email, 'redefinir_senha', d.hash)).toEqual([]);
    const reset = (hash: string) =>
      app(
        async (tx) =>
          (
            await tx.query<{ r: string | null }>('SELECT mc.auth_password_reset($1, $2) AS r', [
              hash,
              HASH,
            ])
          ).rows[0]!.r,
      );
    expect(await reset(a.hash)).toBeNull(); // substituído pelo link seguinte
    expect(await reset(d.hash)).toBeNull(); // nunca existiu
    await expect(issue(u.email, 'outra_coisa', newToken().hash)).rejects.toThrow(
      'token:parametro_invalido',
    );
  });

  it('redefinir: troca a senha, encerra todas as sessões, confirma o e-mail, registra; o link não vale duas vezes nem vencido', async () => {
    const u = await newUser('bia');
    await owner(
      `INSERT INTO mc.user_sessions (user_id, token_hash, expires_at) VALUES ($1, $2, now() + interval '1 day'), ($1, $3, now() + interval '1 day')`,
      [u.id, 'a'.repeat(64), 'b'.repeat(64)],
    );
    const tok = newToken();
    await issue(u.email, 'redefinir_senha', tok.hash);
    const newHash = '$argon2id$v=19$m=19456,t=2,p=1$bm92b3NhbA$bm92b2hhc2hub3ZvaGFzaA';
    const r = await app(
      async (tx) =>
        (
          await tx.query<{ r: string | null }>('SELECT mc.auth_password_reset($1, $2) AS r', [
            tok.hash,
            newHash,
          ])
        ).rows[0]!.r,
    );
    expect(r).toBe(u.id);
    expect(
      (await owner('SELECT password_hash FROM mc.user_credentials WHERE user_id = $1', [u.id]))[0]!
        .password_hash,
    ).toBe(newHash);
    expect(
      Number(
        (
          await owner(
            'SELECT count(*) n FROM mc.user_sessions WHERE user_id = $1 AND revoked_at IS NULL',
            [u.id],
          )
        )[0]!.n,
      ),
    ).toBe(0);
    expect(
      (
        await owner('SELECT email_verified_at IS NOT NULL v FROM mc.users WHERE id = $1', [u.id])
      )[0]!.v,
    ).toBe(true);
    expect(
      await owner(
        `SELECT 1 FROM mc.audit_logs WHERE action = 'senha_redefinida_por_email' AND object_id = $1`,
        [u.id],
      ),
    ).toHaveLength(1);
    const again = await app(
      async (tx) =>
        (
          await tx.query<{ r: string | null }>('SELECT mc.auth_password_reset($1, $2) AS r', [
            tok.hash,
            newHash,
          ])
        ).rows[0]!.r,
    );
    expect(again).toBeNull();

    const v = await newUser('vencido');
    const old = newToken();
    await issue(v.email, 'redefinir_senha', old.hash);
    await owner(
      `UPDATE mc.auth_tokens SET expires_at = now() - interval '1 minute' WHERE token_hash = $1`,
      [old.hash],
    );
    expect(
      await app(
        async (tx) =>
          (
            await tx.query<{ r: string | null }>('SELECT mc.auth_password_reset($1, $2) AS r', [
              old.hash,
              newHash,
            ])
          ).rows[0]!.r,
      ),
    ).toBeNull();
  });

  it('confirmar e-mail: marca uma vez; conta já confirmada não recebe link novo', async () => {
    const u = await newUser('caio');
    const verified = (id: string) =>
      app(
        async (tx) =>
          (await tx.query<{ v: boolean }>('SELECT mc.auth_email_verified($1) AS v', [id])).rows[0]!
            .v,
      );
    expect(await verified(u.id)).toBe(false);
    const tok = newToken();
    await issue(u.email, 'confirmar_email', tok.hash, '48 hours');
    const ok = (hash: string) =>
      app(
        async (tx) =>
          (await tx.query<{ r: boolean }>('SELECT mc.auth_email_verify($1) AS r', [hash])).rows[0]!
            .r,
      );
    expect(await ok(tok.hash)).toBe(true);
    expect(await verified(u.id)).toBe(true);
    expect(await ok(tok.hash)).toBe(false);
    expect(await issue(u.email, 'confirmar_email', newToken().hash)).toEqual([]);
    // Um link de redefinir senha não confirma e-mail por engano (finalidades separadas).
    const r = newToken();
    const u2 = await newUser('dani');
    await issue(u2.email, 'redefinir_senha', r.hash);
    expect(await ok(r.hash)).toBe(false);
  });

  it('o runtime não lê as tabelas de tokens nem a fila (só pelas funções)', async () => {
    await expect(app((tx) => tx.query('SELECT * FROM mc.auth_tokens'))).rejects.toThrow(
      /permission denied|permissão negada/,
    );
    await expect(app((tx) => tx.query('SELECT * FROM mc.mail_outbox'))).rejects.toThrow(
      /permission denied|permissão negada/,
    );
  });
});

describe('fila de avisos das decisões (0019)', () => {
  const pending = () =>
    owner(`SELECT user_id, kind, payload FROM mc.mail_outbox WHERE sent_at IS NULL ORDER BY id`);

  it('decisões de posse, correção e denúncia entram na fila; cancelar não avisa; denúncia não leva a nota interna', async () => {
    await owner('DELETE FROM mc.mail_outbox');
    const req = await newUser('quem-pede');
    const b = w.biz.N1;
    const city = w.cities.neighbor;
    const claim = (
      await owner(
        `INSERT INTO mc.claims (business_id, city_id, user_id, relationship) VALUES ($1, $2, $3, 'proprietario') RETURNING id`,
        [b, city, req.id],
      )
    )[0]!.id;
    await owner(
      `UPDATE mc.claims SET status = 'rejeitada', decided_at = now(), decision_reason = 'Documento ilegível, envie de novo.' WHERE id = $1`,
      [claim],
    );
    const corr = (
      await owner(
        `INSERT INTO mc.corrections (business_id, city_id, user_id, field, proposed) VALUES ($1, $2, $3, 'nome', 'Nome certo') RETURNING id`,
        [b, city, req.id],
      )
    )[0]!.id;
    await owner(
      `UPDATE mc.corrections SET status = 'aceita', decided_at = now(), decision_reason = 'Conferido.' WHERE id = $1`,
      [corr],
    );
    const cancelada = (
      await owner(
        `INSERT INTO mc.corrections (business_id, city_id, user_id, field, proposed) VALUES ($1, $2, $3, 'contato', 'Outro telefone') RETURNING id`,
        [b, city, req.id],
      )
    )[0]!.id;
    await owner(
      `UPDATE mc.corrections SET status = 'cancelada', decided_at = now() WHERE id = $1`,
      [cancelada],
    );
    const rep = (
      await owner(
        `INSERT INTO mc.reports (business_id, city_id, user_id, reason) VALUES ($1, $2, $3, 'duplicada') RETURNING id`,
        [b, city, req.id],
      )
    )[0]!.id;
    await owner(
      `UPDATE mc.reports SET status = 'procedente', decided_at = now(), decision_reason = 'Nota interna da moderação.' WHERE id = $1`,
      [rep],
    );

    const rows = await pending();
    expect(rows.map((r) => r.kind)).toEqual([
      'posse_decidida',
      'correcao_decidida',
      'denuncia_decidida',
    ]);
    expect(rows.every((r) => r.user_id === req.id)).toBe(true);
    expect(rows[0]!.payload).toMatchObject({
      situacao: 'rejeitada',
      motivo: 'Documento ilegível, envie de novo.',
      cidade: 'itamaraju',
    });
    expect(rows[1]!.payload).toMatchObject({
      situacao: 'aceita',
      campo: 'nome',
      motivo: 'Conferido.',
    });
    expect(rows[2]!.payload).toMatchObject({ situacao: 'procedente' });
    expect(JSON.stringify(rows[2]!.payload)).not.toContain('Nota interna');
  });

  it('o remetente pega, marca tentativa com espera, conclui ou deixa para depois', async () => {
    const claimed = await app(
      async (tx) =>
        (await tx.query<Record<string, any>>('SELECT * FROM mc.mail_outbox_claim(10)')).rows,
    );
    expect(claimed.length).toBe(3);
    expect(claimed[0]).toMatchObject({
      kind: 'posse_decidida',
      email: expect.stringMatching(/quem-pede/),
    });
    // Já pegos: não voltam antes da espera.
    expect(
      (await app(async (tx) => (await tx.query('SELECT * FROM mc.mail_outbox_claim(10)')).rows))
        .length,
    ).toBe(0);
    await app((tx) => tx.query('SELECT mc.mail_outbox_done($1, NULL)', [claimed[0]!.id]));
    await app((tx) =>
      tx.query('SELECT mc.mail_outbox_done($1, $2)', [claimed[1]!.id, 'servidor fora do ar']),
    );
    const st = await owner(
      'SELECT id, sent_at IS NOT NULL s, attempts, last_error, next_attempt_at > now() espera FROM mc.mail_outbox ORDER BY id',
    );
    expect(st[0]).toMatchObject({ s: true, attempts: 1, last_error: null });
    expect(st[1]).toMatchObject({
      s: false,
      attempts: 1,
      last_error: 'servidor fora do ar',
      espera: true,
    });
  });

  it('migração 0019 desfaz e refaz sem sobrar objeto', async () => {
    const fresh = await createTestDb({ migrate: false });
    try {
      const { loadMigrations, migrateUp, migrateDown } = await import('../src');
      const all = loadMigrations();
      await migrateUp(fresh.db, all);
      await migrateDown(fresh.db, all, {
        steps: all.length - all.findIndex((m) => m.id === '0019'),
      });
      const left = (
        await fresh.db.query<{ n: string }>(
          `SELECT ((SELECT count(*) FROM pg_class WHERE relnamespace = 'mc'::regnamespace AND relname IN ('auth_tokens', 'mail_outbox'))
                 + (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'mc' AND table_name = 'users' AND column_name = 'email_verified_at'))::text n`,
        )
      ).rows[0]!.n;
      expect(left).toBe('0');
      await migrateUp(fresh.db, all);
    } finally {
      await fresh.close();
    }
  }, 120_000);
});
