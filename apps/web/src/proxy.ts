/**
 * Proxy do Next (antigo "middleware"): gera um NONCE novo para cada página e entrega a CSP com ele (F1-07e).
 * O Next lê a CSP do cabeçalho da requisição, extrai o nonce e o põe sozinho em todos os seus <script>; páginas nossas
 * leem `x-nonce` (ex.: o JSON-LD do perfil). Por isso toda página é renderizada por requisição (layout raiz).
 *
 * Fora do proxy: /api (as respostas trazem os cabeçalhos da PRÓPRIA API, como a CSP `sandbox` do download das provas),
 * arquivos estáticos do Next, /vendor (worker do MapLibre: CSP estática no next.config), saúde, robots e sitemap, e as
 * pré-buscas do roteador (não são documentos).
 */
import { NextResponse, type NextRequest } from 'next/server';
import { newNonce, pageCsp } from './lib/csp';

export function proxy(request: NextRequest) {
  const nonce = newNonce();
  const csp = pageCsp(nonce, { dev: process.env.NODE_ENV !== 'production' });
  // Sobrescreve o que o cliente mandar: o nonce nunca vem de fora.
  const headers = new Headers(request.headers);
  headers.set('x-nonce', nonce);
  headers.set('content-security-policy', csp);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set('Content-Security-Policy', csp);
  return response;
}

export const config = {
  matcher: [
    {
      source:
        '/((?!api/|_next/static|_next/image|vendor/|icons/|favicon\\.ico|healthz|robots\\.txt|sitemap\\.xml|manifest\\.webmanifest|sw\\.js).*)',
      missing: [
        { type: 'header', key: 'next-router-prefetch' },
        { type: 'header', key: 'purpose', value: 'prefetch' },
      ],
    },
  ],
};
