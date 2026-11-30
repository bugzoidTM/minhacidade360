/**
 * Proxy de `/api/v1/*` para a API. Em produção/staging o Traefik já leva `/api/v1` direto à API (este código nem
 * é chamado); aqui ele serve ao desenvolvimento e ao teste interno, onde só o web está exposto. Alvo FIXO
 * (`MC_API_URL`) e só `/v1/…`: não é um proxy aberto. Cookies e CSRF passam; a resposta volta com os mesmos
 * cabeçalhos de segurança (anexo, nosniff, CSP do download) e sem cache.
 */
import { apiBase } from '../../../../lib/site';

export const dynamic = 'force-dynamic';

// Pontos sozinhos ("." e "..") ficam de fora: o `fetch` normaliza `/v1/../x` para `/x` e sairia do prefixo /v1.
const SEGMENT = /^(?!\.+$)[A-Za-z0-9._~-]{1,100}$/;
const FORWARD_REQUEST = [
  'cookie',
  'x-csrf-token',
  'content-type',
  'origin',
  'x-forwarded-for',
  'x-request-id',
  // Métricas (F1-07c): a API filtra robôs e pedidos de fora da página por estes cabeçalhos do navegador.
  'user-agent',
  'sec-fetch-site',
  'sec-gpc',
  'dnt',
];
const FORWARD_RESPONSE = [
  'content-type',
  'content-disposition',
  'cache-control',
  'x-content-type-options',
  'content-security-policy',
  'x-request-id',
  'retry-after',
];

async function forward(
  req: Request,
  ctx: { params: Promise<{ path: string[] }> },
): Promise<Response> {
  const { path } = await ctx.params;
  if (path.length === 0 || path.length > 8 || !path.every((s) => SEGMENT.test(s))) {
    return Response.json(
      { error: { code: 'not_found', message: 'Recurso não encontrado.' } },
      { status: 404 },
    );
  }
  const url = `${apiBase()}/v1/${path.join('/')}${new URL(req.url).search}`;
  const headers = new Headers();
  for (const name of FORWARD_REQUEST) {
    const v = req.headers.get(name);
    if (v) headers.set(name, v);
  }
  let upstream: Response;
  try {
    upstream = await fetch(url, {
      method: req.method,
      headers,
      body: req.method === 'POST' ? await req.arrayBuffer() : undefined,
      redirect: 'manual',
      cache: 'no-store',
    });
  } catch {
    return Response.json(
      {
        error: {
          code: 'indisponivel',
          message: 'O serviço não respondeu. Tente de novo em instantes.',
        },
      },
      { status: 502 },
    );
  }
  const out = new Headers();
  for (const name of FORWARD_RESPONSE) {
    const v = upstream.headers.get(name);
    if (v) out.set(name, v);
  }
  for (const cookie of upstream.headers.getSetCookie()) out.append('set-cookie', cookie);
  return new Response(upstream.status === 204 ? null : upstream.body, {
    status: upstream.status,
    headers: out,
  });
}

export { forward as GET, forward as POST };
