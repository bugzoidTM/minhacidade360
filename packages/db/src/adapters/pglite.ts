/**
 * Executor sobre PGlite (PostgreSQL em WASM). USO SOMENTE EM DESENVOLVIMENTO E TESTES: a produção
 * roda PostgreSQL real (ver docs/adr/0002). Importado apenas por testing.ts e pelos testes.
 */
import type { PGlite, Transaction } from '@electric-sql/pglite';
import type { SqlExecutor } from '../types';

type Runner = Pick<PGlite | Transaction, 'query' | 'exec'>;

function wrap(
  runner: Runner,
  begin: ((fn: (tx: Transaction) => Promise<unknown>) => Promise<unknown>) | null,
): SqlExecutor {
  const executor: SqlExecutor = {
    async query<R extends object>(sql: string, params: readonly unknown[] = []) {
      const result = await runner.query<R>(sql, [...params]);
      return { rows: result.rows };
    },
    async exec(sql) {
      await runner.exec(sql);
    },
    async transaction<T>(fn: (tx: SqlExecutor) => Promise<T>): Promise<T> {
      if (begin === null) return fn(executor); // já dentro de uma transação
      return (await begin(async (tx) => fn(wrap(tx, null)))) as T;
    },
  };
  return executor;
}

export function createPgliteExecutor(db: PGlite): SqlExecutor {
  return wrap(db, (fn) => db.transaction(fn));
}
