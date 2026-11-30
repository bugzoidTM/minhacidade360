/**
 * Endereço do Explorer: /explorar/{uf}/{cidade}?v={visão}&e={empresa}&leve=1
 * Fora desse formato (ou em dev, só /explorar/) abre a cidade padrão da configuração.
 */
import { decodificarVisao, type Visao } from './link';

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export interface Rota {
  uf: string;
  cidade: string;
  visao: Visao | null;
  empresa: string | null;
  leve: boolean;
}

export function lerRota(url: URL, padrao: { uf: string; cidade: string }): Rota {
  const partes = url.pathname.replace(/^\/explorar\/?/, '').split('/').filter(Boolean);
  const [uf, cidade] = partes;
  const valida = uf && cidade && /^[a-z]{2}$/.test(uf) && SLUG.test(cidade);
  const e = url.searchParams.get('e');
  const codigo = url.searchParams.get('v');
  return {
    uf: valida ? uf : padrao.uf,
    cidade: valida ? cidade : padrao.cidade,
    visao: codigo ? decodificarVisao(codigo) : null,
    empresa: e && SLUG.test(e) ? e : null,
    leve: url.searchParams.get('leve') === '1',
  };
}

/** Link absoluto da visão atual (para copiar). */
export function linkDaVisao(origem: string, uf: string, cidade: string, codigo: string): string {
  return `${origem}/explorar/${uf}/${cidade}?v=${codigo}`;
}

/** Perfil da empresa no guia (Next.js), na mesma origem. */
export function perfilNoGuia(uf: string, cidade: string, slug: string): string {
  return `/${uf}/${cidade}/empresas/${slug}`;
}

/** Mapa/lista da cidade no guia: o caminho alternativo (fallback) do Explorer. */
export function cidadeNoGuia(uf: string, cidade: string): string {
  return `/${uf}/${cidade}`;
}
