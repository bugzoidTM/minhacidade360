/**
 * Remetente da fila de avisos (`mc.mail_outbox`, migração 0019). A decisão da moderação grava o aviso na MESMA
 * transação (gatilho), então nada se perde se o servidor de e-mail estiver fora: este laço pega lotes com
 * `FOR UPDATE SKIP LOCKED` (várias réplicas da API não mandam em dobro), espera mais a cada falha (2, 4, 8… até
 * 64 min) e desiste depois de 8 tentativas. Nunca registra o corpo da mensagem no log.
 */
import { runInSession, type SqlExecutor } from '@mc360/db';
import type { Mailer } from './mailer';
import { decisionMessage, type OutboxKind } from './templates';

export interface OutboxDeps {
  db: SqlExecutor;
  mailer: Mailer;
  /** Endereço público do site, sem barra no fim (vai nos links do e-mail). */
  siteUrl: string;
  log?: { info(o: object, m: string): void; warn(o: object, m: string): void };
  intervalMs?: number;
  batch?: number;
}

interface OutboxRow {
  id: string;
  kind: OutboxKind;
  payload: Record<string, unknown>;
  email: string;
  display_name: string | null;
}

const run = <T>(db: SqlExecutor, fn: (tx: SqlExecutor) => Promise<T>) =>
  runInSession(db, { role: 'mc_app' }, fn, { commit: true });

/** Uma rodada: pega até `batch` avisos vencidos e tenta enviar. Devolve quantos foram enviados. */
export async function outboxTick(deps: OutboxDeps): Promise<{ sent: number; failed: number }> {
  const rows = await run(
    deps.db,
    async (tx) =>
      (await tx.query<OutboxRow>('SELECT * FROM mc.mail_outbox_claim($1)', [deps.batch ?? 10]))
        .rows,
  );
  let sent = 0;
  let failed = 0;
  for (const row of rows) {
    let error: string | null = null;
    try {
      await deps.mailer.send(
        decisionMessage(row.kind, row.payload, row.email, row.display_name, deps.siteUrl),
      );
      sent++;
    } catch (e) {
      failed++;
      error = e instanceof Error ? e.message : String(e);
      deps.log?.warn({ outboxId: row.id, kind: row.kind, err: error }, 'aviso por e-mail falhou');
    }
    await run(deps.db, (tx) => tx.query('SELECT mc.mail_outbox_done($1, $2)', [row.id, error]));
  }
  if (sent > 0) deps.log?.info({ sent }, 'avisos por e-mail enviados');
  return { sent, failed };
}

/** Liga o laço (a cada `intervalMs`, padrão 30 s). `stop()` espera a rodada em curso terminar. */
export function startOutbox(deps: OutboxDeps): { stop(): Promise<void> } {
  const every = deps.intervalMs ?? 30_000;
  let timer: NodeJS.Timeout | null = null;
  let current: Promise<unknown> = Promise.resolve();
  let stopped = false;
  const loop = () => {
    current = outboxTick(deps)
      .catch((e: unknown) =>
        deps.log?.warn(
          { err: e instanceof Error ? e.message : String(e) },
          'fila de e-mail: rodada falhou',
        ),
      )
      .finally(() => {
        if (!stopped) {
          timer = setTimeout(loop, every);
          timer.unref();
        }
      });
  };
  timer = setTimeout(loop, Math.min(every, 5_000));
  timer.unref();
  return {
    async stop() {
      stopped = true;
      if (timer) clearTimeout(timer);
      await current;
    },
  };
}
