/**
 * Pedido INTERNO do próprio site (montagem de páginas no servidor): vem da rede do stack (ou do PC no
 * desenvolvimento) e SEM `X-Forwarded-For`. Todo pedido de fora chega pelo site (Traefik → web → API), que repassa o
 * `X-Forwarded-For` do visitante. A API não tem porta pública.
 *
 * `MC_INTERNAL_NETS` (CIDRs IPv4, vírgula): as ÚNICAS redes em que a API confia — para o `X-Forwarded-For` e para a
 * isenção do limite por IP. Na VPS a API também está na rede compartilhada `Nutef` (só para falar com o servidor de
 * e-mail): sem esta lista, qualquer um dos ~77 contêineres dela chamaria a API sem limite e poderia forjar o IP do
 * visitante (auditoria da Etapa 3, 01/12/2026). Vazio = qualquer endereço privado (desenvolvimento e testes).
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

export type Net = readonly [network: number, mask: number];

const CIDR = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})\/(\d{1,2})$/;

function ipv4(address: string): number | null {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(address);
  if (!m) return null;
  const parts = m.slice(1).map(Number);
  if (parts.some((p) => p > 255)) return null;
  return ((parts[0]! << 24) | (parts[1]! << 16) | (parts[2]! << 8) | parts[3]!) >>> 0;
}

/** "10.0.7.0/24,10.0.8.0/24" → redes; entrada inválida lança (configuração errada não pode abrir tudo). */
export function parseInternalNets(raw: string | undefined): Net[] {
  const list = (raw ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return list.map((entry) => {
    const m = CIDR.exec(entry);
    const base = m ? ipv4(entry.split('/')[0]!) : null;
    const bits = m ? Number(m[5]) : NaN;
    if (base === null || !(bits >= 8 && bits <= 32))
      throw new Error(`MC_INTERNAL_NETS: "${entry}" não é uma rede IPv4 (ex.: 10.0.7.0/24)`);
    const mask = bits === 32 ? 0xffffffff : (~((1 << (32 - bits)) - 1) >>> 0) >>> 0;
    return [(base & mask) >>> 0, mask] as const;
  });
}

export const netsToCidrs = (nets: readonly Net[]): string[] =>
  nets.map(([n, m]) => {
    const bits = 32 - Math.log2((~m >>> 0) + 1);
    return `${[n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.')}/${bits}`;
  });

function inNets(address: string, nets: readonly Net[]): boolean {
  const ip = ipv4(address);
  return ip !== null && nets.some(([n, m]) => (ip & m) >>> 0 === n);
}

export function internalWithoutProxy(
  req: Pick<FastifyRequest, 'headers' | 'socket'>,
  nets: readonly Net[] = [],
): boolean {
  if (req.headers['x-forwarded-for'] !== undefined) return false;
  const address = (req.socket?.remoteAddress ?? '').replace(/^::ffff:/i, '');
  return nets.length > 0 ? inNets(address, nets) : PRIVATE.some((r) => r.test(address));
}
