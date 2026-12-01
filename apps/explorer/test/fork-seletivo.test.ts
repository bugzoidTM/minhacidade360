/**
 * Fork seletivo do God's Eye View (ADR 0016, F1B-02): vendor/ confere com o manifesto (nada editado à mão), tem o
 * LICENSE do original, nenhum caminho vetado (vigilância, dado não comercial, serviço pago) e só importa o Cesium.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error -- script .mjs sem tipos
import { especificadores, verificar } from '../scripts/sincronizar-gev.mjs';

const raiz = join(import.meta.dirname, '..');
const vendor = join(raiz, 'vendor', 'gods-eye-view');
const config = JSON.parse(readFileSync(join(raiz, 'gev.config.json'), 'utf8')) as {
  vetos: string[];
  externasPermitidas: string[];
};

const listar = (pasta: string): string[] =>
  readdirSync(pasta).flatMap((n) => {
    const abs = join(pasta, n);
    return statSync(abs).isDirectory() ? listar(abs) : [abs];
  });

describe('fork seletivo do God’s Eye View', () => {
  it('vendor/ confere com o manifesto (commit fixado, SHA-256 por arquivo, LICENSE presente)', () => {
    expect(verificar()).toEqual([]);
  });

  it('a licença MIT do original está lá, com o aviso de copyright', () => {
    const licenca = readFileSync(join(vendor, 'LICENSE'), 'utf8');
    expect(licenca).toMatch(/^MIT License/);
    expect(licenca).toContain('Copyright (c) 2026 Bilawal Sidhu');
  });

  it('nenhum arquivo copiado importa pacote além do Cesium', () => {
    for (const arq of listar(join(vendor, 'src')).filter((a) => /\.m?js$/.test(a))) {
      const externos = (especificadores(readFileSync(arq, 'utf8')) as string[]).filter(
        (s) => !s.startsWith('.'),
      );
      for (const e of externos)
        expect(config.externasPermitidas, `${arq} importa ${e}`).toContain(e.split('/')[0]);
    }
  });

  it('a lista de vetos pega as camadas de vigilância do original', () => {
    for (const caminho of [
      'src/layers/cctv/index.js',
      'src/layers/alpr/source.js',
      'src/layers/flights/records.js',
      'src/layers/vessels/index.js',
      'src/voice/realtimeController.js',
      'src/data/local_data/telegeography_submarine_cables/x.json',
    ])
      expect(
        config.vetos.some((v) => caminho.toLowerCase().includes(v.toLowerCase())),
        caminho,
      ).toBe(true);
  });

  it('o código do Explorer só usa o God’s Eye View pelo alias @gev (nunca caminho solto para vendor/src)', () => {
    for (const arq of listar(join(raiz, 'src')).filter((a) => /\.(ts|vue)$/.test(a))) {
      const texto = readFileSync(arq, 'utf8');
      expect(texto, arq).not.toMatch(/from ['"][./]*vendor\/gods-eye-view\/src/);
    }
  });
});
