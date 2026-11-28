/**
 * Acesso às funções `mc.auth_*` (migração 0013). A API nunca consulta as tabelas de credenciais, sessões ou
 * TOTP: elas não têm política para o papel de runtime. Cada chamada é uma transação curta como `mc_app` COM
 * commit (aqui, diferente da leitura pública, há escrita).
 */
import { runInSession, type SqlExecutor } from '@mc360/db';

const run = <T>(db: SqlExecutor, fn: (tx: SqlExecutor) => Promise<T>) =>
  runInSession(db, { role: 'mc_app' }, fn, { commit: true });

export interface LoginRow {
  user_id: string;
  password_hash: string;
  locked_until: string | null;
  has_totp: boolean;
  mfa_mandatory: boolean;
}

export interface SessionRow {
  session_id: string;
  user_id: string;
  email: string;
  display_name: string | null;
  mfa: boolean;
  totp_enrolled: boolean;
  mfa_mandatory: boolean;
  is_staff: boolean;
  expires_at: string;
}

export const register = (db: SqlExecutor, email: string, name: string, hash: string) =>
  run(db, async (tx) => {
    const r = await tx.query<{ id: string }>('SELECT mc.auth_register($1, $2, $3) AS id', [
      email,
      name,
      hash,
    ]);
    return r.rows[0]!.id;
  });

export const getLogin = (db: SqlExecutor, email: string) =>
  run(db, async (tx) => {
    const r = await tx.query<LoginRow>('SELECT * FROM mc.auth_get_login($1)', [email]);
    return r.rows[0] ?? null;
  });

export const recordFailure = (db: SqlExecutor, userId: string) =>
  run(db, async (tx) => {
    await tx.query('SELECT mc.auth_record_failure($1)', [userId]);
  });

export const recordSuccess = (db: SqlExecutor, userId: string) =>
  run(db, async (tx) => {
    await tx.query('SELECT mc.auth_record_success($1)', [userId]);
  });

export const createSession = (
  db: SqlExecutor,
  userId: string,
  tokenHash: string,
  ttlHours: number,
  mfa: boolean,
) =>
  run(db, async (tx) => {
    const r = await tx.query<{ id: string }>(
      `SELECT mc.auth_create_session($1, $2, make_interval(hours => $3::int), $4) AS id`,
      [userId, tokenHash, ttlHours, mfa],
    );
    return r.rows[0]!.id;
  });

export const getSession = (db: SqlExecutor, tokenHash: string, idleHours: number) =>
  run(db, async (tx) => {
    const r = await tx.query<SessionRow>(
      `SELECT * FROM mc.auth_get_session($1, make_interval(hours => $2::int))`,
      [tokenHash, idleHours],
    );
    return r.rows[0] ?? null;
  });

export const markSessionMfa = (db: SqlExecutor, sessionId: string) =>
  run(db, async (tx) => {
    await tx.query('SELECT mc.auth_session_mfa($1)', [sessionId]);
  });

export const revokeSession = (db: SqlExecutor, tokenHash: string) =>
  run(db, async (tx) => {
    await tx.query('SELECT mc.auth_revoke_session($1)', [tokenHash]);
  });

export const totpBegin = (db: SqlExecutor, userId: string, secretEnc: string) =>
  run(db, async (tx) => {
    const r = await tx.query<{ ok: boolean }>('SELECT mc.auth_totp_begin($1, $2) AS ok', [
      userId,
      secretEnc,
    ]);
    return r.rows[0]!.ok;
  });

export const totpGet = (db: SqlExecutor, userId: string) =>
  run(db, async (tx) => {
    const r = await tx.query<{ secret_enc: string; confirmed: boolean; last_step: string }>(
      'SELECT * FROM mc.auth_totp_get($1)',
      [userId],
    );
    return r.rows[0] ?? null;
  });

export const totpConfirm = (db: SqlExecutor, userId: string, step: number, hashes: string[]) =>
  run(db, async (tx) => {
    const r = await tx.query<{ ok: boolean }>(
      'SELECT mc.auth_totp_confirm($1, $2::bigint, $3::text[]) AS ok',
      [userId, step, hashes],
    );
    return r.rows[0]!.ok;
  });

export const totpUseStep = (db: SqlExecutor, userId: string, step: number) =>
  run(db, async (tx) => {
    const r = await tx.query<{ ok: boolean }>(
      'SELECT mc.auth_totp_use_step($1, $2::bigint) AS ok',
      [userId, step],
    );
    return r.rows[0]!.ok;
  });

export const useRecovery = (db: SqlExecutor, userId: string, hash: string) =>
  run(db, async (tx) => {
    const r = await tx.query<{ ok: boolean }>('SELECT mc.auth_use_recovery($1, $2) AS ok', [
      userId,
      hash,
    ]);
    return r.rows[0]!.ok;
  });

export const recoveryRemaining = (db: SqlExecutor, userId: string) =>
  run(db, async (tx) => {
    const r = await tx.query<{ n: number }>('SELECT mc.auth_recovery_remaining($1) AS n', [userId]);
    return Number(r.rows[0]!.n);
  });

export const audit = (db: SqlExecutor, userId: string, action: 'mfa_ok' | 'mfa_falha') =>
  run(db, async (tx) => {
    await tx.query('SELECT mc.auth_audit($1, $2)', [userId, action]);
  });

export const getPasswordHash = (db: SqlExecutor, userId: string) =>
  run(db, async (tx) => {
    const r = await tx.query<{ h: string | null }>('SELECT mc.auth_get_password_hash($1) AS h', [
      userId,
    ]);
    return r.rows[0]?.h ?? null;
  });

export const changePassword = (
  db: SqlExecutor,
  userId: string,
  newHash: string,
  keepSession: string,
) =>
  run(db, async (tx) => {
    await tx.query('SELECT mc.auth_change_password($1, $2, $3)', [userId, newHash, keepSession]);
  });
