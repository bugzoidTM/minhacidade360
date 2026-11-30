/**
 * Pedido INTERNO do próprio site (montagem de páginas no servidor): vem de endereço privado (rede do stack, ou o PC no
 * desenvolvimento) e SEM `X-Forwarded-For`. Todo pedido de fora passa pelo Traefik, que sempre põe esse cabeçalho — e
 * o repasse `/api/v1` do site também (o servidor do Next o preenche com o endereço de quem chamou). A API não tem porta
 * pública.
 */
import type { FastifyRequest } from 'fastify';

const PRIVATE = [
  /^127\./,
  /^10\./,
  /^192\.168\./,
  /^172\.(1[6-9]|2\d|3[01])\./,
  /^::1$/,
  /^f[cd][0-9a-f]{2}:/i,
];

export function internalWithoutProxy(req: Pick<FastifyRequest, 'headers' | 'socket'>): boolean {
  if (req.headers['x-forwarded-for'] !== undefined) return false;
  const address = (req.socket?.remoteAddress ?? '').replace(/^::ffff:/i, '');
  return PRIVATE.some((r) => r.test(address));
}
