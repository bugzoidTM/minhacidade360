/**
 * Mapa-base com ruas (F1-03b, ADR 0003 opção A; leitura da ODbL aceita pelo dono em 29/11/2026).
 *
 * O arquivo de ruas é um recorte do OpenStreetMap (build da Protomaps) SEM alteração, servido pelo NOSSO domínio em
 * /tiles/ — nenhum terceiro no caminho do visitante. Os dados das empresas NÃO entram nele (vêm da API e são
 * desenhados por cima), então a regra de compartilhamento da ODbL alcança só o recorte, que fica disponível para
 * baixar (LEIAME.txt). Atribuição "© OpenStreetMap" sempre visível.
 */
import { layers, namedFlavor } from '@protomaps/basemaps';
import type { StyleSpecification } from 'maplibre-gl';

export interface Basemap {
  /** Caminho do recorte da cidade (mesma origem), ex.: /tiles/teixeira-de-freitas.pmtiles */
  tiles: string;
  /** Caminho base das fontes e ícones, ex.: /tiles */
  assets: string;
}

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/**
 * Cidades com recorte publicado (variável MC_BASEMAP_CIDADES, separada por vírgula). Cidade fora da lista = mapa
 * simplificado de antes (sem ruas). Lido no servidor.
 */
export function basemapFor(citySlug: string, env: string | undefined): Basemap | null {
  const list = (env ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter((s) => SLUG.test(s));
  return list.includes(citySlug) && SLUG.test(citySlug)
    ? { tiles: `/tiles/${citySlug}.pmtiles`, assets: '/tiles' }
    : null;
}

export const BASEMAP_ATTRIBUTION =
  '<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap</a>' +
  ' · <a href="/tiles/LEIAME.txt" target="_blank" rel="noopener">recorte (ODbL)</a> · Protomaps';

/**
 * Estilo do MapLibre com o mapa-base claro da Protomaps, em português, SEM a camada de pontos de interesse do OSM
 * (lojas, serviços): no guia os únicos pontos são as empresas cadastradas — misturar confundiria o visitante.
 */
export function basemapStyle(b: Basemap, origin: string): StyleSpecification {
  const abs = (path: string) => `${origin.replace(/\/+$/, '')}${path}`;
  return {
    version: 8,
    glyphs: abs(`${b.assets}/fonts/{fontstack}/{range}.pbf`),
    sprite: abs(`${b.assets}/sprites/v4/light`),
    sources: {
      protomaps: {
        type: 'vector',
        url: `pmtiles://${abs(b.tiles)}`,
        attribution: BASEMAP_ATTRIBUTION,
      },
    },
    layers: layers('protomaps', namedFlavor('light'), { lang: 'pt' }).filter(
      (l) => l.id !== 'pois',
    ),
  } as StyleSpecification;
}
