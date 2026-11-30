/**
 * Cliente da API pública (somente servidor). Toda resposta é validada pelo contrato compartilhado:
 * campo que o contrato não conhece nunca chega à tela. 404 => `null` (a página decide); qualquer
 * outra falha lança (a página mostra o estado de erro).
 */
import {
  CityBoundaryResponse,
  BusinessListResponse,
  BusinessProfile,
  CategoryListResponse,
  CityListResponse,
  PublicCity,
  SitemapResponse,
} from '@mc360/contracts';
import { apiBase } from './site';

/** Cache de dados das páginas públicas. `MC_PUBLIC_REVALIDATE=0` desliga (só nos testes E2E: veem a mudança na hora). */
const REVALIDATE_SECONDS = (() => {
  const v = Number(process.env.MC_PUBLIC_REVALIDATE ?? 30);
  return Number.isInteger(v) && v >= 0 && v <= 3600 ? v : 30;
})();

async function get<T>(parse: (data: unknown) => T, path: string): Promise<T | null> {
  const res = await fetch(`${apiBase()}${path}`, { next: { revalidate: REVALIDATE_SECONDS } });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`API respondeu ${res.status} em ${path.split('?')[0]}`);
  return parse(await res.json());
}

export const getCity = (slug: string) =>
  get((d) => PublicCity.parse(d), `/v1/cities/${encodeURIComponent(slug)}`);

export const getCities = async () =>
  (await get((d) => CityListResponse.parse(d), '/v1/cities'))?.items ?? [];

/** Contorno oficial do município para o mapa (null = sem contorno publicado). */
export const getBoundary = (city: string) =>
  get((d) => CityBoundaryResponse.parse(d), `/v1/cities/${encodeURIComponent(city)}/boundary`);

export const getCategories = (city: string) =>
  get((d) => CategoryListResponse.parse(d), `/v1/cities/${encodeURIComponent(city)}/categories`);

export interface SearchInput {
  q?: string;
  category?: string;
  neighborhood?: string;
  cursor?: string;
  limit?: number;
}
export const searchBusinesses = (city: string, input: SearchInput) => {
  const params = new URLSearchParams();
  if (input.q) params.set('q', input.q);
  if (input.category) params.set('category', input.category);
  if (input.neighborhood) params.set('neighborhood', input.neighborhood);
  if (input.cursor) params.set('cursor', input.cursor);
  params.set('limit', String(input.limit ?? 20));
  return get(
    (d) => BusinessListResponse.parse(d),
    `/v1/cities/${encodeURIComponent(city)}/businesses?${params}`,
  );
};

export const getProfile = (city: string, slug: string) =>
  get(
    (d) => BusinessProfile.parse(d),
    `/v1/cities/${encodeURIComponent(city)}/businesses/${encodeURIComponent(slug)}`,
  );

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
/**
 * Endereço antigo de um perfil arquivado como duplicata → endereço do perfil que ficou (null = não há).
 * Só aceita um slug válido: o valor vira um redirecionamento, nunca uma URL arbitrária.
 */
export const getRedirect = (city: string, slug: string) =>
  get(
    (d) => {
      const target = (d as { slug?: unknown } | null)?.slug;
      if (typeof target !== 'string' || target.length > 80 || !SLUG.test(target))
        throw new Error('redirecionamento inválido');
      return target;
    },
    `/v1/cities/${encodeURIComponent(city)}/redirects/${encodeURIComponent(slug)}`,
  );

export const getSitemapPage = (city: string, cursor: string | null) =>
  get(
    (d) => SitemapResponse.parse(d),
    `/v1/cities/${encodeURIComponent(city)}/sitemap?limit=1000${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`,
  );

/** Cidades que aceitam cadastro de empresa (abertas e em preparação) — F1-08. */
export async function getOnboardingCities(): Promise<
  { slug: string; name: string; uf: string; open: boolean }[]
> {
  const res = await fetch(`${apiBase()}/v1/empresas/cidades`, { next: { revalidate: 300 } });
  if (!res.ok) throw new Error(`API respondeu ${res.status} em /v1/empresas/cidades`);
  const body = (await res.json()) as {
    cities?: { slug: string; name: string; uf: string; open: boolean }[];
  };
  return Array.isArray(body.cities) ? body.cities : [];
}
