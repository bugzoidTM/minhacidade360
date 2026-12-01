#!/usr/bin/env node
/**
 * Antes do dev/build do Explorer:
 *  1. copia os arquivos estáticos do CesiumJS (workers, WASM, texturas) para public/cesium — o Cesium os carrega da
 *     NOSSA origem (CESIUM_BASE_URL), nunca de CDN;
 *  2. só para dev/teste: baixa uma vez o recorte de ruas público (ODbL, o mesmo do guia) para .cache/tiles. Em
 *     produção quem serve /tiles é o serviço mc360_tiles. Sem rede, segue sem o recorte (o Explorer funciona sem ruas).
 */
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const cesiumBuild = join(dirname(require.resolve('cesium/package.json')), 'Build', 'Cesium');

// Só o que o Explorer usa: sem a caixa de céu padrão (o céu é o do God's Eye View), ícones maki e reflexo de lente.
const FORA = ['SkyBox', 'maki', 'LensFlare', 'waterNormals.jpg', 'waterNormalsSmall.jpg'];
const destinoCesium = join(raiz, 'public', 'cesium');
rmSync(destinoCesium, { recursive: true, force: true });
for (const pasta of ['Workers', 'ThirdParty', 'Assets', 'Widgets']) {
  cpSync(join(cesiumBuild, pasta), join(destinoCesium, pasta), {
    recursive: true,
    filter: (origem) => !FORA.some((nome) => origem.split(/[\\/]/).includes(nome)),
  });
}
console.log('preparar: arquivos do Cesium em public/cesium');

const RECORTES = (process.env.MC_EXPLORER_RECORTES ?? 'teixeira-de-freitas')
  .split(',')
  .filter(Boolean);
const ORIGEM = process.env.MC_EXPLORER_RECORTE_ORIGEM ?? 'https://minhacidade360.nutef.com/tiles';
const cache = join(raiz, '.cache', 'tiles');
mkdirSync(cache, { recursive: true });
for (const nome of [...RECORTES.map((r) => `${r}.pmtiles`), 'LEIAME.txt']) {
  const alvo = join(cache, nome);
  if (existsSync(alvo) || process.env.MC_EXPLORER_SEM_RECORTE === '1') continue;
  try {
    const r = await fetch(`${ORIGEM}/${nome}`, { signal: AbortSignal.timeout(60_000) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    writeFileSync(alvo, Buffer.from(await r.arrayBuffer()));
    console.log(`preparar: recorte ${nome} baixado (${ORIGEM})`);
  } catch (e) {
    console.warn(`preparar: sem o recorte ${nome} (${e.message}); o Explorer abre sem ruas`);
  }
}
