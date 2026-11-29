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
    rules: [
      {
        userAgent: '*',
        allow: '/',
        // Telas pessoais e restritas (as próprias páginas também mandam noindex): conta, entrada, moderação, pedido de posse.
        disallow: [
          '/prototipo',
          '/api/',
          '/conta',
          '/entrar',
          '/cadastrar',
          '/moderacao',
          '/*/empresas/*/reivindicar',
          '/*/empresas/*/corrigir',
          '/*/empresas/*/denunciar',
        ],
      },
    ],
    sitemap: `${siteUrl()}/sitemap.xml`,
  };
}
