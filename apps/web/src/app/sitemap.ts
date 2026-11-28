import type { MetadataRoute } from 'next';

/** PRD 2.2: o sitemap só inclui perfis PUBLICÁVEIS com conteúdo útil. Na Fase 0 não há nenhum. */
export default function sitemap(): MetadataRoute.Sitemap {
  return [];
}
