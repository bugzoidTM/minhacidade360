/**
 * Mapa-base do Explorer (F1B-03): o MESMO recorte PMTiles/OpenStreetMap do guia (ADR 0003), servido pela nossa origem
 * em /tiles, desenhado como vetores no Cesium. Nenhum serviço de imagem, terreno ou 3D de terceiros.
 *
 *  - área toda do recorte em z12: vias principais, água e manchas urbanas;
 *  - em volta do foco (onde estão as empresas) em z14: todas as ruas, quadras, praças e os prédios mapeados.
 * Prédio sem altura no OSM recebe 6 m e é contado como "altura estimada" (o crédito avisa). O recorte não é alterado
 * nem misturado com dados das empresas (leitura da ODbL aceita pelo dono).
 */
import { VectorTile, type VectorTileFeature } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';
import { PMTiles } from 'pmtiles';

export type Lnglat = [number, number];

export interface Via {
  classe: 'principal' | 'local' | 'caminho';
  pontos: Lnglat[];
}
export interface Area {
  tipo: 'agua' | 'verde' | 'urbana' | 'comercial';
  aneis: Lnglat[][];
}
export interface Predio {
  aneis: Lnglat[][];
  altura: number;
  estimada: boolean;
}
export interface DadosMapaBase {
  vias: Via[];
  areas: Area[];
  predios: Predio[];
  ladrilhos: number;
  bytes: number;
}

const ALTURA_PADRAO = 6;

export function lon2x(lon: number, z: number) {
  return Math.floor(((lon + 180) / 360) * 2 ** z);
}
export function lat2y(lat: number, z: number) {
  const r = (lat * Math.PI) / 180;
  return Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z);
}

/** Ladrilhos (x, y) do nível z que cobrem o retângulo [oeste, sul, leste, norte]. */
export function ladrilhosDoRetangulo(
  [oeste, sul, leste, norte]: [number, number, number, number],
  z: number,
): [number, number][] {
  const out: [number, number][] = [];
  for (let x = lon2x(oeste, z); x <= lon2x(leste, z); x++)
    for (let y = lat2y(norte, z); y <= lat2y(sul, z); y++) out.push([x, y]);
  return out;
}

const CLASSE_VIA: Record<string, Via['classe']> = {
  highway: 'principal',
  major_road: 'principal',
  minor_road: 'local',
  path: 'caminho',
};
const TIPO_AREA: Record<string, Area['tipo']> = {
  water: 'agua',
  river: 'agua',
  lake: 'agua',
  park: 'verde',
  wood: 'verde',
  forest: 'verde',
  grass: 'verde',
  pitch: 'verde',
  meadow: 'verde',
  residential: 'urbana',
  commercial: 'comercial',
  retail: 'comercial',
};

type Geo = { type: string; coordinates: unknown };

function linhas(g: Geo): Lnglat[][] {
  if (g.type === 'LineString') return [g.coordinates as Lnglat[]];
  if (g.type === 'MultiLineString') return g.coordinates as Lnglat[][];
  return [];
}
function poligonos(g: Geo): Lnglat[][][] {
  if (g.type === 'Polygon') return [g.coordinates as Lnglat[][]];
  if (g.type === 'MultiPolygon') return g.coordinates as Lnglat[][][];
  return [];
}

/** Converte um ladrilho vetorial já decodificado nas nossas listas (puro: testável sem navegador). */
export function extrair(
  vt: VectorTile,
  x: number,
  y: number,
  z: number,
  detalhado: boolean,
  out: Pick<DadosMapaBase, 'vias' | 'areas' | 'predios'>,
) {
  const cada = (camada: string, fn: (f: VectorTileFeature, g: Geo) => void) => {
    const layer = vt.layers[camada];
    if (!layer) return;
    for (let i = 0; i < layer.length; i++) {
      const f = layer.feature(i);
      fn(f, f.toGeoJSON(x, y, z).geometry as Geo);
    }
  };
  cada('roads', (f, g) => {
    const classe = CLASSE_VIA[String(f.properties.kind)];
    if (!classe || (!detalhado && classe !== 'principal')) return;
    for (const pontos of linhas(g)) if (pontos.length > 1) out.vias.push({ classe, pontos });
  });
  for (const camada of ['water', 'landuse']) {
    cada(camada, (f, g) => {
      const tipo =
        TIPO_AREA[String(f.properties.kind)] ?? (camada === 'water' ? 'agua' : undefined);
      // Na visão ampla (z12) só a água: as quadras de lá repetiriam as do detalhe (z14) e custam caro de montar.
      if (!tipo || (!detalhado && tipo !== 'agua')) return;
      for (const aneis of poligonos(g)) out.areas.push({ tipo, aneis });
    });
  }
  if (!detalhado) return;
  cada('buildings', (f, g) => {
    if (f.properties.kind !== 'building') return; // "address" = só número de casa
    const h = Number(f.properties.height);
    const estimada = !(h > 0);
    for (const aneis of poligonos(g))
      out.predios.push({ aneis, altura: estimada ? ALTURA_PADRAO : Math.min(h, 200), estimada });
  });
}

/**
 * Lê o recorte: `url` do .pmtiles (mesma origem), `foco` = [lon, lat] do centro urbano, `raioGraus` do detalhe.
 * Ladrilho ausente ou com erro é pulado (o recorte pode não cobrir tudo).
 */
export async function carregarMapaBase(
  url: string,
  foco: Lnglat,
  { raioGraus = 0.035, signal }: { raioGraus?: number; signal?: AbortSignal } = {},
): Promise<DadosMapaBase> {
  const arquivo = new PMTiles(url);
  const cab = await arquivo.getHeader();
  const tudo: [number, number, number, number] = [cab.minLon, cab.minLat, cab.maxLon, cab.maxLat];
  const perto: [number, number, number, number] = [
    foco[0] - raioGraus,
    foco[1] - raioGraus,
    foco[0] + raioGraus,
    foco[1] + raioGraus,
  ];
  const dados: DadosMapaBase = { vias: [], areas: [], predios: [], ladrilhos: 0, bytes: 0 };
  const pedidos: [number, number, number, boolean][] = [
    ...ladrilhosDoRetangulo(tudo, 12).map(
      ([x, y]) => [12, x, y, false] as [number, number, number, boolean],
    ),
    ...ladrilhosDoRetangulo(perto, 14).map(
      ([x, y]) => [14, x, y, true] as [number, number, number, boolean],
    ),
  ];
  // Todos os pedidos de uma vez (o navegador enfileira; com HTTP/2 vão juntos) e cada ladrilho é decodificado assim
  // que chega — sem esperar "lotes" (em rede lenta a espera por lote dominava o tempo).
  await Promise.all(
    pedidos.map(async ([z, x, y, detalhado]) => {
      let t;
      try {
        t = await arquivo.getZxy(z, x, y, signal);
      } catch {
        return;
      }
      if (!t || signal?.aborted) return;
      dados.ladrilhos++;
      dados.bytes += t.data.byteLength;
      extrair(new VectorTile(new PbfReader(new Uint8Array(t.data))), x, y, z, detalhado, dados);
    }),
  );
  signal?.throwIfAborted();
  return dados;
}
