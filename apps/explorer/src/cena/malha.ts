/**
 * Malhas prontas do mapa-base (otimização para celular, F1B-09). Roda no WORKER do Explorer (`mapaBase.worker.ts`):
 * decodifica os ladrilhos do recorte e já entrega, por classe, vértices em coordenadas do globo (ECEF, WGS84) e índices
 * de linhas/triângulos. A thread principal só embrulha cada classe num único primitivo do Cesium — em vez de milhares
 * de geometrias que o Cesium montaria uma a uma (era o que custava ~13 s num celular de entrada).
 *
 * Puro: sem DOM e sem Cesium (testável em Node). O dado é o MESMO recorte do guia, processado no próprio aparelho —
 * nenhum arquivo derivado do OpenStreetMap é gerado nem distribuído (leitura da ODbL aceita pelo dono, ADR 0003).
 */
import earcut from 'earcut';
import type { VectorTile, VectorTileFeature } from '@mapbox/vector-tile';

export type Lnglat = [number, number];

export type ClasseLinha = 'via-local' | 'via-caminho';
export type ClasseTriangulo =
  'area-agua' | 'area-verde' | 'area-urbana' | 'area-comercial' | 'predio' | 'predio-estimado';

export interface Malha {
  /** x, y, z em metros (ECEF) */
  posicoes: Float64Array;
  indices: Uint32Array;
  /** só nos prédios (sombreamento das paredes e do teto) */
  normais?: Float32Array;
}

export interface Lote {
  linhas: Partial<Record<ClasseLinha, Malha>>;
  triangulos: Partial<Record<ClasseTriangulo, Malha>>;
  /** vias principais: linhas largas (o Cesium faz a largura em pixels); lon, lat, lon, lat… */
  viasPrincipais: Float64Array[];
  contagem: { vias: number; areas: number; predios: number };
}

/* ------------------------------------------------------------------ WGS84 → ECEF (o mesmo elipsoide do Cesium) */

const A = 6378137;
const E2 = 6.69437999014e-3;
const RAD = Math.PI / 180;

export function ecef(lon: number, lat: number, h: number, out: number[]) {
  const l = lon * RAD;
  const f = lat * RAD;
  const sf = Math.sin(f);
  const cf = Math.cos(f);
  const n = A / Math.sqrt(1 - E2 * sf * sf);
  out.push((n + h) * cf * Math.cos(l), (n + h) * cf * Math.sin(l), (n * (1 - E2) + h) * sf);
}

/** Normal "para cima" (geodésica) num ponto. */
function cima(lon: number, lat: number): [number, number, number] {
  const l = lon * RAD;
  const f = lat * RAD;
  return [Math.cos(f) * Math.cos(l), Math.cos(f) * Math.sin(l), Math.sin(f)];
}

/* ------------------------------------------------------------------ classificação (as mesmas regras de antes) */

const CLASSE_VIA: Record<string, 'principal' | 'local' | 'caminho'> = {
  highway: 'principal',
  major_road: 'principal',
  minor_road: 'local',
  path: 'caminho',
};
const TIPO_AREA: Record<string, 'agua' | 'verde' | 'urbana' | 'comercial'> = {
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
const ALTURA_AREA = { agua: 0.6, verde: 0.4, urbana: 0.2, comercial: 0.2 } as const;
const ALTURA_VIA = { local: 1.5, caminho: 1 } as const;
export const ALTURA_PREDIO_PADRAO = 6;

interface Acumulador {
  pos: number[];
  idx: number[];
  nor?: number[];
}
const novo = (normais = false): Acumulador => ({
  pos: [],
  idx: [],
  ...(normais ? { nor: [] } : {}),
});

export class ConstrutorDeMalhas {
  private readonly linhas = new Map<ClasseLinha, Acumulador>();
  private readonly tris = new Map<ClasseTriangulo, Acumulador>();
  private readonly principais: Float64Array[] = [];
  private readonly contagem = { vias: 0, areas: 0, predios: 0 };

  private linha(c: ClasseLinha) {
    let a = this.linhas.get(c);
    if (!a) this.linhas.set(c, (a = novo()));
    return a;
  }
  private tri(c: ClasseTriangulo) {
    let a = this.tris.get(c);
    if (!a) this.tris.set(c, (a = novo(c.startsWith('predio'))));
    return a;
  }

  adicionarVia(classe: 'principal' | 'local' | 'caminho', pontos: Lnglat[]) {
    if (pontos.length < 2) return;
    this.contagem.vias++;
    if (classe === 'principal') {
      this.principais.push(Float64Array.from(pontos.flat()));
      return;
    }
    const a = this.linha(classe === 'local' ? 'via-local' : 'via-caminho');
    const base = a.pos.length / 3;
    for (const [lo, la] of pontos) ecef(lo, la, ALTURA_VIA[classe], a.pos);
    for (let i = 0; i < pontos.length - 1; i++) a.idx.push(base + i, base + i + 1);
  }

  /** Polígono (anel externo + buracos) triangulado no plano local; vértices na altura dada. */
  adicionarArea(tipo: 'agua' | 'verde' | 'urbana' | 'comercial', aneis: Lnglat[][]) {
    const t = triangular(aneis);
    if (!t) return;
    this.contagem.areas++;
    const a = this.tri(`area-${tipo}`);
    const base = a.pos.length / 3;
    for (const [lo, la] of t.vertices) ecef(lo, la, ALTURA_AREA[tipo], a.pos);
    for (const i of t.indices) a.idx.push(base + i);
  }

  /** Prédio extrudado: teto triangulado + paredes (sem chão). */
  adicionarPredio(aneis: Lnglat[][], altura: number, estimada: boolean) {
    const t = triangular(aneis);
    if (!t) return;
    this.contagem.predios++;
    const a = this.tri(estimada ? 'predio-estimado' : 'predio');
    const nor = a.nor!;
    const [clon, clat] = t.vertices[0]!;
    const up = cima(clon, clat);
    // teto
    let base = a.pos.length / 3;
    for (const [lo, la] of t.vertices) {
      ecef(lo, la, altura, a.pos);
      nor.push(...up);
    }
    for (const i of t.indices) a.idx.push(base + i);
    // paredes: um quadrilátero por aresta de cada anel (a aparência vira a face para a câmera, então a ordem não importa)
    for (const anel of aneis) {
      const pts = fechadoSemRepetir(anel);
      for (let i = 0; i < pts.length; i++) {
        const p = pts[i]!;
        const q = pts[(i + 1) % pts.length]!;
        const v: number[] = [];
        ecef(p[0], p[1], 0, v);
        ecef(q[0], q[1], 0, v);
        ecef(q[0], q[1], altura, v);
        ecef(p[0], p[1], altura, v);
        // normal horizontal: aresta × cima
        const ex = v[3]! - v[0]!;
        const ey = v[4]! - v[1]!;
        const ez = v[5]! - v[2]!;
        let nx = ey * up[2] - ez * up[1];
        let ny = ez * up[0] - ex * up[2];
        let nz = ex * up[1] - ey * up[0];
        const len = Math.hypot(nx, ny, nz) || 1;
        nx /= len;
        ny /= len;
        nz /= len;
        base = a.pos.length / 3;
        a.pos.push(...v);
        for (let k = 0; k < 4; k++) nor.push(nx, ny, nz);
        a.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
      }
    }
  }

  finalizar(): { lote: Lote; transferiveis: ArrayBuffer[] } {
    const transferiveis: ArrayBuffer[] = [];
    const embalar = (a: Acumulador): Malha => {
      const m: Malha = { posicoes: Float64Array.from(a.pos), indices: Uint32Array.from(a.idx) };
      transferiveis.push(m.posicoes.buffer as ArrayBuffer, m.indices.buffer as ArrayBuffer);
      if (a.nor) {
        m.normais = Float32Array.from(a.nor);
        transferiveis.push(m.normais.buffer as ArrayBuffer);
      }
      return m;
    };
    const lote: Lote = {
      linhas: {},
      triangulos: {},
      viasPrincipais: this.principais,
      contagem: { ...this.contagem },
    };
    for (const [c, a] of this.linhas) if (a.idx.length) lote.linhas[c] = embalar(a);
    for (const [c, a] of this.tris) if (a.idx.length) lote.triangulos[c] = embalar(a);
    for (const v of this.principais) transferiveis.push(v.buffer as ArrayBuffer);
    return { lote, transferiveis };
  }
}

/** Anel sem o último ponto repetido (o GeoJSON fecha o anel repetindo o primeiro). */
function fechadoSemRepetir(anel: Lnglat[]): Lnglat[] {
  const n = anel.length;
  if (n > 1 && anel[0]![0] === anel[n - 1]![0] && anel[0]![1] === anel[n - 1]![1])
    return anel.slice(0, -1);
  return anel;
}

/**
 * Triangula um polígono com buracos (earcut) num plano local (lon escalada pelo cosseno da latitude, para não
 * distorcer). Devolve os vértices em lon/lat e os índices; `null` se o polígono for degenerado.
 */
export function triangular(aneis: Lnglat[][]): { vertices: Lnglat[]; indices: number[] } | null {
  const limpos = aneis.map(fechadoSemRepetir).filter((a) => a.length >= 3);
  if (!limpos.length || limpos[0]!.length < 3) return null;
  const k = Math.cos(limpos[0]![0]![1] * RAD);
  const plano: number[] = [];
  const buracos: number[] = [];
  const vertices: Lnglat[] = [];
  limpos.forEach((anel, i) => {
    if (i > 0) buracos.push(vertices.length);
    for (const p of anel) {
      plano.push(p[0] * k, p[1]);
      vertices.push(p);
    }
  });
  const indices = earcut(plano, buracos, 2);
  return indices.length ? { vertices, indices } : null;
}

type Geo = { type: string; coordinates: unknown };
const linhasDe = (g: Geo): Lnglat[][] =>
  g.type === 'LineString'
    ? [g.coordinates as Lnglat[]]
    : g.type === 'MultiLineString'
      ? (g.coordinates as Lnglat[][])
      : [];
const poligonosDe = (g: Geo): Lnglat[][][] =>
  g.type === 'Polygon'
    ? [g.coordinates as Lnglat[][]]
    : g.type === 'MultiPolygon'
      ? (g.coordinates as Lnglat[][][])
      : [];

/**
 * Lê um ladrilho do recorte para o construtor. `detalhado` = ladrilho z14 perto das empresas (ruas locais, quadras,
 * prédios); senão = visão ampla (só vias principais e água).
 */
export function lerLadrilho(
  vt: VectorTile,
  x: number,
  y: number,
  z: number,
  detalhado: boolean,
  c: ConstrutorDeMalhas,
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
    for (const pontos of linhasDe(g)) c.adicionarVia(classe, pontos);
  });
  for (const camada of ['water', 'landuse']) {
    cada(camada, (f, g) => {
      const tipo =
        TIPO_AREA[String(f.properties.kind)] ?? (camada === 'water' ? 'agua' : undefined);
      if (!tipo || (!detalhado && tipo !== 'agua')) return;
      for (const aneis of poligonosDe(g)) c.adicionarArea(tipo, aneis);
    });
  }
  if (!detalhado) return;
  cada('buildings', (f, g) => {
    if (f.properties.kind !== 'building') return; // "address" = só número de casa
    const h = Number(f.properties.height);
    const estimada = !(h > 0);
    for (const aneis of poligonosDe(g))
      c.adicionarPredio(aneis, estimada ? ALTURA_PREDIO_PADRAO : Math.min(h, 200), estimada);
  });
}

/** Ladrilhos (x, y) do nível z que cobrem o retângulo [oeste, sul, leste, norte]. */
export function ladrilhos([oeste, sul, leste, norte]: [number, number, number, number], z: number) {
  const x = (lon: number) => Math.floor(((lon + 180) / 360) * 2 ** z);
  const y = (lat: number) => {
    const r = (lat * Math.PI) / 180;
    return Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z);
  };
  const out: [number, number][] = [];
  for (let i = x(oeste); i <= x(leste); i++)
    for (let j = y(norte); j <= y(sul); j++) out.push([i, j]);
  return out;
}
