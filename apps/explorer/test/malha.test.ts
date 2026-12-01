/**
 * Malhas prontas do mapa-base (F1B-09): o que o worker entrega à cena.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { VectorTile } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';
import { PMTiles } from 'pmtiles';
import { describe, expect, it } from 'vitest';
import {
  ALTURA_PREDIO_PADRAO,
  ConstrutorDeMalhas,
  ecef,
  ladrilhos,
  lerLadrilho,
  triangular,
  type Lnglat,
} from '../src/cena/malha';

const quadrado = (lon: number, lat: number, d: number): Lnglat[] => [
  [lon, lat],
  [lon + d, lat],
  [lon + d, lat + d],
  [lon, lat + d],
  [lon, lat],
];

describe('malhas do mapa-base', () => {
  it('ECEF no elipsoide WGS84 (o mesmo do Cesium)', () => {
    const p: number[] = [];
    ecef(0, 0, 0, p);
    expect(p[0]).toBeCloseTo(6378137, 3);
    expect(p[1]).toBeCloseTo(0, 6);
    ecef(0, 90, 0, p);
    expect(p[5]).toBeCloseTo(6356752.314, 2); // raio polar
  });

  it('triangula polígono com buraco e ignora o degenerado', () => {
    const t = triangular([quadrado(-39.74, -17.54, 0.002), quadrado(-39.7395, -17.5395, 0.001)]);
    expect(t).not.toBeNull();
    expect(t!.vertices).toHaveLength(8); // 4 + 4 (sem o ponto repetido de fechamento)
    expect(t!.indices.length).toBe(8 * 3); // quadrado com buraco = 8 triângulos
    expect(
      triangular([
        [
          [-39.7, -17.5],
          [-39.7, -17.5],
        ],
      ]),
    ).toBeNull();
  });

  it('linhas viram pares de índices; vias principais ficam à parte (linha larga)', () => {
    const c = new ConstrutorDeMalhas();
    c.adicionarVia('local', [
      [-39.74, -17.54],
      [-39.739, -17.54],
      [-39.738, -17.541],
    ]);
    c.adicionarVia('principal', [
      [-39.75, -17.55],
      [-39.74, -17.55],
    ]);
    const { lote, transferiveis } = c.finalizar();
    expect(lote.linhas['via-local']!.indices).toEqual(Uint32Array.from([0, 1, 1, 2]));
    expect(lote.linhas['via-local']!.posicoes.length).toBe(9);
    expect(lote.viasPrincipais).toHaveLength(1);
    expect(lote.contagem.vias).toBe(2);
    expect(transferiveis.length).toBeGreaterThan(0);
  });

  it('prédio: teto + uma parede por aresta, com normais', () => {
    const c = new ConstrutorDeMalhas();
    c.adicionarPredio([quadrado(-39.74, -17.54, 0.0002)], 12, false);
    const m = c.finalizar().lote.triangulos.predio!;
    // teto: 4 vértices, 2 triângulos; paredes: 4 × (4 vértices, 2 triângulos)
    expect(m.posicoes.length / 3).toBe(4 + 16);
    expect(m.indices.length / 3).toBe(2 + 8);
    expect(m.normais!.length).toBe(m.posicoes.length);
    for (let i = 0; i < m.normais!.length; i += 3)
      expect(Math.hypot(m.normais![i]!, m.normais![i + 1]!, m.normais![i + 2]!)).toBeCloseTo(1, 5);
  });

  it('ladrilhos que cobrem um retângulo (Teixeira de Freitas, z14)', () => {
    const l = ladrilhos([-39.7419, -17.5395, -39.7419, -17.5395], 14);
    expect(l).toEqual([[6383, 9003]]);
    expect(ladrilhos([-39.78, -17.57, -39.7, -17.5], 14).length).toBeLessThan(40);
  });

  const RECORTE = join(import.meta.dirname, '..', '.cache', 'tiles', 'teixeira-de-freitas.pmtiles');
  it.runIf(existsSync(RECORTE))(
    'ladrilho REAL do recorte vira malhas (quando o recorte foi baixado)',
    async () => {
      const buf = readFileSync(RECORTE);
      const arquivo = new PMTiles({
        getKey: () => 'local',
        getBytes: async (o: number, l: number) => ({
          data: buf.buffer.slice(buf.byteOffset + o, buf.byteOffset + o + l) as ArrayBuffer,
        }),
      });
      const t = (await arquivo.getZxy(14, 6383, 9003))!;
      const c = new ConstrutorDeMalhas();
      lerLadrilho(new VectorTile(new PbfReader(new Uint8Array(t.data))), 6383, 9003, 14, true, c);
      const { lote } = c.finalizar();
      expect(lote.contagem.vias).toBeGreaterThan(100);
      expect(lote.linhas['via-local']!.indices.length).toBeGreaterThan(400);
      expect(lote.triangulos['area-urbana']?.indices.length ?? 0).toBeGreaterThan(0);
      expect(ALTURA_PREDIO_PADRAO).toBe(6);
    },
  );
});
