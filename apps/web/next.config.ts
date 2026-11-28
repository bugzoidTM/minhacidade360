import path from 'node:path';
import type { NextConfig } from 'next';

const isDev = process.env.NODE_ENV !== 'production';
const monorepoRoot = path.join(__dirname, '..', '..');

/**
 * CSP. ATENÇÃO (risco aceito na Fase 0, pendente na F1): `script-src 'unsafe-inline'` existe porque
 * o Next injeta scripts de inicialização inline e o CSP com nonce exige renderização dinâmica em
 * todas as páginas. Na F1 migramos para nonce (docs/adr/0001, seção "Pendências de segurança").
 * Mapa: workers/blobs do MapLibre. Nenhum host de terceiros é permitido.
 */
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ''}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  `connect-src 'self'${isDev ? ' ws: wss:' : ''}`,
  "worker-src 'self' blob:",
  "child-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

const nextConfig: NextConfig = {
  output: 'standalone',
  poweredByHeader: false,
  // Sem otimizador de imagens (o `sharp`/LGPL foi removido da árvore: pnpm-workspace.yaml).
  images: { unoptimized: true },
  reactStrictMode: true,
  transpilePackages: ['@mc360/ui', '@mc360/domain', '@mc360/contracts'],
  outputFileTracingRoot: monorepoRoot,
  turbopack: { root: monorepoRoot },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'Content-Security-Policy', value: csp },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          {
            key: 'Permissions-Policy',
            value: 'camera=(), microphone=(), geolocation=(), payment=()',
          },
          // Fase 0 não é pública: nada é indexável. A F1 troca isto de forma deliberada e testada.
          { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
        ],
      },
    ];
  },
};

export default nextConfig;
