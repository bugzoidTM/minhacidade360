/** Utilitários do mapa público (F1-03a): janela visível → consulta de pins, pins → GeoJSON, ordem da lista. */
import type { MapPinsResponse } from '@mc360/contracts';

export type MapPin = MapPinsResponse['pins'][number];
/** [oeste, sul, leste, norte] em graus. */
export type Bbox = [number, number, number, number];

/** Máximo de pins por janela (a API aceita até 1000; acima disso pedimos para aproximar). */
export const PIN_LIMIT = 500;

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

/**
 * Janela arredondada PARA FORA em 4 casas (~11 m): pequenos arrastos repetem a mesma consulta (cache do navegador
 * e da API) e a janela nunca encolhe a ponto de perder um pin da borda. Também corta o que sai do globo.
 */
export function roundBbox([w, s, e, n]: Bbox): Bbox {
  const f = 1e4;
  return [
    clamp(Math.floor(w * f) / f, -180, 180),
    clamp(Math.floor(s * f) / f, -90, 90),
    clamp(Math.ceil(e * f) / f, -180, 180),
    clamp(Math.ceil(n * f) / f, -90, 90),
  ];
}

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/** Parâmetros da consulta de pins com os MESMOS filtros da lista (texto e categoria). */
export function pinsQuery(bbox: Bbox, q?: string, category?: string): string {
  const p = new URLSearchParams({ bbox: roundBbox(bbox).join(','), limit: String(PIN_LIMIT) });
  const text = q?.trim().slice(0, 80);
  if (text) p.set('q', text);
  if (category && SLUG.test(category)) p.set('category', category);
  return p.toString();
}

/** Pins → GeoJSON para a fonte agrupada do MapLibre (só o necessário: slug, nome, se é aproximado). */
export function pinsToCollection(pins: readonly MapPin[]) {
  return {
    type: 'FeatureCollection' as const,
    features: pins.map((p) => ({
      type: 'Feature' as const,
      properties: { slug: p.slug, name: p.name, aproximada: p.precision === 'aproximada' },
      geometry: { type: 'Point' as const, coordinates: [p.lng, p.lat] },
    })),
  };
}

/** Lista da área do mapa em ordem alfabética (pt-BR, sem diferenciar acento/caixa). */
export const sortForList = (pins: readonly MapPin[]): MapPin[] =>
  [...pins].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR', { sensitivity: 'base' }));

/** Link da lista/mapa preservando os filtros. */
export function filtersHref(base: string, q?: string, category?: string): string {
  const p = new URLSearchParams();
  if (q) p.set('q', q);
  if (category) p.set('categoria', category);
  const s = p.toString();
  return s ? `${base}?${s}` : base;
}
