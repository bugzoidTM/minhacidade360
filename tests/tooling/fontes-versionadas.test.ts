/**
 * Nenhum arquivo-fonte do produto pode estar ignorado pelo Git. Aconteceu em 28/11/2026: `auth/secrets.ts` casava
 * com `secrets.*` do .gitignore da raiz do El-OS, nunca foi commitado, e os testes locais passaram (o arquivo estava
 * no disco) — só o build limpo na VPS acusou. Este teste pega isso antes do commit.
 */
import { spawnSync } from 'node:child_process';
import { readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = join(__dirname, '..', '..');
const SKIP = new Set(['node_modules', 'dist', '.next', '.data', '.turbo', 'coverage', '.git']);
/**
 * Gerados ou copiados (ficam fora do Git de propósito): o worker do MapLibre e a cópia LOCAL do mapa-base (o oficial
 * mora na VPS, em /root/minhacidade360-tiles/publico — ver docs/runbooks/staging-deploy.md).
 */
const GENERATED_DIRS = new Set([
  'apps/web/public/vendor',
  'apps/web/public/tiles',
  // relatórios e rastros de falha do E2E (Playwright)
  'apps/e2e/test-results',
  'apps/e2e/playwright-report',
  // Explorer (F1B): arquivos do CesiumJS copiados do pacote e recorte de ruas baixado (scripts/preparar.mjs)
  'apps/explorer/public/cesium',
  'apps/explorer/.cache',
]);
const GENERATED_FILES = new Set(['apps/web/next-env.d.ts']);
const SOURCE = /\.(ts|tsx|mts|cts|mjs|cjs|js|sql|json|ya?ml|sh|css|md|html)$/;

function walk(dir: string, out: string[]): string[] {
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name)) continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) {
      // artefatos gerados que ficam fora do Git de propósito
      if (GENERATED_DIRS.has(relative(root, full).split(sep).join('/'))) continue;
      walk(full, out);
    } else if (SOURCE.test(name)) {
      const rel = relative(root, full).split(sep).join('/');
      if (!GENERATED_FILES.has(rel)) out.push(rel);
    }
  }
  return out;
}

describe('fontes versionadas', () => {
  it('nenhum arquivo-fonte do produto é ignorado pelo .gitignore', () => {
    const files = walk(root, []);
    expect(files.length).toBeGreaterThan(100);
    const res = spawnSync('git', ['check-ignore', '--stdin', '--no-index'], {
      cwd: root,
      input: files.join('\n'),
      encoding: 'utf8',
    });
    // código 1 = nenhum ignorado; 0 = há ignorados (e eles são listados na saída)
    expect(res.status === 1 ? [] : res.stdout.split('\n').filter(Boolean)).toEqual([]);
  });
});
