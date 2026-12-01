import {
  SCENE_DOCUMENT_VERSION,
  buildPlaybackQueue,
  playSceneQueue,
  resolveCameraMove,
  sampleCameraMove,
  validateSceneDocument,
  type PlaybackAdapter,
} from '@gev/director/playback.js';
import { describe, expect, it } from 'vitest';
import type { Pin } from '../src/api';
import { avaliarCapacidade } from '../src/capacidade';
import { cenaDeVoo, cenaDoTour, poseOlhandoPara } from '../src/cena/roteiro';
import { ladrilhosDoRetangulo, lat2y, lon2x } from '../src/cena/mapaBase';

const pin = (
  slug: string,
  category: string,
  lng: number,
  lat: number,
  precision: 'exata' | 'aproximada' = 'exata',
): Pin => ({
  id: '00000000-0000-4000-8000-000000000000',
  slug,
  name: slug,
  lat,
  lng,
  precision,
  category,
});

describe('roteiros de câmera = documentos de cena do God’s Eye View', () => {
  const geral = poseOlhandoPara([-39.7419, -17.5395], { alt: 4200, heading: 12, pitch: -48 });

  it('poseOlhandoPara recua a câmera para o alvo ficar no centro (sul do alvo olhando para o norte)', () => {
    const p = poseOlhandoPara([-39.74, -17.54], { alt: 300, heading: 0, pitch: -45 });
    expect(p.lon).toBeCloseTo(-39.74, 6);
    expect(p.lat).toBeCloseTo(-17.54 - 300 / 111_320, 6); // tan(45°) = 1 ⇒ recua 300 m
  });

  it('voo simples passa no validador do original e é interpolado pela curva dele', () => {
    const para = poseOlhandoPara([-39.73, -17.53], { alt: 300, heading: 30, pitch: -35 });
    const cena = cenaDeVoo(geral, para, 2.5);
    expect(() =>
      validateSceneDocument({ version: SCENE_DOCUMENT_VERSION, scenes: [cena] }),
    ).not.toThrow();
    const mov = resolveCameraMove(cena, cena.shots[0]!)!;
    expect(sampleCameraMove(mov, 0).alt).toBeCloseTo(geral.alt);
    expect(sampleCameraMove(mov, 1).alt).toBeCloseTo(300);
    const meio = sampleCameraMove(mov, 0.5);
    expect(meio.alt).toBeLessThan(geral.alt);
    expect(meio.alt).toBeGreaterThan(300);
  });

  it('tour: uma empresa por categoria (exata primeiro), até 8, e volta à visão geral', () => {
    const pins = [
      pin('a1', 'alimentacao', -39.75, -17.54, 'aproximada'),
      pin('a2', 'alimentacao', -39.74, -17.54),
      pin('b1', 'beleza', -39.73, -17.53),
      ...Array.from({ length: 10 }, (_, i) => pin(`c${i}`, `cat-${i}`, -39.7 + i * 0.001, -17.5)),
    ];
    const cena = cenaDoTour(geral, pins);
    expect(() =>
      validateSceneDocument({ version: SCENE_DOCUMENT_VERSION, scenes: [cena] }),
    ).not.toThrow();
    const ids = cena.shots.map((s) => s.id);
    expect(ids).toHaveLength(9); // 8 empresas + volta
    expect(ids.at(-1)).toBe('fim');
    expect(ids).toContain('a2'); // a exata ganha da aproximada
    expect(ids).not.toContain('a1');
  });

  it('o executor do original toca as tomadas na ordem e para quando cancelado', async () => {
    const cena = cenaDoTour(geral, [pin('x', 'a', -39.74, -17.54), pin('y', 'b', -39.73, -17.53)]);
    const fila = buildPlaybackQueue([cena], cena.id, { single: true });
    const vistas: string[] = [];
    const controle = new AbortController();
    const nada = () => undefined;
    const adapter: PlaybackAdapter = {
      selectShot: ({ shot }) => void vistas.push(shot.id),
      applyVisual: nada,
      applyLayers: nada,
      travel: nada,
      settle: nada,
      hold: ({ shot }) => {
        if (shot.id === 'y') controle.abort();
      },
      completeShot: nada,
      releaseScene: () => true,
    };
    const r = await playSceneQueue(fila, { token: { signal: controle.signal }, adapter });
    expect(vistas).toEqual(['x', 'y']);
    expect(r.status).toBe('cancelled');
  });
});

describe('aparelho (fallback para o guia)', () => {
  it('3D só com WebGL2, sem pedido de versão leve, sem economia de dados e com memória', () => {
    expect(avaliarCapacidade({ webgl2: true, pedidoLeve: false })).toEqual({ tresD: true });
    expect(avaliarCapacidade({ webgl2: true, pedidoLeve: true })).toMatchObject({
      motivo: 'pedido-leve',
    });
    expect(avaliarCapacidade({ webgl2: false, pedidoLeve: false })).toMatchObject({
      motivo: 'sem-webgl2',
    });
    expect(
      avaliarCapacidade({ webgl2: true, pedidoLeve: false, economiaDeDados: true }),
    ).toMatchObject({
      motivo: 'economia-de-dados',
    });
    expect(avaliarCapacidade({ webgl2: true, pedidoLeve: false, memoriaGb: 1 })).toMatchObject({
      motivo: 'pouca-memoria',
    });
    expect(
      avaliarCapacidade({ webgl2: true, pedidoLeve: false, memoriaGb: 4, nucleos: 2 }),
    ).toEqual({ tresD: true });
  });
});

describe('ladrilhos do recorte', () => {
  it('converte coordenadas no índice de ladrilho (Teixeira de Freitas, z14)', () => {
    expect(lon2x(-39.7419, 14)).toBe(6383);
    expect(lat2y(-17.5395, 14)).toBe(9003);
  });
  it('lista os ladrilhos que cobrem um retângulo', () => {
    const l = ladrilhosDoRetangulo([-39.78, -17.57, -39.7, -17.5], 14);
    expect(l.length).toBeGreaterThan(4);
    expect(l.length).toBeLessThan(40);
  });
});
