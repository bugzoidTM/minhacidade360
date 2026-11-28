/**
 * Smoke do BUNDLE DE PRODUÇÃO: sobe `dist/server.js` (o mesmo arquivo que vai na imagem) contra um
 * PostgreSQL por protocolo de rede e confere os endpoints. Roda no `pnpm verify` depois do build.
 *
 * Resultado esperado: /healthz = 200 e /readyz = 503 com `db_role_safe: fail`, porque o servidor de
 * teste só tem o usuário privilegiado — prova ponta a ponta que a API RECUSA ficar "pronta" quando
 * conectada como superusuário.
 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';
import { startPgliteServer } from '@mc360/db/testing';

const dist = fileURLToPath(new URL('../dist/server.js', import.meta.url));
if (!existsSync(dist)) {
  console.error('dist/server.js não existe: rode o build da API antes (pnpm build).');
  process.exit(1);
}

const freePort = () =>
  new Promise<number>((resolve, reject) => {
    const s = createServer();
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address() as { port: number };
      s.close(() => resolve(port));
    });
    s.on('error', reject);
  });

const db = await startPgliteServer();
const port = await freePort();
const child = spawn(process.execPath, [dist], {
  env: {
    ...process.env,
    MC_ENV: 'test',
    API_HOST: '127.0.0.1',
    API_PORT: String(port),
    DATABASE_URL: db.url,
    MC_EXPECTED_SCHEMA: '0008',
    LOG_LEVEL: 'silent',
  },
  stdio: ['ignore', 'inherit', 'inherit'],
});

const failures: string[] = [];
const check = (ok: boolean, what: string) => {
  console.log(`${ok ? '✔' : '✖'} ${what}`);
  if (!ok) failures.push(what);
};

try {
  const base = `http://127.0.0.1:${port}`;
  let up = false;
  for (let i = 0; i < 100 && !up; i++) {
    try {
      up = (await fetch(`${base}/healthz`)).ok;
    } catch {
      await new Promise((r) => setTimeout(r, 100));
    }
  }
  check(up, 'bundle sobe e /healthz responde 200');

  const ready = await fetch(`${base}/readyz`);
  const body = (await ready.json()) as {
    status: string;
    checks: Record<string, string>;
    schemaVersion: string;
  };
  check(
    ready.status === 503 && body.status === 'not_ready',
    '/readyz = 503 com conexão privilegiada',
  );
  check(
    body.checks.db === 'ok' && body.checks.schema === 'ok',
    'banco responde e o esquema está na versão exigida',
  );
  check(
    body.checks.db_role_safe === 'fail',
    'papel de conexão inseguro (superusuário) é detectado',
  );
  check(body.schemaVersion === '0008', 'versão do esquema lida pelo runtime = 0008');

  // CLI de migração/seed do MESMO artefato (job de deploy), com migrações e dados como na imagem.
  const migrateJs = fileURLToPath(new URL('../dist/migrate.js', import.meta.url));
  const cliEnv = {
    ...process.env,
    MC_ENV: 'test',
    DATABASE_URL_MIGRATOR: db.url,
    MC_MIGRATIONS_DIR: fileURLToPath(new URL('../../../packages/db/migrations/', import.meta.url)),
    MC_DATA_DIR: fileURLToPath(new URL('../../../data/', import.meta.url)),
  };
  /** Executa o CLI SEM bloquear o processo (que também hospeda o PostgreSQL de teste). */
  const runCli = (env: NodeJS.ProcessEnv, ...args: string[]) =>
    new Promise<{ status: number | null; stdout: string; stderr: string }>((resolve) => {
      const proc = spawn(process.execPath, [migrateJs, ...args], { env });
      let stdout = '';
      let stderr = '';
      proc.stdout.on('data', (d) => (stdout += d));
      proc.stderr.on('data', (d) => (stderr += d));
      proc.on('close', (status) => resolve({ status, stdout, stderr }));
    });
  const cli = (...args: string[]) => runCli(cliEnv, ...args);
  const status = await cli('status');
  check(
    status.status === 0 && /pendentes: 0/.test(status.stdout),
    'migrate.js status: nenhuma migração pendente',
  );
  const seeded = await cli('seed', '--with-test-city');
  check(
    seeded.status === 0 && /seed concluído/.test(seeded.stdout),
    'migrate.js seed: Teixeira de Freitas + cidade de teste',
  );
  const prod = await runCli({ ...cliEnv, MC_ENV: 'production' }, 'seed', '--with-test-city');
  check(
    prod.status !== 0 && /nunca é criada em produção/.test(prod.stderr),
    'seed recusa cidade de teste em produção',
  );
  const down = await runCli({ ...cliEnv, MC_ENV: 'production' }, 'down');
  check(
    down.status !== 0 && /proibido em produção/.test(down.stderr),
    'down é recusado em produção',
  );

  const headers = (await fetch(`${base}/v1/version`)).headers;
  check(
    headers.get('x-content-type-options') === 'nosniff' && !headers.has('x-powered-by'),
    'cabeçalhos de segurança presentes',
  );
} finally {
  child.kill('SIGTERM');
  await db.close();
}

if (failures.length > 0) {
  console.error(`\n${failures.length} verificação(ões) falharam.`);
  process.exit(1);
}
console.log('\nSmoke do bundle da API: OK');
process.exit(0);
