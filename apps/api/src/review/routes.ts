/**
 * Rotas da revisão de candidatos, duplicidades e dados cadastrais (F1-06c). Toda rota exige sessão com o 2º fator
 * resolvido; as que alteram estado exigem CSRF. Quem pode o quê é decidido no BANCO (migração 0016); aqui ficam a
 * validação de entrada e a tradução de erros. A cidade é resolvida pela moderação (inclui cidade em PREPARAÇÃO).
 */
import type { SqlExecutor } from '@mc360/db';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { AuthApi } from '../auth/routes';
import { errorBody } from '../http';
import { findManagedBusiness, moderationError } from '../moderation/repository';
import * as repo from './repository';

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const uuid = z.string().regex(UUID);
export const slug = z.string().max(80).regex(SLUG);
const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .optional()
    .transform((v) => (v === undefined || v === null || v === '' ? null : v));

export const CandidateQuery = z.object({
  filter: z.enum(['revisar', 'aprovados']).default('revisar'),
  category: slug.optional(),
  q: z.string().trim().max(80).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  cursor: z.string().max(200).optional(),
});
export const QueueQuery = z.object({
  category: slug.optional(),
  service: z.enum(['loja', 'consultorio', 'no_cliente', 'sem_atendimento', 'incerto']).optional(),
  shortlist: z.enum(['1', 'true', '0', 'false']).optional(),
  q: z.string().trim().max(80).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  cursor: z.string().max(200).optional(),
});
export const ReviewBody = z.object({
  decision: z.enum(['aprovar', 'arquivar', 'suprimir']),
  publishAddress: z.boolean().optional(),
  reason: z.string().trim().max(500).optional(),
  suppression: z.enum(['residencial', 'fora_de_escopo', 'solicitacao_titular', 'outro']).optional(),
  /** Aprovação com sugestões: quais sugestões do enriquecimento entram junto (o valor vem do banco). */
  apply: z
    .array(z.enum(['name', 'category', 'street', 'neighborhood', 'location']))
    .max(5)
    .optional(),
});
export const DuplicateQuery = z.object({
  status: z.enum(['aberta', 'mesma_empresa', 'distintas']).default('aberta'),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  cursor: z.string().max(200).optional(),
});
export const DuplicateDecision = z.object({
  decision: z.enum(['mesma_empresa', 'distintas']),
  keep: uuid.optional(),
  reason: z.string().trim().max(500).optional(),
});
export const CoreBody = z.object({
  name: z.string().trim().min(1).max(200).optional(),
  category: slug.optional(),
  address: z
    .object({
      street: text(200),
      number: text(40),
      complement: text(120),
      neighborhood: text(120),
      postalCode: text(20),
      visibility: z.enum(['publica', 'privada']),
    })
    .optional(),
  location: z
    .discriminatedUnion('mode', [
      z.object({ mode: z.literal('manter'), pinChecked: z.boolean().optional() }),
      z.object({ mode: z.literal('remover') }),
      z.object({
        mode: z.literal('ponto'),
        lat: z.number().finite(),
        lng: z.number().finite(),
        precision: z.enum(['exata', 'aproximada']),
      }),
    ])
    .optional(),
  reason: z.string().trim().min(1).max(500),
});

const isoDate = (v: string | Date) => new Date(v).toISOString();
const b64 = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url');
function unb64(raw: string): unknown {
  try {
    return JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
}
function decodeAtCursor(raw: string): { at: string; id: string } | null {
  const v = unb64(raw);
  if (!Array.isArray(v) || v.length !== 2) return null;
  const [at, id] = v as [unknown, unknown];
  return typeof at === 'string' &&
    !Number.isNaN(Date.parse(at)) &&
    typeof id === 'string' &&
    UUID.test(id)
    ? { at, id }
    : null;
}
function decodeKeyCursor(raw: string): { key: string; id: string } | null {
  const v = unb64(raw);
  if (!Array.isArray(v) || v.length !== 2) return null;
  const [key, id] = v as [unknown, unknown];
  return typeof key === 'string' &&
    /^[0-9]{9}$/.test(key) &&
    typeof id === 'string' &&
    UUID.test(id)
    ? { key, id }
    : null;
}
function decodeScoreCursor(raw: string): { score: number; id: string } | null {
  const v = unb64(raw);
  if (!Array.isArray(v) || v.length !== 2) return null;
  const [score, id] = v as [unknown, unknown];
  return typeof score === 'number' &&
    Number.isFinite(score) &&
    score >= 0 &&
    score <= 1 &&
    typeof id === 'string' &&
    UUID.test(id)
    ? { score, id }
    : null;
}

const candidateJson = (r: Omit<repo.CandidateRow, 'cursor_at'>) => ({
  id: r.id,
  slug: r.slug,
  name: r.name,
  status: r.status,
  cnpj: r.cnpj,
  source: r.source,
  flags: r.import_flags ?? [],
  approvedAt: r.approved_at ? isoDate(r.approved_at) : null,
  category: r.category_slug ? { slug: r.category_slug, name: r.category_name } : null,
  address:
    r.address_visibility === null
      ? null
      : {
          street: r.street,
          number: r.number,
          complement: r.complement,
          neighborhood: r.neighborhood,
          postalCode: r.postal_code,
          visibility: r.address_visibility,
        },
  hasPin: r.has_pin,
  publicContacts: r.public_contacts,
  privateContacts: r.private_contacts,
  openDuplicates: r.open_duplicates,
  suppressed: r.suppressed,
  createdAt: isoDate(r.created_at),
});
/** Mesmo cartão do candidato + o que o enriquecimento sugere (null = candidato ainda sem sugestão). */
const queueJson = (r: repo.QueueRow) => ({
  ...candidateJson(r),
  enrichment:
    r.priority === null
      ? null
      : {
          priority: r.priority,
          shortlistRank: r.shortlist_rank,
          verifiedBy: r.official_source,
          publicService: r.public_service,
          signals: r.signals ?? [],
          suggests: {
            name: r.name_suggestion,
            category: r.category_suggestion,
            location: r.geo_level ? { level: r.geo_level, confidence: r.geo_confidence } : null,
          },
        },
});
const sideJson = (s: repo.DuplicateSide) => ({
  id: s.id,
  slug: s.slug,
  name: s.name,
  status: s.status,
  claim: s.claim,
  cnpj: s.cnpj,
  source: s.source,
  category: s.category,
  address: s.address
    ? {
        street: s.address.street,
        number: s.address.number,
        complement: s.address.complement,
        neighborhood: s.address.neighborhood,
        postalCode: s.address.postal_code,
        visibility: s.address.visibility,
      }
    : null,
  hasPin: s.has_pin,
  phones: s.phones,
  responsible: s.responsible,
  createdAt: s.created_at,
});
const duplicateJson = (r: repo.DuplicateRow) => ({
  id: r.id,
  status: r.status,
  score: Number(r.score),
  reasons: r.reasons,
  decisionReason: r.decision_reason,
  keptId: r.kept_id,
  createdAt: isoDate(r.created_at),
  decidedAt: r.decided_at ? isoDate(r.decided_at) : null,
  a: sideJson(r.side_a),
  b: sideJson(r.side_b),
});

export async function registerReviewRoutes(
  app: FastifyInstance,
  deps: { db: SqlExecutor; authApi: AuthApi; rateMax: number },
): Promise<void> {
  const { db, authApi, rateMax } = deps;

  await app.register(async (scope) => {
    scope.addHook('onSend', async (_req, reply) => {
      void reply.header('cache-control', 'no-store');
    });

    const fail = (
      req: FastifyRequest,
      reply: FastifyReply,
      status: number,
      code: string,
      message: string,
    ) => reply.code(status).send(errorBody(code, message, req.id));
    const failFrom = (req: FastifyRequest, reply: FastifyReply, error: unknown) => {
      const mapped = repo.reviewError(error) ?? moderationError(error);
      if (!mapped) throw error;
      return fail(req, reply, mapped.status, mapped.code, mapped.message);
    };
    const bad = (req: FastifyRequest, reply: FastifyReply, message: string) =>
      fail(req, reply, 400, 'dados_invalidos', message);
    const session = (req: FastifyRequest, reply: FastifyReply, csrf: boolean) =>
      authApi.guard(req, reply, { csrf, needComplete: true });
    const limit = (max = rateMax) => ({ config: { rateLimit: { max, timeWindow: '1 minute' } } });

    /** Cidade que a pessoa modera; 404 para quem não modera (sem revelar se a cidade existe). */
    async function staffCity(
      req: FastifyRequest,
      reply: FastifyReply,
      ctx: { userId: string; mfa: boolean },
    ) {
      const c = slug.safeParse((req.params as { city?: string }).city);
      const city = c.success ? await repo.findStaffCity(db, ctx, c.data) : null;
      if (!city) {
        void fail(req, reply, 404, 'not_found', 'Cidade não encontrada.');
        return null;
      }
      return city;
    }
    /** Empresa que a pessoa modera (de qualquer situação: candidato, aprovado, publicado...). */
    async function moderated(
      req: FastifyRequest,
      reply: FastifyReply,
      ctx: { userId: string; mfa: boolean },
    ) {
      const p = req.params as { city?: string; slug?: string };
      const c = slug.safeParse(p.city);
      const s = slug.safeParse(p.slug);
      const found =
        c.success && s.success ? await findManagedBusiness(db, ctx, c.data, s.data) : null;
      if (!found || !found.can_moderate) {
        void fail(req, reply, 404, 'not_found', 'Empresa não encontrada.');
        return null;
      }
      return found;
    }

    // ------------------------------------------------------------------ visão geral da cidade ---------------
    scope.get('/v1/cities/:city/moderation/overview', async (req, reply) => {
      const ctx = await session(req, reply, false);
      if (!ctx) return reply;
      const city = await staffCity(req, reply, ctx);
      if (!city) return reply;
      const { counts, categories } = await repo.candidateCounts(db, ctx, city.id);
      return reply.send({
        city: {
          slug: city.slug,
          name: city.name,
          uf: city.uf,
          status: city.status,
          public: city.public,
          canManage: city.canManage,
        },
        counts: {
          toReview: counts.revisar,
          approved: counts.aprovados,
          published: counts.publicados,
          duplicates: counts.duplicidades,
        },
        categories,
      });
    });

    // ------------------------------------------------------------------ abertura da cidade (F1-06d) -----------
    scope.get('/v1/cities/:city/opening', async (req, reply) => {
      const ctx = await session(req, reply, false);
      if (!ctx) return reply;
      const city = await staffCity(req, reply, ctx);
      if (!city) return reply;
      try {
        const p = await repo.cityOpeningPreview(db, ctx, city.id);
        return reply.send({
          status: p.status,
          approved: Number(p.aprovados),
          ready: Number(p.prontos),
          published: Number(p.ja_publicados),
          toReview: Number(p.a_revisar),
          problems: p.problemas.map((x) => ({ slug: x.slug, name: x.name, reason: x.motivo })),
        });
      } catch (error) {
        return failFrom(req, reply, error);
      }
    });

    for (const action of ['open', 'close'] as const) {
      scope.post(`/v1/cities/:city/${action}`, limit(6), async (req, reply) => {
        const ctx = await session(req, reply, true);
        if (!ctx) return reply;
        const body = z.object({ reason: z.string().trim().min(1).max(500) }).safeParse(req.body);
        if (!body.success)
          return fail(
            req,
            reply,
            400,
            'cidade_motivo_obrigatorio',
            'Explique o motivo (de 10 a 500 caracteres).',
          );
        const city = await staffCity(req, reply, ctx);
        if (!city) return reply;
        try {
          if (action === 'close') {
            await repo.suspendCity(db, ctx, city.id, body.data.reason);
            return reply.code(204).send();
          }
          const r = await repo.openCity(db, ctx, city.id, body.data.reason);
          return reply.send({
            status: r.status,
            published: r.publicados,
            refused: r.recusados.map((x) => ({ slug: x.slug, name: x.name, reason: x.motivo })),
          });
        } catch (error) {
          return failFrom(req, reply, error);
        }
      });
    }

    // ------------------------------------------------------------------ candidatos ----------------------------
    scope.get('/v1/cities/:city/candidates', async (req, reply) => {
      const ctx = await session(req, reply, false);
      if (!ctx) return reply;
      const q = CandidateQuery.safeParse(req.query);
      const cursor = q.success && q.data.cursor ? decodeAtCursor(q.data.cursor) : null;
      if (!q.success || (q.data.cursor && !cursor))
        return fail(req, reply, 400, 'consulta_invalida', 'Parâmetros inválidos.');
      const city = await staffCity(req, reply, ctx);
      if (!city) return reply;
      try {
        const rows = await repo.listCandidates(db, ctx, {
          cityId: city.id,
          filter: q.data.filter,
          category: q.data.category ?? null,
          q: q.data.q && q.data.q.length > 0 ? q.data.q : null,
          limit: q.data.limit + 1,
          afterAt: cursor?.at ?? null,
          afterId: cursor?.id ?? null,
        });
        const page = rows.slice(0, q.data.limit);
        const last = page.at(-1);
        return reply.send({
          items: page.map(candidateJson),
          nextCursor: rows.length > q.data.limit && last ? b64([last.cursor_at, last.id]) : null,
        });
      } catch (error) {
        return failFrom(req, reply, error);
      }
    });

    // Fila priorizada (Etapa 2): lista curta primeiro, depois a nota do enriquecimento.
    scope.get('/v1/cities/:city/candidates/queue', async (req, reply) => {
      const ctx = await session(req, reply, false);
      if (!ctx) return reply;
      const q = QueueQuery.safeParse(req.query);
      const cursor = q.success && q.data.cursor ? decodeKeyCursor(q.data.cursor) : null;
      if (!q.success || (q.data.cursor && !cursor))
        return fail(req, reply, 400, 'consulta_invalida', 'Parâmetros inválidos.');
      const city = await staffCity(req, reply, ctx);
      if (!city) return reply;
      try {
        const rows = await repo.listQueue(db, ctx, {
          cityId: city.id,
          category: q.data.category ?? null,
          service: q.data.service ?? null,
          shortlist: q.data.shortlist === '1' || q.data.shortlist === 'true',
          q: q.data.q && q.data.q.length > 0 ? q.data.q : null,
          limit: q.data.limit + 1,
          afterKey: cursor?.key ?? null,
          afterId: cursor?.id ?? null,
        });
        const page = rows.slice(0, q.data.limit);
        const last = page.at(-1);
        return reply.send({
          items: page.map(queueJson),
          nextCursor: rows.length > q.data.limit && last ? b64([last.sort_key, last.id]) : null,
        });
      } catch (error) {
        return failFrom(req, reply, error);
      }
    });

    scope.post(
      '/v1/cities/:city/businesses/:slug/review',
      limit(rateMax * 6),
      async (req, reply) => {
        const ctx = await session(req, reply, true);
        if (!ctx) return reply;
        const body = ReviewBody.safeParse(req.body);
        if (!body.success) return bad(req, reply, 'Informe a decisão sobre o candidato.');
        const b = await moderated(req, reply, ctx);
        if (!b) return reply;
        try {
          const { status, applied } = await repo.decideCandidate(db, ctx, b.id, {
            decision: body.data.decision,
            publishAddress: body.data.publishAddress ?? null,
            reason: body.data.reason && body.data.reason.length > 0 ? body.data.reason : null,
            suppression: body.data.suppression ?? null,
            apply: [...new Set(body.data.apply ?? [])],
          });
          // Aprovação comum responde como antes; com sugestões, diz o que mudou no cadastro.
          return reply.send(body.data.apply?.length ? { status, applied } : { status });
        } catch (error) {
          return failFrom(req, reply, error);
        }
      },
    );

    // ------------------------------------------------------------------ duplicidades --------------------------
    scope.post('/v1/cities/:city/duplicates/scan', limit(6), async (req, reply) => {
      const ctx = await session(req, reply, true);
      if (!ctx) return reply;
      const city = await staffCity(req, reply, ctx);
      if (!city) return reply;
      try {
        return reply.send({ found: await repo.scanDuplicates(db, ctx, city.id) });
      } catch (error) {
        return failFrom(req, reply, error);
      }
    });

    scope.get('/v1/cities/:city/duplicates', async (req, reply) => {
      const ctx = await session(req, reply, false);
      if (!ctx) return reply;
      const q = DuplicateQuery.safeParse(req.query);
      const cursor = q.success && q.data.cursor ? decodeScoreCursor(q.data.cursor) : null;
      if (!q.success || (q.data.cursor && !cursor))
        return fail(req, reply, 400, 'consulta_invalida', 'Parâmetros inválidos.');
      const city = await staffCity(req, reply, ctx);
      if (!city) return reply;
      try {
        const rows = await repo.listDuplicates(db, ctx, {
          cityId: city.id,
          status: q.data.status,
          limit: q.data.limit + 1,
          afterScore: cursor?.score ?? null,
          afterId: cursor?.id ?? null,
        });
        const page = rows.slice(0, q.data.limit);
        const last = page.at(-1);
        return reply.send({
          items: page.map(duplicateJson),
          nextCursor:
            rows.length > q.data.limit && last ? b64([Number(last.score), last.id]) : null,
        });
      } catch (error) {
        return failFrom(req, reply, error);
      }
    });

    scope.post('/v1/duplicates/:id/decision', limit(rateMax * 6), async (req, reply) => {
      const ctx = await session(req, reply, true);
      if (!ctx) return reply;
      const id = uuid.safeParse((req.params as { id?: string }).id);
      if (!id.success)
        return fail(
          req,
          reply,
          404,
          'duplicidade_nao_encontrada',
          'Suspeita de duplicidade não encontrada.',
        );
      const body = DuplicateDecision.safeParse(req.body);
      if (!body.success) return bad(req, reply, 'Informe a decisão sobre a duplicidade.');
      try {
        await repo.decideDuplicate(
          db,
          ctx,
          id.data,
          body.data.decision === 'mesma_empresa',
          body.data.keep ?? null,
          body.data.reason && body.data.reason.length > 0 ? body.data.reason : null,
        );
        return reply.code(204).send();
      } catch (error) {
        return failFrom(req, reply, error);
      }
    });

    // ------------------------------------------------------------------ dados cadastrais ----------------------
    scope.post('/v1/cities/:city/businesses/:slug/core', limit(rateMax * 3), async (req, reply) => {
      const ctx = await session(req, reply, true);
      if (!ctx) return reply;
      const body = CoreBody.safeParse(req.body);
      if (!body.success)
        return bad(req, reply, 'Confira o nome, a categoria, o endereço, o pin e o motivo.');
      const b = await moderated(req, reply, ctx);
      if (!b) return reply;
      try {
        const changed = await repo.updateCore(db, ctx, b.id, body.data);
        return reply.send({ changed });
      } catch (error) {
        return failFrom(req, reply, error);
      }
    });
  });
}
