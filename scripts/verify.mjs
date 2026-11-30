#!/usr/bin/env node
/**
 * Portão único de qualidade: o MESMO conjunto roda local e no CI.
 *   node scripts/verify.mjs                 tudo
 *   node scripts/verify.mjs --only test     só os passos citados (separados por vírgula)
 *   node scripts/verify.mjs --skip build    tudo menos os citados
 * Resultado em tabela e em .data/verify-last.json (evidência para docs/qa).
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const STEPS = [
  ['lint', ['run', 'lint']],
  ['format', ['run', 'format']],
  ['typecheck', ['run', 'typecheck']],
  ['test', ['run', 'test']],
  ['build', ['run', 'build']],
  // E2E no navegador (Playwright) contra a API local e o site do build acima: precisa do passo build.
  ['e2e', ['--filter', '@mc360/e2e', 'run', 'e2e']],
  ['smoke', ['--filter', '@mc360/api', 'exec', 'tsx', 'test/bundle-smoke.ts']],
  ['secrets', ['run', 'audit:secrets']],
  ['licenses', ['run', 'audit:licenses']],
];

const arg = (name) => {
  const i = process.argv.indexOf(name);
  return i >= 0 ? (process.argv[i + 1] ?? '').split(',').filter(Boolean) : null;
};
const only = arg('--only');
const skip = arg('--skip') ?? [];
const selected = STEPS.filter(([name]) => (only ? only.includes(name) : !skip.includes(name)));

const results = [];
for (const [name, args] of selected) {
  process.stdout.write(`\n▶ ${name}\n`);
  const started = Date.now();
  const run = spawnSync('pnpm', args, {
    cwd: root,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
  results.push({
    step: name,
    ok: run.status === 0,
    seconds: Math.round((Date.now() - started) / 100) / 10,
  });
  if (run.status !== 0 && process.argv.includes('--bail')) break;
}

console.log('\n──────── resumo ────────');
for (const r of results)
  console.log(`${r.ok ? '✔' : '✖'} ${r.step.padEnd(10)} ${String(r.seconds).padStart(6)} s`);
mkdirSync(resolve(root, '.data'), { recursive: true });
writeFileSync(
  resolve(root, '.data/verify-last.json'),
  JSON.stringify({ at: new Date().toISOString(), node: process.version, results }, null, 2),
);
process.exit(results.every((r) => r.ok) ? 0 : 1);
