import { vi } from 'vitest';

export type Handler = (body: unknown, url: URL) => Response | Promise<Response>;
export const json = (status: number, body?: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), { status });
export const err = (status: number, code: string, message: string) =>
  json(status, { error: { code, message } });

/** Roteia o `fetch` por "MÉTODO /caminho" (sem /api e sem query) e guarda as chamadas na ordem. */
export function mockApi(routes: Record<string, Handler>) {
  const calls: { key: string; url: URL; body: unknown }[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init?: RequestInit) => {
      const url = new URL(input, 'http://site.test');
      const key = `${init?.method ?? 'GET'} ${url.pathname.replace(/^\/api/, '')}`;
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      calls.push({ key, url, body });
      const handler = routes[key];
      if (!handler) throw new Error(`rota não prevista no teste: ${key}`);
      return handler(body, url);
    }),
  );
  return calls;
}
