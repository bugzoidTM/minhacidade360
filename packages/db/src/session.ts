/**
 * Sessão de banco com identidade: assume o papel de runtime e informa quem é o usuário (e se passou
 * por MFA). É assim que a API fala com o banco, e é assim que os testes de isolamento simulam atores.
 * O RLS (migração 0007) decide o que a sessão enxerga e altera.
 */
import type { SqlExecutor } from './types';

export type RuntimeRole = 'mc_app' | 'mc_worker';

export interface Session {
  /** Padrão mc_app. `null` = continua como dono do esquema (setup de fixtures/migrações). */
  role?: RuntimeRole | null;
  /** null/ausente = anônimo. */
  userId?: string | null;
  mfa?: boolean;
}

class RollbackSignal<T> {
  constructor(readonly value: T) {}
}

/**
 * Executa `fn` numa transação com `SET LOCAL ROLE` e contexto RLS.
 * `commit: false` (padrão dos testes) desfaz tudo ao final e devolve o resultado de `fn`.
 */
export async function runInSession<T>(
  db: SqlExecutor,
  session: Session,
  fn: (tx: SqlExecutor) => Promise<T>,
  options: { commit?: boolean } = {},
): Promise<T> {
  const role: RuntimeRole | null = session.role === undefined ? 'mc_app' : session.role;
  const commit = options.commit ?? false;
  try {
    return await db.transaction(async (tx) => {
      if (role !== null) await tx.exec(`SET LOCAL ROLE ${role}`);
      await tx.query(`SELECT set_config('mc.user_id', $1, true), set_config('mc.mfa', $2, true)`, [
        session.userId ?? '',
        session.mfa ? 'on' : '',
      ]);
      const value = await fn(tx);
      if (!commit) throw new RollbackSignal(value);
      return value;
    });
  } catch (error) {
    if (error instanceof RollbackSignal) return error.value as T;
    throw error;
  }
}
