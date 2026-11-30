/**
 * CSP com nonce (F1-07e): política, proxy que gera o nonce por requisição e o alcance do proxy (matcher).
 */
import { NextRequest } from 'next/server';
import { unstable_doesMiddlewareMatch } from 'next/experimental/testing/server';
import { describe, expect, it } from 'vitest';
import nextConfig from '../next.config';
import { STATIC_CSP, newNonce, pageCsp } from '../src/lib/csp';
import { config, proxy } from '../src/proxy';

const directive = (csp: string, name: string) =>
  csp
    .split(';')
    .map((d) => d.trim())
    .find((d) => d.startsWith(`${name} `)) ?? '';

describe('política', () => {
  it('nonce: 128 bits em base64, um diferente a cada requisição', () => {
    const seen = new Set(Array.from({ length: 200 }, () => newNonce()));
    expect(seen.size).toBe(200);
    for (const n of seen) expect(n).toMatch(/^[A-Za-z0-9+/]{22}==$/);
  });

  it('scripts só com nonce + strict-dynamic, sem unsafe-inline; produção sem eval nem websocket', () => {
    const n = newNonce();
    const prod = pageCsp(n, { dev: false });
    const script = directive(prod, 'script-src');
    expect(script).toBe(`script-src 'self' 'nonce-${n}' 'strict-dynamic'`);
    expect(script).not.toContain('unsafe-inline');
    expect(prod).not.toContain('unsafe-eval');
    expect(directive(prod, 'connect-src')).toBe("connect-src 'self'");
    expect(directive(prod, 'object-src')).toBe("object-src 'none'");
    expect(directive(prod, 'frame-ancestors')).toBe("frame-ancestors 'none'");
    // nenhum host de terceiros em lugar nenhum
    expect(prod).not.toMatch(/https?:|\*/);
    const dev = pageCsp(n, { dev: true });
    expect(directive(dev, 'script-src')).toContain("'unsafe-eval'");
    expect(directive(dev, 'connect-src')).toBe("connect-src 'self' ws: wss:");
  });

  it('recusa nonce malformado (não dá para injetar diretiva pelo nonce)', () => {
    expect(() => pageCsp("abc'; script-src *", { dev: false })).toThrow('nonce inválido');
    expect(() => pageCsp('', { dev: false })).toThrow('nonce inválido');
  });

  it('CSP estática (worker do MapLibre) sem nenhum inline', () => {
    expect(STATIC_CSP).not.toContain('unsafe-inline');
    expect(STATIC_CSP).not.toContain('unsafe-eval');
    expect(directive(STATIC_CSP, 'script-src')).toBe("script-src 'self'");
  });
});

describe('proxy', () => {
  it('entrega a CSP com um nonce novo e repassa o MESMO nonce para a renderização', () => {
    const run = () => proxy(new NextRequest('http://site.test/cidade/mapa'));
    const a = run();
    const b = run();
    const csp = a.headers.get('content-security-policy')!;
    const nonce = /'nonce-([^']+)'/.exec(csp)![1]!;
    expect(a.headers.get('x-middleware-request-x-nonce')).toBe(nonce);
    expect(a.headers.get('x-middleware-request-content-security-policy')).toBe(csp);
    expect(b.headers.get('x-middleware-request-x-nonce')).not.toBe(nonce);
  });

  it('o nonce nunca vem do cliente', () => {
    const res = proxy(
      new NextRequest('http://site.test/', {
        headers: {
          'x-nonce': 'AAAAAAAAAAAAAAAAAAAAAA==',
          'content-security-policy': 'script-src *',
        },
      }),
    );
    expect(res.headers.get('x-middleware-request-x-nonce')).not.toBe('AAAAAAAAAAAAAAAAAAAAAA==');
    expect(res.headers.get('x-middleware-request-content-security-policy')).not.toContain(
      'script-src *',
    );
  });

  it('alcance: páginas sim; API, estáticos, worker, saúde, robots, sitemap e pré-busca não', () => {
    const matches = (url: string, headers: Record<string, string> = {}) =>
      unstable_doesMiddlewareMatch({ config, url, headers });
    for (const url of [
      '/',
      '/cidade-demo',
      '/cidade-demo/mapa',
      '/cidade-demo/empresas/x',
      '/conta',
      '/moderacao/x',
      '/offline',
    ])
      expect(matches(url), url).toBe(true);
    for (const url of [
      '/api/v1/auth/me',
      '/_next/static/chunks/a.js',
      '/vendor/maplibre/maplibre-gl-worker.mjs',
      '/healthz',
      '/robots.txt',
      '/sitemap.xml',
      '/favicon.ico',
      '/sw.js',
      '/manifest.webmanifest',
      '/icons/icone-192.png',
    ])
      expect(matches(url), url).toBe(false);
    expect(matches('/cidade-demo', { 'next-router-prefetch': '1' })).toBe(false);
  });
});

describe('next.config', () => {
  it('a regra das páginas não manda CSP própria (é do proxy); o /vendor leva a CSP estática; /api não leva nenhuma', async () => {
    const rules = await nextConfig.headers!();
    const page = rules.find((r) => r.source === '/((?!api/).*)')!;
    expect(page.headers.some((h) => h.key.toLowerCase() === 'content-security-policy')).toBe(false);
    expect(page.headers.find((h) => h.key === 'X-Frame-Options')?.value).toBe('DENY');
    const vendor = rules.find((r) => r.source === '/vendor/:path*')!;
    expect(vendor.headers).toEqual([{ key: 'Content-Security-Policy', value: STATIC_CSP }]);
    const api = rules.find((r) => r.source === '/api/:path*');
    expect(
      api?.headers.some((h) => h.key.toLowerCase() === 'content-security-policy') ?? false,
    ).toBe(false);
  });
});
