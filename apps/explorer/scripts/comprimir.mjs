#!/usr/bin/env node
/**
 * Depois do `vite build`: grava ao lado de cada arquivo de texto/binário compressível de dist/ a versão .gz em nível
 * máximo. O nginx do Explorer entrega o .gz pronto (`gzip_static on`) — menos bytes no celular e nenhum custo de CPU
 * por pedido na VPS. Imagens já comprimidas (webp/png/jpg) ficam como estão.
 */
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { constants, gzipSync } from 'node:zlib';

const dist = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const COMPRESSIVEL = /\.(js|mjs|css|json|wasm|svg|html|txt|xml|glsl)$/;

let antes = 0;
let depois = 0;
let arquivos = 0;
function percorrer(pasta) {
  for (const nome of readdirSync(pasta)) {
    const abs = join(pasta, nome);
    if (statSync(abs).isDirectory()) {
      percorrer(abs);
      continue;
    }
    if (!COMPRESSIVEL.test(nome)) continue;
    const dado = readFileSync(abs);
    if (dado.length < 1024) continue;
    const gz = gzipSync(dado, { level: constants.Z_BEST_COMPRESSION });
    if (gz.length >= dado.length * 0.95) continue;
    writeFileSync(`${abs}.gz`, gz);
    antes += dado.length;
    depois += gz.length;
    arquivos++;
  }
}
percorrer(dist);
console.log(
  `comprimir: ${arquivos} arquivos, ${(antes / 1048576).toFixed(2)} MB → ${(depois / 1048576).toFixed(2)} MB (.gz)`,
);
