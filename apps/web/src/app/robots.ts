import type { MetadataRoute } from 'next';
import { indexingAllowed, siteUrl } from '../lib/site';

export const dynamic = 'force-dynamic';

/**
 * Teste, staging e produção ainda não autorizada: nada é indexável. Em produção autorizada só entram
 * as páginas públicas (cidade e perfis); o protótipo e a API ficam de fora.
 */
export default function robots(): MetadataRoute.Robots {
  if (!indexingAllowed()) return { rules: [{ userAgent: '*', disallow: '/' }] };
  return {
    rules: [{ userAgent: '*', allow: '/', disallow: ['/prototipo', '/api/'] }],
    sitemap: `${siteUrl()}/sitemap.xml`,
  };
}
