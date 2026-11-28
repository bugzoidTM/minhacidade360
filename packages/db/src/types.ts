/**
 * Contrato mínimo de acesso SQL. Duas implementações: `pg` (produção/CI) e PGlite (testes locais
 * sem Docker). O restante do código só conhece esta interface.
 */
export interface QueryResult<R> {
  rows: R[];
}

export interface SqlExecutor {
  query<R extends object = Record<string, unknown>>(
    sql: string,
    params?: readonly unknown[],
  ): Promise<QueryResult<R>>;
  /** Executa um script com vários comandos (sem parâmetros). */
  exec(sql: string): Promise<void>;
  /** Roda `fn` numa transação; erro lançado = ROLLBACK. Chamadas aninhadas reutilizam a transação. */
  transaction<T>(fn: (tx: SqlExecutor) => Promise<T>): Promise<T>;
}
