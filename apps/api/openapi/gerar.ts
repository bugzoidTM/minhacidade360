/**
 * Grava `docs/api/openapi.json` (F1-T1). Rodar depois de mudar rota ou esquema:
 *   pnpm --filter @mc360/api run openapi
 * O teste `test/openapi.test.ts` reprova se o arquivo ficar desatualizado.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildOpenApi } from './spec';

export const OPENAPI_FILE = fileURLToPath(
  new URL('../../../docs/api/openapi.json', import.meta.url),
);

export const renderOpenApi = () => `${JSON.stringify(buildOpenApi(), null, 2)}\n`;

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  mkdirSync(new URL('../../../docs/api/', import.meta.url), { recursive: true });
  writeFileSync(OPENAPI_FILE, renderOpenApi());
  console.log(`OpenAPI gravado em ${OPENAPI_FILE}`);
}
