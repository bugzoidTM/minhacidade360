import { createPgExecutor } from '@mc360/db';
import pg from 'pg';
import { buildApp } from './app';
import { readFileSync } from 'node:fs';
import { authFromConfig, describeConfig, loadConfig } from './config';

const VERSION = process.env.MC_VERSION ?? '0.0.0-dev';

async function main(): Promise<void> {
  // Chave mestra por arquivo (Docker secret): o valor nunca aparece no ambiente do contêiner.
  const env = { ...process.env };
  if (!env.MC_AUTH_KEY && env.MC_AUTH_KEY_FILE)
    env.MC_AUTH_KEY = readFileSync(env.MC_AUTH_KEY_FILE, 'utf8').trim();
  const config = loadConfig(env);
  const pool = new pg.Pool({
    connectionString: config.DATABASE_URL,
    max: 10,
    idleTimeoutMillis: 30_000,
  });
  const app = await buildApp({
    db: createPgExecutor(pool),
    version: VERSION,
    expectedSchema: config.MC_EXPECTED_SCHEMA,
    rateLimitMax: config.RATE_LIMIT_MAX,
    logLevel: config.LOG_LEVEL,
    auth: authFromConfig(config),
  });
  app.log.info({ config: describeConfig(config), version: VERSION }, 'iniciando API');

  const shutdown = async (signal: string) => {
    app.log.info({ signal }, 'encerrando');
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
