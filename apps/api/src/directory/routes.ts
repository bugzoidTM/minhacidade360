import type { SqlExecutor } from '@mc360/db';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { errorBody } from '../http';
import { findRedirect } from '../review/repository';
import {
  cityBoundary,
  decodeCursor,
  findCity,
  getProfile,
  listCategories,
  listPublicCities,
  mapPins,
  searchBusinesses,
  sitemapEntries,
} from './repository';

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
export const slugParam = z.string().max(80).regex(SLUG);

export const listQuery = z.object({
  q: z.string().trim().max(80).default(''),
  category: slugParam.optional(),
  neighborhood: z.string().trim().min(1).max(80).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  cursor: z.string().max(400).optional(),
});

export const pinsQuery = z.object({
  bbox: z.string().max(100),
  q: z.string().trim().max(80).default(''),
  category: slugParam.optional(),
  limit: z.coerce.number().int().min(1).max(1000).default(500),
});

export const sitemapQuery = z.object({
  limit: z.coerce.number().int().min(1).max(5000).default(1000),
  cursor: slugParam.optional(),
});

function parseBbox(raw: string): [number, number, number, number] | null {
  const parts = raw.split(',').map((p) => Number(p.trim()));
  if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) return null;
  const [w, s, e, n] = parts as [number, number, number, number];
  if (w < -180 || e > 180 || s < -90 || n > 90 || w >= e || s >= n) return null;
  return [w, s, e, n];
}

/**
 * Recorta a área pedida pelos limites da cidade (com folga). Os pins são sempre de UMA cidade; sem o recorte, uma área
 * do tamanho do planeta virava um envelope `geography` degenerado (lista vazia em -180..180) ou inválido nos polos
 * (erro 500 do PostGIS). Fora da cidade = nada a consultar.
 */
export function bboxNaCidade(
  pedido: readonly [number, number, number, number],
  cidade: readonly [number, number, number, number],
  folga = 0.05,
): [number, number, number, number] | null {
  const w = Math.max(pedido[0], cidade[0] - folga);
  const s = Math.max(pedido[1], cidade[1] - folga);
  const e = Math.min(pedido[2], cidade[2] + folga);
  const n = Math.min(pedido[3], cidade[3] + folga);
  return w < e && s < n ? [w, s, e, n] : null;
}

/** Dado público e de baixa mudança: cache curto (a despublicação precisa valer em segundos). */
const PUBLIC_CACHE = 'public, max-age=10, stale-while-revalidate=20';

export async function registerDirectoryRoutes(
  app: FastifyInstance,
  deps: { db: SqlExecutor },
): Promise<void> {
  const bad = (req: FastifyRequest, reply: FastifyReply, what: string) =>
    reply.code(400).send(errorBody('invalid_query', `Parâmetro inválido: ${what}.`, req.id));
  const notFound = (req: FastifyRequest, reply: FastifyReply, what: string) =>
    reply.code(404).send(errorBody('not_found', `${what} não encontrada.`, req.id));

  const withCity = async (req: FastifyRequest, reply: FastifyReply) => {
    const slug = slugParam.safeParse((req.params as { city?: string }).city);
    if (!slug.success) {
      await notFound(req, reply, 'Cidade');
      return null;
    }
    const city = await findCity(deps.db, slug.data);
    if (!city) {
      await notFound(req, reply, 'Cidade');
      return null;
    }
    return city;
  };

  app.get('/v1/cities', async (_req, reply) =>
    reply.header('cache-control', PUBLIC_CACHE).send({ items: await listPublicCities(deps.db) }),
  );

  app.get('/v1/cities/:city', async (req, reply) => {
    const city = await withCity(req, reply);
    if (!city) return reply;
    const { id: _id, ...publicCity } = city;
    return reply.header('cache-control', PUBLIC_CACHE).send(publicCity);
  });

  app.get('/v1/cities/:city/categories', async (req, reply) => {
    const city = await withCity(req, reply);
    if (!city) return reply;
    return reply.header('cache-control', PUBLIC_CACHE).send(await listCategories(deps.db, city.id));
  });

  app.get('/v1/cities/:city/businesses', async (req, reply) => {
    const city = await withCity(req, reply);
    if (!city) return reply;
    const parsed = listQuery.safeParse(req.query);
    if (!parsed.success)
      return bad(req, reply, String(parsed.error.issues[0]?.path[0] ?? 'consulta'));
    const { cursor: rawCursor, ...q } = parsed.data;
    const cursor = rawCursor ? decodeCursor(rawCursor) : null;
    if (rawCursor && !cursor) return bad(req, reply, 'cursor');
    const result = await searchBusinesses(deps.db, {
      cityId: city.id,
      q: q.q,
      category: q.category ?? null,
      neighborhood: q.neighborhood ?? null,
      limit: q.limit,
      cursor,
    });
    return reply.header('cache-control', PUBLIC_CACHE).send(result);
  });

  app.get('/v1/cities/:city/businesses/:slug', async (req, reply) => {
    const city = await withCity(req, reply);
    if (!city) return reply;
    const slug = slugParam.safeParse((req.params as { slug?: string }).slug);
    if (!slug.success) return notFound(req, reply, 'Empresa');
    const profile = await getProfile(deps.db, city, slug.data);
    if (!profile) return notFound(req, reply, 'Empresa');
    return reply.header('cache-control', PUBLIC_CACHE).send(profile);
  });

  // Endereço antigo de um perfil arquivado como duplicata: a página faz o redirecionamento permanente.
  app.get('/v1/cities/:city/redirects/:slug', async (req, reply) => {
    const city = await withCity(req, reply);
    if (!city) return reply;
    const slug = slugParam.safeParse((req.params as { slug?: string }).slug);
    if (!slug.success) return notFound(req, reply, 'Página');
    const target = await findRedirect(deps.db, city.id, slug.data);
    if (!target) return notFound(req, reply, 'Página');
    return reply.header('cache-control', PUBLIC_CACHE).send({ slug: target });
  });

  // Contorno do município para o mapa público (F1-03a). Muda quase nunca: cache longo.
  app.get('/v1/cities/:city/boundary', async (req, reply) => {
    const city = await withCity(req, reply);
    if (!city) return reply;
    const boundary = await cityBoundary(deps.db, city.id);
    if (!boundary) return notFound(req, reply, 'Área');
    return reply.header('cache-control', 'public, max-age=3600').send(boundary);
  });

  app.get('/v1/cities/:city/sitemap', async (req, reply) => {
    const city = await withCity(req, reply);
    if (!city) return reply;
    const parsed = sitemapQuery.safeParse(req.query);
    if (!parsed.success)
      return bad(req, reply, String(parsed.error.issues[0]?.path[0] ?? 'consulta'));
    const result = await sitemapEntries(deps.db, {
      cityId: city.id,
      after: parsed.data.cursor ?? null,
      limit: parsed.data.limit,
    });
    return reply.header('cache-control', 'public, max-age=300').send(result);
  });

  app.get('/v1/cities/:city/map/pins', async (req, reply) => {
    const city = await withCity(req, reply);
    if (!city) return reply;
    const parsed = pinsQuery.safeParse(req.query);
    if (!parsed.success)
      return bad(req, reply, String(parsed.error.issues[0]?.path[0] ?? 'consulta'));
    const pedido = parseBbox(parsed.data.bbox);
    if (!pedido) return bad(req, reply, 'bbox');
    const bbox = bboxNaCidade(pedido, city.bbox);
    if (!bbox)
      return reply.header('cache-control', PUBLIC_CACHE).send({ pins: [], truncated: false });
    const result = await mapPins(deps.db, {
      cityId: city.id,
      bbox,
      q: parsed.data.q,
      category: parsed.data.category ?? null,
      limit: parsed.data.limit,
    });
    return reply.header('cache-control', PUBLIC_CACHE).send(result);
  });
}
