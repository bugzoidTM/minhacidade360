import type pg from 'pg';
import type { SqlExecutor } from '../types';

type Queryable = Pick<pg.Pool | pg.PoolClient, 'query'>;

function fromClient(client: Queryable, inTransaction: boolean): SqlExecutor {
  const executor: SqlExecutor = {
    async query<R extends object>(sql: string, params: readonly unknown[] = []) {
      const result = await client.query(sql, params.length > 0 ? [...params] : undefined);
      return { rows: result.rows as R[] };
    },
    async exec(sql) {
      await client.query(sql);
    },
    async transaction<T>(fn: (tx: SqlExecutor) => Promise<T>): Promise<T> {
      if (inTransaction) return fn(executor);
      throw new Error('transaction() exige um Pool; use createPgExecutor(pool).');
    },
  };
  return executor;
}

/** Executor sobre um Pool do `pg`. `transaction` reserva uma conexão dedicada. */
export function createPgExecutor(pool: pg.Pool): SqlExecutor {
  const base = fromClient(pool, false);
  return {
    query: base.query,
    exec: base.exec,
    async transaction<T>(fn: (tx: SqlExecutor) => Promise<T>): Promise<T> {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const result = await fn(fromClient(client, true));
        await client.query('COMMIT');
        return result;
      } catch (error) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw error;
      } finally {
        client.release();
      }
    },
  };
}
