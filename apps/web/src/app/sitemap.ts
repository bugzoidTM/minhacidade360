import type { MetadataRoute } from 'next';
import { getCities, getSitemapPage } from '../lib/api';
import { indexingAllowed, siteUrl } from '../lib/site';

// Depende do banco e do ambiente em TEMPO DE EXECUÇÃO: nunca gerado no build.
export const dynamic = 'force-dynamic';

/** Limite do protocolo é 50.000 URLs por arquivo; ficamos abaixo (índice por cidade vem com a escala). */
const MAX_URLS = 49_000;

/**
 * PRD 2.2: o sitemap só inclui perfis PUBLICÁVEIS (publicados, com endereço ou contato público) de
 * cidades PÚBLICAS. Fora de produção autorizada (ou sem cidade pública) ele é vazio.
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  if (!indexingAllowed()) return [];
  const base = siteUrl();
  const out: MetadataRoute.Sitemap = [];
  for (const city of await getCities()) {
    out.push({ url: `${base}/${city.slug}`, changeFrequency: 'daily' });
    let cursor: string | null = null;
    while (out.length < MAX_URLS) {
      const page = await getSitemapPage(city.slug, cursor);
      if (!page) break;
      for (const item of page.items) {
        if (out.length >= MAX_URLS) break;
        out.push({
          url: `${base}/${city.slug}/empresas/${item.slug}`,
          lastModified: item.updatedAt,
        });
      }
      cursor = page.nextCursor;
      if (!cursor) break;
    }
  }
  return out;
}
