/**
 * CLI do banco:  tsx src/cli.ts <status|migrate|down|seed> [--steps N] [--with-test-city]
 * Conexão: DATABASE_URL_MIGRATOR (preferida) ou DATABASE_URL. Ambiente: MC_ENV (padrão local).
 * Nunca imprime a URL de conexão.
 */
import pg from 'pg';
import { createPgExecutor } from './adapters/pg';
import { loadMigrations, migrateDown, migrateUp, migrationStatus } from './migrate';
import { seedAll, type AppEnv } from './seed';

const ENVS: readonly AppEnv[] = ['local', 'test', 'staging', 'production'];

async function main(): Promise<void> {
  const [command = 'status', ...flags] = process.argv.slice(2);
  const url = process.env.DATABASE_URL_MIGRATOR ?? process.env.DATABASE_URL;
  if (!url) throw new Error('Defina DATABASE_URL_MIGRATOR (ou DATABASE_URL).');
  const env = (process.env.MC_ENV ?? 'local') as AppEnv;
  if (!ENVS.includes(env)) throw new Error(`MC_ENV inválido: ${env}`);

  const pool = new pg.Pool({ connectionString: url, max: 2 });
  const db = createPgExecutor(pool);
  const log = (message: string) => console.log(`[db] ${message}`);
  try {
    const migrations = loadMigrations();
    if (command === 'status') {
      const status = await migrationStatus(db, migrations);
      log(`aplicadas: ${status.applied.length} | pendentes: ${status.pending.length}`);
      for (const m of status.pending) log(`pendente ${m.id}_${m.name}`);
    } else if (command === 'migrate') {
      const applied = await migrateUp(db, migrations, { log });
      log(applied.length === 0 ? 'nada a aplicar' : `${applied.length} migração(ões) aplicada(s)`);
    } else if (command === 'down') {
      if (env === 'production')
        throw new Error('down é proibido em produção (use migrações compatíveis).');
      const stepsIndex = flags.indexOf('--steps');
      const steps = stepsIndex >= 0 ? Number(flags[stepsIndex + 1]) : 1;
      const undone = await migrateDown(db, migrations, { steps, log });
      log(`${undone.length} migração(ões) desfeita(s)`);
    } else if (command === 'seed') {
      await seedAll(db, { env, includeTestCity: flags.includes('--with-test-city') });
      log('seed concluído (idempotente)');
    } else {
      throw new Error(`comando desconhecido: ${command}`);
    }
  } finally {
    await pool.end();
  }
}

main().catch((error: unknown) => {
  console.error(`[db] erro: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
