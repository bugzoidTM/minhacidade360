// @vitest-environment node
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const root = resolve(fileURLToPath(new URL('../..', import.meta.url)));

function walk(dir: string, found: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === '.next' || name === 'dist') continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, found);
    else found.push(path);
  }
  return found;
}

describe('scripts de infraestrutura', () => {
  const shellScripts = walk(join(root, 'infra')).filter((f) => f.endsWith('.sh'));

  it('existem os scripts esperados', () => {
    const names = shellScripts.map((f) => f.split(/[\\/]/).pop());
    expect(names).toEqual(
      expect.arrayContaining(['backup.sh', 'restore-test.sh', '10-papeis.sh', 'entrypoint-api.sh']),
    );
  });

  it.each(shellScripts.map((f) => [f.slice(root.length + 1), f] as const))(
    '%s: terminações LF (nada de CRLF, que quebra o shebang na VPS) e sintaxe válida',
    (_name, file) => {
      expect(readFileSync(file, 'utf8')).not.toContain('\r');
      const bash = spawnSync('bash', ['-n', file], { encoding: 'utf8' });
      expect(bash.status, bash.stderr).toBe(0);
    },
  );

  it('backup e restauração nunca embutem segredo e exigem chave externa', () => {
    const backup = readFileSync(join(root, 'infra/backup/backup.sh'), 'utf8');
    expect(backup).toContain(': "${BACKUP_KEY_FILE:?');
    expect(backup).toMatch(/aes-256-cbc -pbkdf2/);
    expect(backup).toContain('set -euo pipefail');
    const restore = readFileSync(join(root, 'infra/backup/restore-test.sh'), 'utf8');
    expect(restore).toContain('sha256sum -c');
    expect(restore).toContain('relrowsecurity');
  });

  it('a stack de staging não contém senhas e usa secrets externos, rede interna e limites', () => {
    const stack = readFileSync(join(root, 'infra/compose/stack.staging.yml'), 'utf8');
    expect(stack).not.toMatch(/PASSWORD:\s*[^\s_]/); // só *_FILE
    expect(stack).toContain('internal: true');
    expect(stack).toContain('external: true');
    const block = (service: string, next: string) =>
      stack.slice(stack.indexOf(`\n  ${service}:`), stack.indexOf(`\n  ${next}:`));
    for (const [service, next] of [
      ['db', 'api'],
      ['api', 'web'],
      ['web', 'tiles'],
    ] as const)
      expect(block(service, next), service).toMatch(/limits:/);
    // Auditoria da Etapa 3 (01/12/2026): a API NÃO tem roteador no Traefik — o /api/v1 público passa pelo repasse do
    // site — e só confia na rede do stack (MC_INTERNAL_NETS obrigatória no deploy).
    const api = block('api', 'web');
    // Promovido a produção em 02/12/2026 (dono): um deploy novo do stack não volta sozinho ao rótulo de "fictícias".
    expect(api).toContain('MC_ENV: ${MC_ENV:-production}');
    expect(block('web', 'tiles')).toContain('MC_ENV: ${MC_ENV:-production}');
    expect(api).toContain("traefik.enable: 'false'");
    expect(api).toContain('MC_INTERNAL_NETS: ${MC_INTERNAL_NETS:?');
    expect(stack).not.toContain('PathPrefix(`/api');
    expect(stack).not.toContain('traefik.http.routers.mc360-api');
    // HTTPS obrigatório no navegador (HSTS) no guia e nos mapas
    expect(stack).toContain('mc360-hsts.headers.stsSeconds');
    expect(block('web', 'tiles')).toMatch(/routers\.mc360-web\.middlewares: .*mc360-hsts/);
    expect(stack).toMatch(/routers\.mc360-tiles\.middlewares: mc360-hsts/);
    // o banco NÃO é publicado fora da rede interna
    const dbBlock = stack.slice(stack.indexOf('\n  db:'), stack.indexOf('\n  api:'));
    expect(dbBlock).not.toContain('ports:');
    expect(dbBlock).not.toContain('Nutef');
    // Troca de imagem sem queda (missão F1C): API e guia sobem a tarefa nova antes de derrubar a antiga e voltam
    // sozinhos se a nova não ficar saudável. O banco (com estado) não: dois Postgres no mesmo volume corromperia.
    for (const [service, next] of [
      ['api', 'web'],
      ['web', 'tiles'],
    ] as const) {
      expect(block(service, next), service).toContain(
        'update_config: { order: start-first, failure_action: rollback',
      );
      expect(block(service, next), service).toContain('rollback_config: { order: start-first }');
    }
    expect(dbBlock).not.toContain('start-first');
  });
});

describe('YAML da infraestrutura', () => {
  const yamls = walk(join(root, 'infra')).filter((f) => /.ya?ml$/.test(f));

  it.each(yamls.map((f) => [f.slice(root.length + 1), f] as const))(
    '%s: sintaxe YAML válida',
    async (_name, file) => {
      const prettier = await import('prettier');
      await expect(
        prettier.format(readFileSync(file, 'utf8'), { parser: 'yaml' }),
      ).resolves.toBeTypeOf('string');
    },
  );
});

describe('sonda de disponibilidade (infra/monitoring/probe.mjs)', () => {
  let server: Server;
  let base = '';
  beforeAll(async () => {
    server = createServer((req, res) => {
      res.statusCode = req.url === '/ok' ? 200 : req.url === '/lento' ? 200 : 500;
      if (req.url === '/lento') return void setTimeout(() => res.end('ok'), 1500);
      res.end('x');
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  });
  afterAll(() => new Promise<void>((r) => server.close(() => r())));

  /** Assíncrono de propósito: spawnSync travaria o processo que hospeda o servidor de teste. */
  const probe = (...args: string[]) =>
    new Promise<{ status: number | null; stdout: string }>((resolve) => {
      const proc = spawn(process.execPath, [join(root, 'infra/monitoring/probe.mjs'), ...args], {
        env: { ...process.env, PROBE_TIMEOUT_MS: '400' },
      });
      let stdout = '';
      proc.stdout.on('data', (d) => (stdout += d));
      proc.on('close', (status) => resolve({ status, stdout }));
    });

  it('alvo saudável: exit 0 e JSON por alvo', async () => {
    const r = await probe(`web=${base}/ok`);
    expect(r.status).toBe(0);
    const lines = r.stdout
      .trim()
      .split('\n')
      .map((l) => JSON.parse(l));
    expect(lines[0]).toMatchObject({ target: 'web', ok: true, status: 200 });
    expect(lines[1]).toEqual({ resumo: { alvos: 1, falhas: 0 } });
  });

  it('HTTP 500, timeout e conexão recusada falham com exit 1', async () => {
    const r = await probe(`a=${base}/erro`, `b=${base}/lento`, 'c=http://127.0.0.1:1/x');
    expect(r.status).toBe(1);
    const lines = r.stdout
      .trim()
      .split('\n')
      .map((l) => JSON.parse(l));
    expect(lines[0]).toMatchObject({ target: 'a', ok: false, status: 500 });
    expect(lines[1]).toMatchObject({ target: 'b', ok: false, status: 0 });
    expect(lines[2]).toMatchObject({ target: 'c', ok: false, status: 0 });
    expect(lines[3]).toEqual({ resumo: { alvos: 3, falhas: 3 } });
  });

  it('sem alvos é erro de uso (exit 2)', async () => {
    expect((await probe()).status).toBe(2);
  });
});

describe('git e line endings', () => {
  it('o repositório declara eol=lf para .sh e .sql', () => {
    const attrs = readFileSync(join(root, '.gitattributes'), 'utf8');
    expect(attrs).toMatch(/\*\.sh text eol=lf/);
    expect(attrs).toMatch(/\*\.sql text eol=lf/);
    expect(execFileSync('git', ['--version'], { encoding: 'utf8' })).toMatch(/git version/);
  });
});
