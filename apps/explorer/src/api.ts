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
