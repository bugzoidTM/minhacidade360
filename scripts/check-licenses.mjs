#!/usr/bin/env node
// Política de licenças (PRD §10: "não instalar dependências sem licença revisada").
// Falha se alguma dependência (produção ou desenvolvimento) tiver licença fora da lista sem exceção registrada.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { evaluate } from './lib/licenses.mjs';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const exceptions = JSON.parse(
  readFileSync(resolve(root, 'docs/licenses/excecoes.json'), 'utf8'),
).excecoes;

function list(scope) {
  const flag = scope === 'prod' ? '--prod' : '--dev';
  const out = execFileSync('pnpm', ['licenses', 'list', '--json', flag], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    shell: process.platform === 'win32',
  });
  return JSON.parse(out);
}

let failed = false;
for (const scope of ['prod', 'dev']) {
  const byLicense = list(scope);
  const total = Object.values(byLicense).reduce((n, pkgs) => n + pkgs.length, 0);
  const { problems, reviewed } = evaluate(byLicense, { scope, exceptions });
  console.log(
    `${problems.length === 0 ? '✔' : '✖'} ${scope === 'prod' ? 'produção' : 'desenvolvimento'}: ${total} pacotes, ${Object.keys(byLicense).length} licenças`,
  );
  for (const r of reviewed) console.log(`   ℹ ${r}`);
  for (const p of problems) console.error(`   ✖ ${p}`);
  if (problems.length > 0) failed = true;
}
process.exit(failed ? 1 : 0);
