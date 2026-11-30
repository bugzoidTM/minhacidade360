import path from 'node:path';
import type { NextConfig } from 'next';
import { STATIC_CSP } from './src/lib/csp';

const monorepoRoot = path.join(__dirname, '..', '..');

/**
 * Cabeçalho X-Robots-Tag é gravado no BUILD da imagem. Só um build deliberado de produção
 * (MC_ENV=production + MC_ALLOW_INDEXING=true) deixa de enviar "noindex"; qualquer outro build — o
 * padrão — nunca é indexável. A trava dupla (build + execução) está documentada em docs/runbooks.
 */
const indexable = process.env.MC_ENV === 'production' && process.env.MC_ALLOW_INDEXING === 'true';

/**
 * CSP das PÁGINAS: com nonce por requisição, montada em src/proxy.ts (src/lib/csp.ts; F1-07e, ADR 0013). Aqui ficam os
 * demais cabeçalhos e a CSP ESTÁTICA do worker do MapLibre em /vendor (contexto próprio, sem inline).
 */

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
      // /api/* é o proxy da API (teste interno/dev): as respostas trazem os cabeçalhos da PRÓPRIA API (CSP de
      // download `sandbox`, anexo, nosniff) e o do site não pode sobrescrevê-los. Só o noindex fica.
      ...(indexable
        ? []
        : [
            {
              source: '/api/:path*',
              headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }],
            },
          ]),
      // Service worker da PWA: contexto próprio, sem inline, e sempre revalidado (versão nova chega na hora).
      {
        source: '/sw.js',
        headers: [
          { key: 'Content-Security-Policy', value: STATIC_CSP },
          { key: 'Cache-Control', value: 'no-cache' },
        ],
      },
      {
        source: '/vendor/:path*',
        headers: [{ key: 'Content-Security-Policy', value: STATIC_CSP }],
      },
      {
        source: '/((?!api/).*)',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          {
            key: 'Permissions-Policy',
            value: 'camera=(), microphone=(), geolocation=(), payment=()',
          },
          ...(indexable ? [] : [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }]),
        ],
      },
    ];
  },
};

export default nextConfig;
