/**
 * Roteiros de câmera no formato de DOCUMENTO DE CENA do God's Eye View (versão 7: âncoras + tomadas + movimento
 * explícito). Puro (sem Cesium): testável em Node e validado pelo próprio validador do original.
 */
import type { Pose, Scene, Shot } from '@gev/director/playback.js';
import type { Pin } from '../api';
import type { Lnglat } from './mapaBase';

const M_POR_GRAU = 111_320;
const rad = (g: number) => (g * Math.PI) / 180;

/** Pose da câmera que enquadra um ponto: recua na direção oposta ao rumo, na altura pedida. */
export function poseOlhandoPara(
  [lon, lat]: Lnglat,
  { alt, heading, pitch }: { alt: number; heading: number; pitch: number },
): Pose {
  const d = alt / Math.tan(rad(-pitch));
  const h = rad(heading);
  return {
    lat: lat - (d * Math.cos(h)) / M_POR_GRAU,
    lon: lon - (d * Math.sin(h)) / (M_POR_GRAU * Math.cos(rad(lat))),
    alt,
    heading,
    pitch,
    roll: 0,
  };
}

const ancora = (id: string, p: Pose, title?: string) => ({
  id,
  ...(title ? { title } : {}),
  lat: p.lat,
  lon: p.lon,
  alt: p.alt,
  altitudeReference: 'ellipsoid' as const,
});
const orientacao = (p: Pose) => ({ heading: p.heading, pitch: p.pitch, roll: 0 });

/** Documento de cena (formato do God's Eye View) de um voo simples de `de` até `para`. */
export function cenaDeVoo(de: Pose, para: Pose, durationSec: number, holdSec = 0): Scene {
  return {
    id: 'voo',
    title: 'Voo',
    anchors: [ancora('de', de), ancora('para', para)],
    shots: [
      {
        id: 'voo',
        durationSec,
        holdSec,
        camera: { anchorId: 'para', ...orientacao(para) },
        move: { from: { anchorId: 'de', ...orientacao(de) }, easing: 'cubic-in-out' },
      },
    ],
  };
}

/** Tour da cidade: visão geral → uma empresa por categoria (até 8) → visão geral. */
export function cenaDoTour(visaoGeral: Pose, pins: Pin[]): Scene {
  const escolhidos: Pin[] = [];
  const vistas = new Set<string>();
  for (const p of [...pins].sort(
    (a, b) => (a.precision === 'exata' ? -1 : 1) - (b.precision === 'exata' ? -1 : 1),
  )) {
    const cat = p.category ?? '-';
    if (vistas.has(cat)) continue;
    vistas.add(cat);
    escolhidos.push(p);
    if (escolhidos.length === 8) break;
  }
  escolhidos.sort((a, b) => a.lng - b.lng);
  const poses = escolhidos.map((p, i) =>
    poseOlhandoPara([p.lng, p.lat], { alt: 320, heading: (i * 40) % 360, pitch: -32 }),
  );
  const anchors = [
    ancora('geral', visaoGeral, 'Visão geral'),
    ...escolhidos.map((p, i) => ancora(`e-${p.slug}`, poses[i]!, p.name)),
  ];
  const shots: Shot[] = [];
  let anterior = { id: 'geral', pose: visaoGeral };
  escolhidos.forEach((p, i) => {
    const pose = poses[i]!;
    shots.push({
      id: p.slug,
      title: p.name,
      durationSec: 4,
      holdSec: 3,
      camera: { anchorId: `e-${p.slug}`, ...orientacao(pose) },
      move: {
        from: { anchorId: anterior.id, ...orientacao(anterior.pose) },
        easing: 'cubic-in-out',
      },
    });
    anterior = { id: `e-${p.slug}`, pose };
  });
  shots.push({
    id: 'fim',
    title: 'Visão geral',
    durationSec: 4,
    holdSec: 0,
    camera: { anchorId: 'geral', ...orientacao(visaoGeral) },
    move: { from: { anchorId: anterior.id, ...orientacao(anterior.pose) }, easing: 'cubic-in-out' },
  });
  return { id: 'tour', title: 'Tour da cidade', anchors, shots };
}

export const esperar = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve) => {
    if (ms <= 0 || signal?.aborted) return resolve();
    const t = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => (clearTimeout(t), resolve()), { once: true });
  });

export const distanciaKm = (a: Pose, b: Pose) => {
  const dLat = (b.lat - a.lat) * 111.32;
  const dLon = (b.lon - a.lon) * 111.32 * Math.cos(rad((a.lat + b.lat) / 2));
  return Math.hypot(dLat, dLon, (b.alt - a.alt) / 1000);
};
