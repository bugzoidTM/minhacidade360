#!/usr/bin/env node
/**
 * O MapLibre GL JS 6 carrega o código do mapa num Web Worker a partir de arquivos separados que os
 * empacotadores (Turbopack) não resolvem. Servimos o worker da NOSSA origem (compatível com a CSP
 * `worker-src 'self'`, sem CDN). Os arquivos são copiados de node_modules para public/vendor/maplibre
 * (pasta gerada, ignorada pelo Git) antes de `dev` e `build`.
 */
import { copyFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const dist = join(dirname(require.resolve('maplibre-gl/package.json')), 'dist');
const target = resolve(fileURLToPath(new URL('../public/vendor/maplibre', import.meta.url)));

mkdirSync(target, { recursive: true });
// O worker é autossuficiente (os arquivos *-shared do pacote 6.20 vêm vazios e não são usados).
copyFileSync(join(dist, 'maplibre-gl-worker.mjs'), join(target, 'maplibre-gl-worker.mjs'));
console.log(`[web] worker do MapLibre copiado para ${target}`);
