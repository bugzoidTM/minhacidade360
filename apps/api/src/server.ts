import { createPgExecutor } from '@mc360/db';
import pg from 'pg';
import { buildApp } from './app';
import { readFileSync } from 'node:fs';
import { authFromConfig, describeConfig, loadConfig } from './config';
import { startOutbox } from './mail/outbox';

const VERSION = process.env.MC_VERSION ?? '0.0.0-dev';

async function main(): Promise<void> {
  // Chave mestra por arquivo (Docker secret): o valor nunca aparece no ambiente do contêiner.
  const env = { ...process.env };
  if (!env.MC_AUTH_KEY && env.MC_AUTH_KEY_FILE)
    env.MC_AUTH_KEY = readFileSync(env.MC_AUTH_KEY_FILE, 'utf8').trim();
  if (!env.MC_SMTP_PASSWORD && env.MC_SMTP_PASSWORD_FILE)
    env.MC_SMTP_PASSWORD = readFileSync(env.MC_SMTP_PASSWORD_FILE, 'utf8').replace(/[\r\n]+$/, '');
  const config = loadConfig(env);
  const pool = new pg.Pool({
    connectionString: config.DATABASE_URL,
    max: 10,
    idleTimeoutMillis: 30_000,
  });
  const db = createPgExecutor(pool);
  const auth = authFromConfig(config);
  const app = await buildApp({
    db,
    version: VERSION,
    expectedSchema: config.MC_EXPECTED_SCHEMA,
    rateLimitMax: config.RATE_LIMIT_MAX,
    internalNets: config.MC_INTERNAL_NETS,
    logLevel: config.LOG_LEVEL,
    auth,
  });
  app.log.info({ config: describeConfig(config), version: VERSION }, 'iniciando API');
  // Avisos das decisões da moderação (fila gravada pelo banco; várias réplicas não mandam em dobro).
  const outbox = auth.mail
    ? startOutbox({ db, mailer: auth.mail.mailer, siteUrl: auth.mail.siteUrl, log: app.log })
    : null;

  const shutdown = async (signal: string) => {
    app.log.info({ signal }, 'encerrando');
    await outbox?.stop();
    auth.mail?.mailer.close?.();
    await app.close();
    await pool.end();
    process.exit(0);
  };
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));

  await app.listen({ host: config.API_HOST, port: config.API_PORT });
}

main().catch((error: unknown) => {
  // Sem stack com variáveis de ambiente: só a mensagem.
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
