#!/usr/bin/env node
// Falha (exit 1) se houver segredo versionável no repositório. Imprime arquivo:linha:regra, nunca o valor.
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { scanRepo } from './lib/varredura-segredos.mjs';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const { scanned, findings } = scanRepo(root);
if (findings.length > 0) {
  console.error(`✖ ${findings.length} possível(is) segredo(s) em ${scanned} arquivos:`);
  for (const f of findings) console.error(`  ${f.file}:${f.line}  [${f.rule}]`);
  console.error(
    'Remova do Git (e REVOGUE o segredo, pois já pode ter vazado). Falso positivo de teste: marque a linha com check-secrets:allow.',
  );
  process.exit(1);
}
console.log(`✔ nenhum segredo encontrado (${scanned} arquivos verificados)`);
