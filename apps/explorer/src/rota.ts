/**
 * Endereço do Explorer: /explorar/{cidade}?v={visão}&e={empresa}&leve=1 — no mesmo padrão do guia, que usa
 * /{cidade}, /{cidade}/mapa e /{cidade}/empresas/{slug}. Sem cidade válida (ex.: só /explorar/ em dev), abre a cidade
 * padrão da configuração.
 */
import { decodificarVisao, type Visao } from './link';

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export interface Rota {
  cidade: string;
  visao: Visao | null;
  empresa: string | null;
  leve: boolean;
}

export function lerRota(url: URL, padrao: { cidade: string }): Rota {
  const sob = /^\/explorar(\/|$)/.test(url.pathname);
  const partes = sob
    ? url.pathname
        .replace(/^\/explorar\/?/, '')
        .split('/')
        .filter(Boolean)
    : [];
  const cidade = partes.length === 1 && SLUG.test(partes[0]!) ? partes[0]! : padrao.cidade;
  const e = url.searchParams.get('e');
  const codigo = url.searchParams.get('v');
  return {
    cidade,
    visao: codigo ? decodificarVisao(codigo) : null,
    empresa: e && SLUG.test(e) ? e : null,
    leve: url.searchParams.get('leve') === '1',
  };
}

/** Link absoluto da visão atual (para copiar). */
export function linkDaVisao(origem: string, cidade: string, codigo: string): string {
  return `${origem}/explorar/${cidade}?v=${codigo}`;
}

/**
 * Link estável de UMA empresa no Explorer (F1C-02): abre a cidade já voando até ela — o mesmo formato que o guia usa no
 * "Ver no Explorer 3D" e no QR do painel do dono. Não depende do código da visão, então sobrevive a mudança de câmera.
 */
export function linkDaEmpresa(origem: string, cidade: string, slug: string): string {
  return `${origem}/explorar/${cidade}?e=${slug}`;
}

/** Perfil da empresa no guia (Next.js), na mesma origem. */
export function perfilNoGuia(cidade: string, slug: string): string {
  return `/${cidade}/empresas/${slug}`;
}

/** Mapa e lista da cidade no guia: o caminho alternativo (fallback) do Explorer. */
export function cidadeNoGuia(cidade: string): string {
  return `/${cidade}/mapa`;
}
