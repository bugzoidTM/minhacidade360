/**
 * Geocodificação SEM serviço externo nem custo: pelo recorte próprio do OpenStreetMap (o mesmo PMTiles do
 * mapa-base, ODbL). ADR 0017.
 *
 * O resultado é SUGESTÃO de pin para o moderador conferir no mapa — nunca vai ao ar sozinho, e a precisão
 * gravada é no máximo "aproximada". O recorte de Teixeira de Freitas não tem número de casa (medido em
 * 01/12/2026: 0 pontos de endereço), então o melhor nível é "rua + bairro": o ponto da rua mais perto do
 * centro do bairro informado, com o raio provável do erro.
 *
 * Níveis (do melhor para o pior):
 *   poi        — o nome da empresa casa com um ponto de interesse do OSM perto da rua informada;
 *   rua_bairro — a rua existe e passa perto do bairro informado;
 *   rua        — a rua existe e é única na cidade, mas o bairro não ajudou;
 *   bairro     — só o bairro foi encontrado.
 */
import { closeSync, openSync, readSync } from 'node:fs';
import {
  chaveDeBairro,
  chaveDeLogradouro,
  editDistance,
  foldText,
  type NivelGeo,
} from '@mc360/domain';
import { VectorTile } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';
import { PMTiles, type RangeResponse, type Source } from 'pmtiles';

export interface Ponto {
  lat: number;
  lng: number;
}

export interface SugestaoDeLocal extends Ponto {
  nivel: NivelGeo;
  confianca: 'alta' | 'media' | 'baixa';
  /** Raio provável do erro, em metros. */
  raioM: number;
  /** O que casou, para o moderador entender a sugestão. Ex.: "rua+bairro", "rua_parcial", "poi". */
  metodo: string;
  /** osm-recorte = recorte próprio do OpenStreetMap (ODbL); cnes = coordenada do cadastro oficial. */
  fonte: 'osm-recorte' | 'cnes';
}

export interface EnderecoParaGeocodificar {
  logradouro: string | null;
  bairro: string | null;
  /** Nome da empresa (para casar com pontos de interesse do OSM). */
  nome?: string | null;
}

interface Trecho {
  tipo: string;
  nome: string;
  pontos: Ponto[];
  centro: Ponto;
  raioM: number;
}

/** Distância em metros (equirretangular: erro desprezível na escala de uma cidade). */
export function distanciaM(a: Ponto, b: Ponto): number {
  const lat = ((a.lat + b.lat) / 2) * (Math.PI / 180);
  const dx = (b.lng - a.lng) * Math.cos(lat) * 111_320;
  const dy = (b.lat - a.lat) * 110_540;
  return Math.hypot(dx, dy);
}

const PASSO_M = 40; // densificação das linhas: trechos retos longos não podem "quebrar" o agrupamento
const CELULA = 0.0025; // ~275 m: pontos do mesmo nome em células vizinhas são a mesma rua
const LONGE_DO_BAIRRO_M = 1500;
const PREFIXOS_DE_BAIRRO =
  /^(jardim|vila|parque|residencial|conjunto|loteamento|setor|bairro|nucleo|recanto) /;
const GENERICAS = new Set([
  'comercio',
  'comercial',
  'servicos',
  'loja',
  'ltda',
  'me',
  'epp',
  'eireli',
  'cia',
  'filial',
]);

function chaveDeNome(nome: string): string {
  return foldText(nome)
    .replace(/[^a-z0-9]+/g, ' ')
    .split(' ')
    .filter((p) => p && !GENERICAS.has(p))
    .join(' ');
}

export class IndiceGeo {
  private readonly brutas = new Map<string, Ponto[]>();
  private readonly bairros = new Map<string, Ponto[]>();
  private readonly pois: { chave: string; ponto: Ponto }[] = [];
  private trechos: Map<string, Trecho[]> | null = null;
  private porNome: Map<string, Trecho[]> | null = null;

  /** Uma linha (lista de vértices) de uma rua com nome. Pode ser chamada várias vezes para a mesma rua. */
  adicionarRua(nome: string, linha: readonly Ponto[]): void {
    const chave = chaveDeLogradouro(nome);
    if (!chave.nome || linha.length === 0) return;
    const k = `${chave.tipo}|${chave.nome}`;
    const lista = this.brutas.get(k) ?? [];
    this.brutas.set(k, lista);
    lista.push(linha[0]!);
    for (let i = 1; i < linha.length; i++) {
      const a = linha[i - 1]!;
      const b = linha[i]!;
      const passos = Math.floor(distanciaM(a, b) / PASSO_M);
      for (let s = 1; s <= passos; s++) {
        const t = s / (passos + 1);
        lista.push({ lat: a.lat + (b.lat - a.lat) * t, lng: a.lng + (b.lng - a.lng) * t });
      }
      lista.push(b);
    }
    this.trechos = null;
  }

  adicionarBairro(nome: string, ponto: Ponto): void {
    const k = chaveDeBairro(nome);
    if (!k) return;
    const lista = this.bairros.get(k) ?? [];
    // O mesmo ponto vem repetido na borda de ladrilhos vizinhos: não é outro bairro homônimo.
    if (lista.some((p) => distanciaM(p, ponto) < 300)) return;
    lista.push(ponto);
    this.bairros.set(k, lista);
  }

  adicionarPoi(nome: string, ponto: Ponto): void {
    const chave = chaveDeNome(nome);
    if (!chave || this.pois.some((p) => p.chave === chave && distanciaM(p.ponto, ponto) < 100))
      return;
    this.pois.push({ chave, ponto });
  }

  estatisticas(): { ruas: number; trechos: number; bairros: number; pois: number } {
    const trechos = this.preparar();
    return {
      ruas: trechos.size,
      trechos: [...trechos.values()].reduce((n, t) => n + t.length, 0),
      bairros: this.bairros.size,
      pois: this.pois.length,
    };
  }

  /** Agrupa os pontos de cada nome em trechos contíguos (ruas homônimas em bairros diferentes se separam). */
  private preparar(): Map<string, Trecho[]> {
    if (this.trechos) return this.trechos;
    const trechos = new Map<string, Trecho[]>();
    const porNome = new Map<string, Trecho[]>();
    for (const [k, pontos] of this.brutas) {
      const [tipo, nome] = k.split('|') as [string, string];
      const celulas = new Map<string, Ponto[]>();
      for (const p of pontos) {
        const c = `${Math.floor(p.lng / CELULA)}:${Math.floor(p.lat / CELULA)}`;
        const l = celulas.get(c) ?? [];
        l.push(p);
        celulas.set(c, l);
      }
      const vistas = new Set<string>();
      const grupos: Ponto[][] = [];
      for (const inicio of celulas.keys()) {
        if (vistas.has(inicio)) continue;
        const grupo: Ponto[] = [];
        const fila = [inicio];
        vistas.add(inicio);
        while (fila.length) {
          const c = fila.pop()!;
          grupo.push(...celulas.get(c)!);
          const [x, y] = c.split(':').map(Number) as [number, number];
          for (let dx = -1; dx <= 1; dx++)
            for (let dy = -1; dy <= 1; dy++) {
              const v = `${x + dx}:${y + dy}`;
              if (celulas.has(v) && !vistas.has(v)) {
                vistas.add(v);
                fila.push(v);
              }
            }
        }
        grupos.push(grupo);
      }
      const lista = grupos.map((g) => {
        const centro = {
          lat: g.reduce((s, p) => s + p.lat, 0) / g.length,
          lng: g.reduce((s, p) => s + p.lng, 0) / g.length,
        };
        return {
          tipo,
          nome,
          pontos: g,
          centro,
          raioM: Math.max(...g.map((p) => distanciaM(centro, p))),
        };
      });
      trechos.set(k, lista);
      porNome.set(nome, [...(porNome.get(nome) ?? []), ...lista]);
    }
    this.trechos = trechos;
    this.porNome = porNome;
    return trechos;
  }

  /**
   * Miolo da cidade: mediana dos pontos de bairro do recorte. O recorte é um retângulo e pega localidades vizinhas
   * (cada uma com o seu "Centro"); a mediana cai na cidade, que tem a maioria dos bairros.
   */
  private miolo(): Ponto | null {
    const todos = [...this.bairros.values()].flat();
    if (todos.length === 0) return null;
    const mediana = (v: number[]) => v.sort((a, b) => a - b)[Math.floor(v.length / 2)]!;
    return { lat: mediana(todos.map((p) => p.lat)), lng: mediana(todos.map((p) => p.lng)) };
  }

  /** Pontos possíveis do bairro (homônimos incluídos: quem desempata é a rua ou o miolo da cidade). */
  private acharBairro(nome: string | null): { pontos: Ponto[]; metodo: string } | null {
    if (!nome) return null;
    const k = chaveDeBairro(nome);
    if (!k) return null;
    const exato = this.bairros.get(k);
    if (exato) return { pontos: exato, metodo: 'bairro' };
    // "Jardim Caraípe" x "Caraípe", "Estancia Biquini" x "Estância Biquine", "Wilson Guimarães Soares" x
    // "Wilson Guimarães": vale só se UM nome de bairro casar.
    const semPrefixo = k.replace(PREFIXOS_DE_BAIRRO, '');
    const tokens = semPrefixo.split(' ');
    const parecidos = [...this.bairros.entries()].filter(([outro]) => {
      const o = outro.replace(PREFIXOS_DE_BAIRRO, '');
      if (o === semPrefixo) return true;
      if (semPrefixo.length >= 6 && editDistance(o, semPrefixo) <= 1) return true;
      const ot = o.split(' ');
      const [menor, maior] = ot.length < tokens.length ? [ot, tokens] : [tokens, ot];
      return (
        menor.length >= 2 && menor.length < maior.length && menor.every((t) => maior.includes(t))
      );
    });
    if (parecidos.length === 1) return { pontos: parecidos[0]![1], metodo: 'bairro_aproximado' };
    return null;
  }

  /** Sem rua para desempatar: o ponto do bairro mais perto do miolo da cidade (até 8 km). */
  private bairroNaCidade(pontos: Ponto[]): Ponto | null {
    if (pontos.length === 1) return pontos[0]!;
    const m = this.miolo();
    if (!m) return null;
    const perto = [...pontos].sort((a, b) => distanciaM(a, m) - distanciaM(b, m))[0]!;
    return distanciaM(perto, m) <= 8000 ? perto : null;
  }

  private acharRua(logradouro: string | null): { trechos: Trecho[]; metodo: string } | null {
    if (!logradouro) return null;
    const k = chaveDeLogradouro(logradouro);
    if (!k.nome) return null;
    const trechos = this.preparar();
    const porNome = this.porNome!;
    const exato = k.tipo ? trechos.get(`${k.tipo}|${k.nome}`) : undefined;
    if (exato) return { trechos: exato, metodo: 'rua' };
    const mesmoNome = porNome.get(k.nome);
    if (mesmoNome) return { trechos: mesmoNome, metodo: 'rua_outro_tipo' };
    // Erro de digitação ("Itanhem" x "Itanhaem") ou nome parcial ("Getulio Vargas" x "Presidente Getulio
    // Vargas"): só vale se UM nome da cidade casar.
    const tolerancia = k.nome.length >= 12 ? 2 : k.nome.length >= 6 ? 1 : 0;
    const tokens = new Set(k.nome.split(' '));
    const aproximados: string[] = [];
    const parciais: string[] = [];
    for (const nome of porNome.keys()) {
      if (tolerancia > 0 && editDistance(nome, k.nome) <= tolerancia) aproximados.push(nome);
      const outros = nome.split(' ');
      const menor = outros.length < tokens.size ? outros : [...tokens];
      const maior = new Set(outros.length < tokens.size ? tokens : outros);
      if (menor.length >= 2 && menor.every((t) => maior.has(t))) parciais.push(nome);
    }
    if (aproximados.length === 1)
      return { trechos: porNome.get(aproximados[0]!)!, metodo: 'rua_aproximada' };
    if (parciais.length === 1)
      return { trechos: porNome.get(parciais[0]!)!, metodo: 'rua_parcial' };
    return null;
  }

  private acharPoi(nome: string | null | undefined, perto: Ponto | null): Ponto | null {
    if (!nome) return null;
    const chave = chaveDeNome(nome);
    if (chave.split(' ').length < 2 && chave.length < 8) return null; // nome curto demais para casar
    const casam = this.pois.filter(
      (p) =>
        p.chave === chave ||
        (p.chave.split(' ').length >= 2 && ` ${chave} `.includes(` ${p.chave} `)) ||
        (chave.split(' ').length >= 2 && ` ${p.chave} `.includes(` ${chave} `)),
    );
    if (perto) {
      const proximos = casam.filter((p) => distanciaM(p.ponto, perto) <= 600);
      return proximos.length === 1 ? proximos[0]!.ponto : null;
    }
    return null;
  }

  geocodificar(e: EnderecoParaGeocodificar): SugestaoDeLocal | null {
    const bairro = this.acharBairro(e.bairro);
    const rua = this.acharRua(e.logradouro);
    let sugestao: SugestaoDeLocal | null = null;

    if (rua) {
      const metodoRua = rua.metodo;
      if (bairro) {
        let melhor: { p: Ponto; d: number; t: Trecho } | null = null;
        // Bairro homônimo (o "Centro" de cada localidade do recorte): vale o que fica perto da rua.
        for (const b of bairro.pontos)
          for (const t of rua.trechos)
            for (const p of t.pontos) {
              const d = distanciaM(p, b);
              if (!melhor || d < melhor.d) melhor = { p, d, t };
            }
        if (melhor && melhor.d <= LONGE_DO_BAIRRO_M) {
          sugestao = {
            ...melhor.p,
            nivel: 'rua_bairro',
            confianca: melhor.d <= 500 && metodoRua === 'rua' ? 'media' : 'baixa',
            raioM: Math.round(Math.min(1000, Math.max(150, melhor.d + 150))),
            metodo: `${metodoRua}+${bairro.metodo}`,
            fonte: 'osm-recorte',
          };
        } else if (melhor && rua.trechos.length === 1) {
          // A rua é única mas passa longe do bairro informado: fica a rua, com confiança baixa.
          sugestao = {
            ...melhor.p,
            nivel: 'rua',
            confianca: 'baixa',
            raioM: Math.round(Math.max(150, Math.min(2000, melhor.t.raioM))),
            metodo: `${metodoRua}_longe_do_bairro`,
            fonte: 'osm-recorte',
          };
        }
      }
      if (!sugestao && rua.trechos.length === 1) {
        const t = rua.trechos[0]!;
        let meio = t.pontos[0]!;
        for (const p of t.pontos)
          if (distanciaM(p, t.centro) < distanciaM(meio, t.centro)) meio = p;
        sugestao = {
          ...meio,
          nivel: 'rua',
          confianca: t.raioM <= 300 && metodoRua === 'rua' ? 'media' : 'baixa',
          raioM: Math.round(Math.max(100, Math.min(2000, t.raioM))),
          metodo: metodoRua,
          fonte: 'osm-recorte',
        };
      }
    }
    const pontoDoBairro = !sugestao && bairro ? this.bairroNaCidade(bairro.pontos) : null;
    if (!sugestao && bairro && pontoDoBairro) {
      sugestao = {
        ...pontoDoBairro,
        nivel: 'bairro',
        confianca: 'baixa',
        raioM: 700,
        metodo: bairro.metodo,
        fonte: 'osm-recorte',
      };
    }
    // Ponto de interesse do OSM com o mesmo nome, perto da rua: dois sinais independentes concordam.
    if (sugestao && sugestao.nivel !== 'bairro') {
      const poi = this.acharPoi(e.nome, sugestao);
      if (poi)
        return {
          ...poi,
          nivel: 'poi',
          confianca: 'alta',
          raioM: 50,
          metodo: `poi+${sugestao.metodo}`,
          fonte: 'osm-recorte',
        };
    }
    return sugestao;
  }
}

// ---------------------------------------------------------------------------------------------------
// Leitura do recorte PMTiles (arquivo local)
// ---------------------------------------------------------------------------------------------------

class ArquivoLocal implements Source {
  private readonly fd: number;
  constructor(private readonly caminho: string) {
    this.fd = openSync(caminho, 'r');
  }
  getKey(): string {
    return this.caminho;
  }
  async getBytes(offset: number, length: number): Promise<RangeResponse> {
    const buffer = Buffer.alloc(length);
    const lidos = readSync(this.fd, buffer, 0, length, offset);
    return { data: buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + lidos) };
  }
  fechar(): void {
    closeSync(this.fd);
  }
}

const ZOOM = 14;
const tileParaLngLat = (x: number, y: number, z: number): Ponto => {
  const n = 2 ** z;
  const lng = (x / n) * 360 - 180;
  const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))) * 180) / Math.PI;
  return { lat, lng };
};
const lngParaX = (lng: number, z: number) => Math.floor(((lng + 180) / 360) * 2 ** z);
const latParaY = (lat: number, z: number) => {
  const r = (lat * Math.PI) / 180;
  return Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z);
};

/** Monta o índice com as ruas com nome, os bairros e os pontos de interesse do recorte inteiro (zoom 14). */
export async function carregarIndiceDoRecorte(caminho: string): Promise<IndiceGeo> {
  const arquivo = new ArquivoLocal(caminho);
  try {
    const pm = new PMTiles(arquivo);
    const h = await pm.getHeader();
    const indice = new IndiceGeo();
    for (let x = lngParaX(h.minLon, ZOOM); x <= lngParaX(h.maxLon, ZOOM); x++) {
      for (let y = latParaY(h.maxLat, ZOOM); y <= latParaY(h.minLat, ZOOM); y++) {
        const t = await pm.getZxy(ZOOM, x, y);
        if (!t) continue;
        const vt = new VectorTile(new PbfReader(new Uint8Array(t.data)));
        const paraPonto = (extent: number) => (p: { x: number; y: number }) =>
          tileParaLngLat(x + p.x / extent, y + p.y / extent, ZOOM);
        const ruas = vt.layers.roads;
        for (let i = 0; ruas && i < ruas.length; i++) {
          const f = ruas.feature(i);
          const nome = typeof f.properties.name === 'string' ? f.properties.name : null;
          const ref = typeof f.properties.ref === 'string' ? f.properties.ref : null;
          if (f.properties.kind === 'path' || (!nome && !ref)) continue;
          for (const linha of f.loadGeometry()) {
            const pontos = linha.map(paraPonto(ruas.extent));
            if (nome) indice.adicionarRua(nome, pontos);
            // "BR-101" vira "Rodovia BR-101" para casar com o "Rodovia Br 101" da Receita.
            if (ref) for (const r of ref.split(';')) indice.adicionarRua(`Rodovia ${r}`, pontos);
          }
        }
        const lugares = vt.layers.places;
        for (let i = 0; lugares && i < lugares.length; i++) {
          const f = lugares.feature(i);
          const nome = f.properties.name;
          if (typeof nome !== 'string' || f.properties.kind !== 'neighbourhood') continue;
          const p = f.loadGeometry()[0]?.[0];
          if (p) indice.adicionarBairro(nome, paraPonto(lugares.extent)(p));
        }
        const pois = vt.layers.pois;
        for (let i = 0; pois && i < pois.length; i++) {
          const f = pois.feature(i);
          const nome = f.properties.name;
          if (typeof nome !== 'string') continue;
          const p = f.loadGeometry()[0]?.[0];
          if (p) indice.adicionarPoi(nome, paraPonto(pois.extent)(p));
        }
      }
    }
    return indice;
  } finally {
    arquivo.fechar();
  }
}
