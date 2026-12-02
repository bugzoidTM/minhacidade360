/**
 * O Explorer é cliente da API PÚBLICA, como qualquer navegador (ADR 0016): as mesmas rotas do mapa 2D do guia, pela
 * mesma origem (/api/v1). Nenhum banco, credencial ou dado além do que o perfil público mostra.
 */
import type {
  BusinessProfile,
  CityListResponse,
  CategoryListResponse,
  CityBoundaryResponse,
  MapPinsResponse,
  PublicCity,
} from '@mc360/contracts';

const BASE = '/api/v1';

export class ErroApi extends Error {
  constructor(
    readonly status: number,
    caminho: string,
  ) {
    super(`API ${status} em ${caminho}`);
  }
}

async function obter<T>(caminho: string, signal?: AbortSignal): Promise<T> {
  const r = await fetch(`${BASE}${caminho}`, { signal, headers: { accept: 'application/json' } });
  if (!r.ok) throw new ErroApi(r.status, caminho);
  return (await r.json()) as T;
}

export const api = {
  cidades: (signal?: AbortSignal) => obter<CityListResponse>('/cities', signal),
  cidade: (cidade: string, signal?: AbortSignal) => obter<PublicCity>(`/cities/${cidade}`, signal),
  limite: (cidade: string, signal?: AbortSignal) =>
    obter<CityBoundaryResponse>(`/cities/${cidade}/boundary`, signal),
  categorias: (cidade: string, signal?: AbortSignal) =>
    obter<CategoryListResponse>(`/cities/${cidade}/categories`, signal),
  /** Todos os pins da cidade (até 1000; `truncated` avisa se houver mais). */
  pins: (cidade: string, bbox: [number, number, number, number], signal?: AbortSignal) =>
    obter<MapPinsResponse>(
      `/cities/${cidade}/map/pins?bbox=${bbox.map((n) => n.toFixed(5)).join(',')}&limit=1000`,
      signal,
    ),
  perfil: (cidade: string, slug: string, signal?: AbortSignal) =>
    obter<BusinessProfile>(`/cities/${cidade}/businesses/${slug}`, signal),
};

export type Pin = MapPinsResponse['pins'][number];
export type Perfil = BusinessProfile;
export type Categoria = CategoryListResponse['items'][number];
export type Cidade = PublicCity;
export type Limite = CityBoundaryResponse;

/**
 * Métrica de uso do Explorer (0025; F1C-03): o mesmo endpoint anônimo do guia. Sem identificador, sem cookie: a API
 * só soma um contador por dia e cidade (e descarta robô, "não me acompanhe", equipe, cidade de teste ou fechada).
 * Falha calada — medir nunca atrapalha a visita.
 */
export type UsoDoExplorer = 'aberto' | 'camada' | 'voo' | 'perfil';
export function registrarUso(cidade: string, acao: UsoDoExplorer): void {
  if (!cidade) return;
  try {
    void fetch(`${BASE}/eventos`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ tipo: 'explorer', cidade, acao }),
      keepalive: true, // o clique em "ver perfil" sai da página logo em seguida
      credentials: 'same-origin',
    }).catch(() => undefined);
  } catch {
    /* navegador sem fetch/keepalive: deixa para lá */
  }
}
