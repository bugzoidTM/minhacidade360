// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api, fileToBase64, loadSession, setCsrf } from '../src/lib/browser-api';
import { evidenceHref, formatBytes, uploadEvidence, validateFile } from '../src/lib/claims';
import { safeNext } from '../src/lib/safe-next';

const json = (status: number, body: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), { status });

describe('safeNext (destino depois do login)', () => {
  it('aceita só caminho do próprio site', () => {
    expect(safeNext('/conta/pedidos')).toBe('/conta/pedidos');
    expect(safeNext('/teixeira/empresas/padaria?x=1')).toBe('/teixeira/empresas/padaria?x=1');
  });

  it.each([
    'https://evil.example/x',
    '//evil.example',
    '/\\evil.example',
    '\\evil.example',
    'javascript:alert(1)',
    '/api/v1/auth/me',
    '/conta\r\nSet-Cookie: a=b',
    `/${'a'.repeat(400)}`,
    '',
    undefined,
    null,
  ])('rejeita %j e cai no padrão', (raw) => {
    expect(safeNext(raw as string | undefined)).toBe('/conta');
  });
});

describe('cliente da API no navegador', () => {
  beforeEach(() => setCsrf(''));
  afterEach(() => vi.restoreAllMocks());

  it('chama o mesmo domínio (/api), com cookie, sem cache e sem CSRF em leitura', async () => {
    const f = vi.fn().mockResolvedValue(json(200, { ok: 1 }));
    const r = await api('GET', '/v1/me/claims', undefined, f);
    expect(r).toMatchObject({ ok: true, status: 200, data: { ok: 1 }, error: null });
    const [url, init] = f.mock.calls[0]!;
    expect(url).toBe('/api/v1/me/claims');
    expect(init).toMatchObject({ method: 'GET', credentials: 'same-origin', cache: 'no-store' });
    expect(init.headers['x-csrf-token']).toBeUndefined();
  });

  it('guarda o token de CSRF recebido e o envia só em chamadas que alteram estado', async () => {
    const f = vi
      .fn()
      .mockResolvedValueOnce(json(200, { csrfToken: 'tok123' }))
      .mockResolvedValue(json(204, undefined));
    await api('POST', '/v1/auth/login', { email: 'a@b.c', password: 'x' }, f);
    await api('POST', '/v1/claims/1/cancel', undefined, f);
    await api('GET', '/v1/me/claims', undefined, f);
    expect(f.mock.calls[0]![1].headers['x-csrf-token']).toBeUndefined(); // ainda não havia token
    expect(f.mock.calls[1]![1].headers['x-csrf-token']).toBe('tok123');
    expect(f.mock.calls[2]![1].headers['x-csrf-token']).toBeUndefined();
    expect(f.mock.calls[0]![1].headers['content-type']).toBe('application/json');
    expect(f.mock.calls[1]![1].headers['content-type']).toBeUndefined();
  });

  it('204 sem corpo é sucesso', async () => {
    const r = await api(
      'POST',
      '/v1/auth/logout',
      undefined,
      vi.fn().mockResolvedValue(json(204, undefined)),
    );
    expect(r).toMatchObject({ ok: true, status: 204, data: null });
  });

  it('erro da API vira { code, message } com o texto do servidor', async () => {
    const f = vi.fn().mockResolvedValue(
      json(401, {
        error: { code: 'credenciais_invalidas', message: 'E-mail ou senha incorretos.' },
      }),
    );
    const r = await api('POST', '/v1/auth/login', {}, f);
    expect(r).toMatchObject({
      ok: false,
      status: 401,
      error: { code: 'credenciais_invalidas', message: 'E-mail ou senha incorretos.' },
    });
  });

  it('rede fora vira mensagem amigável (status 0)', async () => {
    const r = await api(
      'GET',
      '/v1/auth/me',
      undefined,
      vi.fn().mockRejectedValue(new TypeError('fetch failed')),
    );
    expect(r).toMatchObject({ ok: false, status: 0, error: { code: 'rede' } });
    expect(r.error?.message).toMatch(/conex/i);
  });

  it('429 genérico vira "muitas tentativas"; 429 de pedido de posse mantém o texto da regra', async () => {
    const generic = await api(
      'POST',
      '/v1/auth/login',
      {},
      vi.fn().mockResolvedValue(json(429, { error: { code: 'rate_limited', message: 'x' } })),
    );
    expect(generic.error).toMatchObject({ code: 'muitas_tentativas' });
    const claim = await api(
      'POST',
      '/v1/cities/a/businesses/b/claims',
      {},
      vi.fn().mockResolvedValue(
        json(429, {
          error: {
            code: 'claim_limite',
            message: 'Você já tem um pedido aberto para esta empresa.',
          },
        }),
      ),
    );
    expect(claim.error).toEqual({
      code: 'claim_limite',
      message: 'Você já tem um pedido aberto para esta empresa.',
    });
    // correções e denúncias também têm limites com texto próprio (não é "muitas tentativas por minuto")
    for (const code of ['correcao_limite_usuario', 'denuncia_limite_empresa']) {
      const r = await api(
        'POST',
        '/v1/x',
        {},
        vi.fn().mockResolvedValue(json(429, { error: { code, message: 'Limite desta regra.' } })),
      );
      expect(r.error).toEqual({ code, message: 'Limite desta regra.' });
    }
  });

  it('corpo de erro que não é JSON não derruba', async () => {
    const r = await api(
      'GET',
      '/v1/x',
      undefined,
      vi.fn().mockResolvedValue(new Response('<html>502</html>', { status: 502 })),
    );
    expect(r).toMatchObject({ ok: false, status: 502, error: { code: 'http_502' } });
  });

  it('loadSession: 200 → ativa (e guarda o CSRF); 401 → anônimo; 500 → erro', async () => {
    const session = {
      user: { id: 'u', email: 'a@b.c', name: 'Ana' },
      mfa: { state: 'nao_exigido', complete: true },
      csrfToken: 'abc',
    };
    expect(await loadSession(vi.fn().mockResolvedValue(json(200, session)))).toEqual({
      status: 'ativa',
      session,
    });
    const f = vi.fn().mockResolvedValue(json(204, undefined));
    await api('POST', '/v1/claims/1/cancel', undefined, f);
    expect(f.mock.calls[0]![1].headers['x-csrf-token']).toBe('abc');
    expect(
      await loadSession(
        vi
          .fn()
          .mockResolvedValue(json(401, { error: { code: 'nao_autenticado', message: 'Entre.' } })),
      ),
    ).toEqual({ status: 'anonimo' });
    expect((await loadSession(vi.fn().mockResolvedValue(json(500, {})))).status).toBe('erro');
  });

  it('fileToBase64 devolve só o conteúdo, sem o prefixo data:', async () => {
    expect(await fileToBase64(new Blob(['%PDF-1.4'], { type: 'application/pdf' }))).toBe(
      btoa('%PDF-1.4'),
    );
  });
});

describe('arquivos de prova', () => {
  const file = (name: string, size: number, type: string) => ({ name, size, type });

  it('aceita PDF, JPEG e PNG até 2 MB', () => {
    expect(validateFile(file('a.pdf', 1000, 'application/pdf'))).toBeNull();
    expect(validateFile(file('a.jpg', 2 * 1024 * 1024, 'image/jpeg'))).toBeNull();
    expect(validateFile(file('a.png', 10, 'image/png'))).toBeNull();
  });

  it('recusa tipo diferente, vazio e acima de 2 MB, com a razão', () => {
    expect(validateFile(file('a.exe', 10, 'application/x-msdownload'))).toMatch(/PDF, JPEG ou PNG/);
    expect(validateFile(file('a.gif', 10, 'image/gif'))).toMatch(/PDF, JPEG ou PNG/);
    expect(validateFile(file('v.pdf', 0, 'application/pdf'))).toMatch(/vazio/);
    expect(validateFile(file('g.pdf', 2 * 1024 * 1024 + 1, 'application/pdf'))).toMatch(/2 MB/);
  });

  it('formatBytes e o link de download da evidência', () => {
    expect(formatBytes(500)).toBe('1 KB');
    expect(formatBytes(150 * 1024)).toBe('150 KB');
    expect(formatBytes(1.5 * 1024 * 1024)).toBe('1,5 MB');
    expect(evidenceHref('c1', 'e1')).toBe('/api/v1/claims/c1/evidence/e1');
  });

  it('uploadEvidence confere o arquivo antes de gastar rede', async () => {
    const f = vi.spyOn(globalThis, 'fetch');
    const bad = new File(['x'], 'a.gif', { type: 'image/gif' });
    const r = await uploadEvidence('c1', bad);
    expect(r).toMatchObject({ ok: false, error: { code: 'arquivo_invalido' } });
    expect(f).not.toHaveBeenCalled();
    f.mockRestore();
  });

  it('uploadEvidence envia nome, tipo e conteúdo em base64', async () => {
    const f = vi.spyOn(globalThis, 'fetch').mockResolvedValue(json(201, { id: 'ev1' }));
    const r = await uploadEvidence(
      'c1',
      new File(['%PDF-1.4'], 'contrato.pdf', { type: 'application/pdf' }),
    );
    expect(r.ok).toBe(true);
    const [url, init] = f.mock.calls[0]!;
    expect(url).toBe('/api/v1/claims/c1/evidence');
    expect(JSON.parse(String(init!.body))).toEqual({
      filename: 'contrato.pdf',
      contentType: 'application/pdf',
      dataBase64: btoa('%PDF-1.4'),
    });
    f.mockRestore();
  });
});
