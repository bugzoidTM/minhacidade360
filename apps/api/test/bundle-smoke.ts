/**
 * Smoke do BUNDLE DE PRODUÇÃO: sobe `dist/server.js` (o mesmo arquivo que vai na imagem) contra um
 * PostgreSQL por protocolo de rede e confere os endpoints. Roda no `pnpm verify` depois do build.
 *
 * Resultado esperado: /healthz = 200 e /readyz = 503 com `db_role_safe: fail`, porque o servidor de
 * teste só tem o usuário privilegiado — prova ponta a ponta que a API RECUSA ficar "pronta" quando
 * conectada como superusuário.
 */
import { spawn } from 'node:child_process';
import { existsSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';
import { loadMigrations } from '@mc360/db';
import { startPgliteServer } from '@mc360/db/testing';

/** Última migração do repositório (o runtime precisa ler exatamente esta versão). */
const HEAD = loadMigrations().at(-1)!.id;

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
    MC_EXPECTED_SCHEMA: HEAD,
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
  check(body.schemaVersion === HEAD, `versão do esquema lida pelo runtime = ${HEAD}`);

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
  const runScript = (script: string, env: NodeJS.ProcessEnv, ...args: string[]) =>
    new Promise<{ status: number | null; stdout: string; stderr: string }>((resolve) => {
      const proc = spawn(process.execPath, [script, ...args], { env });
      let stdout = '';
      let stderr = '';
      proc.stdout.on('data', (d) => (stdout += d));
      proc.stderr.on('data', (d) => (stderr += d));
      proc.on('close', (status) => resolve({ status, stdout, stderr }));
    });
  const runCli = (env: NodeJS.ProcessEnv, ...args: string[]) => runScript(migrateJs, env, ...args);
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

  // Importador (ETL) do MESMO artefato: recusas de segurança e uma carga sintética idempotente.
  const etlJs = fileURLToPath(new URL('../dist/etl.js', import.meta.url));
  const etlEnv = { ...process.env, MC_ENV: 'test', DATABASE_URL_WORKER: db.url };
  const real = await runScript(etlJs, etlEnv, 'importar', '--cidade', '9999996');
  check(
    real.status !== 0 && /BLOQUEADA/.test(real.stderr),
    'importar: carga REAL do CNPJ recusada sem autorização',
  );
  const synthProd = await runScript(
    etlJs,
    { ...etlEnv, MC_ENV: 'production' },
    'importar',
    '--cidade',
    '9999996',
    '--sintetico',
  );
  check(
    synthProd.status !== 0 && /nunca entram no banco de produção/.test(synthProd.stderr),
    'importar: dados sintéticos recusados em produção',
  );
  const load = (...extra: string[]) =>
    runScript(
      etlJs,
      etlEnv,
      'importar',
      '--cidade',
      '9999996',
      '--sintetico',
      '--count',
      '300',
      ...extra,
    );
  const first = await load();
  const firstReport = /concluído: (\{.*\})/.exec(first.stdout)?.[1];
  const firstJson = firstReport ? (JSON.parse(firstReport) as Record<string, number>) : null;
  check(
    first.status === 0 &&
      firstJson !== null &&
      (firstJson.inserted ?? 0) > 50 &&
      firstJson.unchanged === 0,
    `importar --sintetico: grava candidatos (${firstJson?.inserted ?? '?'} novos)`,
  );
  const second = await load();
  const secondReport = /concluído: (\{.*\})/.exec(second.stdout)?.[1];
  const secondJson = secondReport ? (JSON.parse(secondReport) as Record<string, number>) : null;
  check(
    second.status === 0 &&
      secondJson !== null &&
      secondJson.inserted === 0 &&
      secondJson.updated === 0 &&
      secondJson.unchanged === firstJson?.inserted,
    'importar --sintetico: reexecução não duplica nada (idempotente)',
  );

  // Autenticação do MESMO artefato: o CLI do operador cria o 1º administrador e a API empacotada autentica.
  const authJs = fileURLToPath(new URL('../dist/auth.js', import.meta.url));
  const pwFile = join(tmpdir(), `mc360-smoke-pw-${process.pid}`);
  writeFileSync(pwFile, 'cavalo bateria grampo certo\n', { mode: 0o600 });
  try {
    const created = await runScript(
      authJs,
      { ...cliEnv, MC_NEW_PASSWORD_FILE: pwFile },
      'criar-usuario',
      '--email',
      'admin-smoke@exemplo.test',
      '--nome',
      'Admin Smoke',
    );
    check(
      created.status === 0 &&
        /usuário criado \(administrador\)/.test(created.stdout) &&
        !/cavalo/.test(created.stdout + created.stderr),
      'auth.js criar-usuario: 1º administrador criado, senha nunca na saída',
    );
    const asJson = { 'content-type': 'application/json' };
    const good = await fetch(`${base}/v1/auth/login`, {
      method: 'POST',
      headers: asJson,
      body: JSON.stringify({
        email: 'admin-smoke@exemplo.test',
        password: 'cavalo bateria grampo certo',
      }),
    });
    const goodBody = (await good.json()) as { mfa?: { state?: string; complete?: boolean } };
    check(
      good.status === 200 &&
        goodBody.mfa?.state === 'cadastro_obrigatorio' &&
        goodBody.mfa.complete === false &&
        /HttpOnly/.test(good.headers.get('set-cookie') ?? ''),
      'API empacotada: login do administrador exige cadastrar o 2º fator, cookie HttpOnly',
    );
    const bad = await fetch(`${base}/v1/auth/login`, {
      method: 'POST',
      headers: asJson,
      body: JSON.stringify({
        email: 'admin-smoke@exemplo.test',
        password: 'senha errada de propósito',
      }),
    });
    check(bad.status === 401, 'API empacotada: senha errada => 401');
    const weak = await runScript(
      authJs,
      { ...cliEnv, MC_NEW_PASSWORD_FILE: pwFile },
      'criar-usuario',
      '--email',
      'admin-smoke@exemplo.test',
      '--nome',
      'Outro',
    );
    check(weak.status !== 0, 'auth.js criar-usuario recusa e-mail já cadastrado');
    const purge = await runScript(authJs, cliEnv, 'limpar-evidencias', '--dias', '90');
    check(
      purge.status === 0 && /documentos de prova apagados: 0/.test(purge.stdout),
      'auth.js limpar-evidencias roda (migração 0014 e 0015 aplicadas no bundle)',
    );
    const records = await runScript(authJs, cliEnv, 'limpar-registros', '--meses', '12');
    check(
      records.status === 0 && /retenção de 12 meses: 0 correção/.test(records.stdout),
      'auth.js limpar-registros roda (retenção de 12 meses, migração 0018 no bundle)',
    );
    const mailTest = await runScript(authJs, cliEnv, 'testar-email', '--para', 'a@b.cd');
    check(
      mailTest.status !== 0 && /Defina MC_SMTP_HOST/.test(mailTest.stderr),
      'auth.js testar-email existe e recusa rodar sem SMTP configurado',
    );
  } finally {
    rmSync(pwFile, { force: true });
  }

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
