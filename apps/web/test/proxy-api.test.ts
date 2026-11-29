import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET, POST } from '../src/app/api/v1/[...path]/route';
import robots from '../src/app/robots';

const ctx = (...path: string[]) => ({ params: Promise.resolve({ path }) });

describe('proxy /api/v1 (dev e teste interno)', () => {
  beforeEach(() => vi.stubEnv('MC_API_URL', 'http://api.interna:4000'));
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('alvo fixo: só /v1/… na API configurada, com cookie, CSRF e origem; devolve Set-Cookie e cabeçalhos de segurança', async () => {
    const upstream = new Response('{"ok":true}', {
      status: 200,
      headers: {
        'content-type': 'application/json',
        'cache-control': 'no-store',
        'content-disposition': 'attachment; filename="x.pdf"',
        'x-content-type-options': 'nosniff',
        'content-security-policy': "sandbox; default-src 'none'",
        'x-secreto-interno': 'nao-passa',
      },
    });
    upstream.headers.append(
      'set-cookie',
      '__Host-mc_session=abc; Path=/; HttpOnly; Secure; SameSite=Lax',
    );
    const f = vi.spyOn(globalThis, 'fetch').mockResolvedValue(upstream);

    const res = await GET(
      new Request('http://web/api/v1/me/claims?status=pendente', {
        headers: {
          cookie: 'mc_session=1',
          'x-csrf-token': 't',
          origin: 'http://web',
          authorization: 'Bearer vaza',
          host: 'web',
        },
      }),
      ctx('me', 'claims'),
    );

    const [url, init] = f.mock.calls[0]!;
    expect(url).toBe('http://api.interna:4000/v1/me/claims?status=pendente');
    const sent = new Headers((init as RequestInit).headers);
    expect(sent.get('cookie')).toBe('mc_session=1');
    expect(sent.get('x-csrf-token')).toBe('t');
    expect(sent.get('origin')).toBe('http://web');
    expect(sent.get('authorization')).toBeNull(); // nada além da lista branca
    expect((init as RequestInit).redirect).toBe('manual');

    expect(res.status).toBe(200);
    expect(res.headers.get('content-disposition')).toContain('attachment');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('content-security-policy')).toContain('sandbox');
    expect(res.headers.get('x-secreto-interno')).toBeNull();
    expect(res.headers.getSetCookie()).toEqual([
      '__Host-mc_session=abc; Path=/; HttpOnly; Secure; SameSite=Lax',
    ]);
  });

  it('POST leva o corpo; 204 volta sem corpo', async () => {
    const f = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 204 }));
    const res = await POST(
      new Request('http://web/api/v1/claims/abc/cancel', {
        method: 'POST',
        body: '{"a":1}',
        headers: { 'content-type': 'application/json' },
      }),
      ctx('claims', 'abc', 'cancel'),
    );
    expect(res.status).toBe(204);
    expect(await res.text()).toBe('');
    const init = f.mock.calls[0]![1] as RequestInit;
    expect(init.method).toBe('POST');
    expect(Buffer.from(init.body as ArrayBuffer).toString()).toBe('{"a":1}');
  });

  it.each([['..', 'x'], ['%2e%2e', 'etc'], ['a/b'], ['x', '?y=1'], ['a b']])(
    'recusa segmento inválido %j sem chamar a API',
    async (...path) => {
      const f = vi.spyOn(globalThis, 'fetch');
      const res = await GET(new Request('http://web/api/v1/x'), ctx(...path));
      expect(res.status).toBe(404);
      expect(f).not.toHaveBeenCalled();
    },
  );

  it('recusa caminho vazio ou profundo demais', async () => {
    const f = vi.spyOn(globalThis, 'fetch');
    expect((await GET(new Request('http://web/api/v1'), ctx())).status).toBe(404);
    expect((await GET(new Request('http://web/api/v1/x'), ctx(...Array(9).fill('a')))).status).toBe(
      404,
    );
    expect(f).not.toHaveBeenCalled();
  });

  it('API fora do ar vira 502 em JSON, sem vazar o endereço interno', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(
      new TypeError('connect ECONNREFUSED 10.0.0.9:4000'),
    );
    const res = await GET(new Request('http://web/api/v1/auth/me'), ctx('auth', 'me'));
    expect(res.status).toBe(502);
    const text = await res.text();
    expect(JSON.parse(text).error.code).toBe('indisponivel');
    expect(text).not.toContain('10.0.0.9');
  });
});

describe('robots.txt com as telas de conta', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('em produção autorizada, conta, entrada, moderação e pedido de posse ficam fora', () => {
    vi.stubEnv('MC_ENV', 'production');
    vi.stubEnv('MC_ALLOW_INDEXING', 'true');
    vi.stubEnv('MC_SITE_URL', 'https://exemplo.test');
    const rules = robots().rules;
    const disallow = (Array.isArray(rules) ? rules[0] : rules)!.disallow as string[];
    for (const path of [
      '/conta',
      '/entrar',
      '/cadastrar',
      '/moderacao',
      '/*/empresas/*/reivindicar',
      '/*/empresas/*/corrigir',
      '/*/empresas/*/denunciar',
      '/api/',
      '/prototipo',
    ]) {
      expect(disallow).toContain(path);
    }
  });
});

describe('cabeçalhos do site × respostas do proxy da API', () => {
  it('o CSP do site não se aplica a /api/* (senão apagaria o CSP `sandbox` do download das provas)', async () => {
    // A CSP das páginas vem do proxy do Next (src/proxy.ts, com nonce): o alcance dele é o que importa aqui.
    const { default: nextConfig } = await import('../next.config');
    const { config } = await import('../src/proxy');
    const { unstable_doesMiddlewareMatch } = await import('next/experimental/testing/server');
    const rules = await nextConfig.headers!();
    const applies = (path: string) => unstable_doesMiddlewareMatch({ config, url: path });
    expect(applies('/')).toBe(true);
    expect(applies('/entrar')).toBe(true);
    expect(applies('/cidade-demo/empresas/padaria-estrela')).toBe(true);
    expect(applies('/apicultura')).toBe(true); // só o prefixo /api/ sai, não qualquer rota que comece com "api"
    expect(applies('/api/v1/claims/x/evidence/y')).toBe(false);
    // fora de produção autorizada, o proxy continua com noindex
    const noindexApi = rules.find((r) => r.source === '/api/:path*');
    expect(noindexApi?.headers).toEqual([{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }]);
  });
});
