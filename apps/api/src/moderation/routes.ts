/**
 * Rotas de moderação e perfil (F1-06): edição auditável do perfil, despublicação imediata, correções e denúncias.
 * Toda rota exige sessão com o 2º fator resolvido; as que alteram estado exigem CSRF. Quem pode o quê é decidido no
 * BANCO (`mc.*`, migração 0015); aqui ficam a validação de entrada e a tradução de erros.
 */
import type { SqlExecutor } from '@mc360/db';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { AuthApi } from '../auth/routes';
import { findPublicBusinessId } from '../claims/repository';
import { findCity } from '../directory/repository';
import { errorBody } from '../http';
import { readCore } from '../review/repository';
import * as repo from './repository';

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const uuid = z.string().regex(UUID);
export const slug = z.string().max(80).regex(SLUG);

/**
 * Valor de contato utilizável. Espelha `apps/web/src/lib/contacts.ts` (o que a página consegue transformar num
 * link seguro): telefone/WhatsApp só com dígitos e pontuação comum; e-mail simples; site/redes só http(s).
 */
export function validContact(channel: string, raw: string): boolean {
  const v = raw.trim();
  if (v.length === 0 || v.length > 200) return false;
  switch (channel) {
    case 'telefone':
    case 'whatsapp': {
      const d = v.replace(/\D/g, '');
      return (
        /^[0-9 ()+.-]+$/.test(v) && d.length >= (channel === 'telefone' ? 8 : 10) && d.length <= 13
      );
    }
    case 'email':
      return v.length <= 120 && /^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']+$/.test(v);
    case 'site':
    case 'instagram':
    case 'facebook': {
      try {
        // Outro esquema ("ftp://x") não pode virar "https://ftp://x": quem digita esquema tem que ser http(s).
        if (/^[a-z][a-z0-9+.-]*:/i.test(v) && !/^https?:\/\//i.test(v)) return false;
        const u = new URL(/^https?:\/\//i.test(v) ? v : `https://${v}`);
        return (
          u.hostname.includes('.') &&
          (u.protocol === 'https:' || u.protocol === 'http:') &&
          u.username === '' &&
          u.password === ''
        );
      } catch {
        return false;
      }
    }
    default:
      return false;
  }
}

export const Contact = z
  .object({
    channel: z.enum(['telefone', 'whatsapp', 'email', 'site', 'instagram', 'facebook']),
    value: z.string().trim().min(1).max(200),
    visibility: z.enum(['publica', 'privada']),
  })
  .refine((c) => validContact(c.channel, c.value), {
    message: 'contato_invalido',
    path: ['value'],
  });
export const HHMM = z.string().regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/);
export const Hour = z
  .object({ weekday: z.number().int().min(0).max(6), opens: HHMM, closes: HHMM })
  .refine((h) => h.opens !== h.closes, { message: 'horario_invalido', path: ['closes'] });
export const ProfileBody = z.object({
  description: z.string().max(2000).nullable(),
  contacts: z.array(Contact).max(8),
  hours: z.array(Hour).max(14),
});
export const ReasonBody = z.object({ reason: z.string().trim().min(1).max(500) });
export const CorrectionBody = z.object({
  field: z.enum([
    'nome',
    'categoria',
    'endereco',
    'contato',
    'horario',
    'descricao',
    'fechou',
    'outro',
  ]),
  proposed: z.string().trim().min(1).max(500),
  note: z.string().trim().max(500).optional(),
});
export const CorrectionDecision = z.object({
  decision: z.enum(['aceitar', 'rejeitar']),
  reason: z.string().trim().max(500).optional(),
});
export const ReportBody = z.object({
  reason: z.enum([
    'empresa_inexistente',
    'dados_pessoais',
    'golpe_fraude',
    'conteudo_ofensivo',
    'duplicada',
    'outro',
  ]),
  details: z.string().trim().max(500).optional(),
});
export const ReportDecision = z.object({
  decision: z.enum(['procedente', 'improcedente']),
  reason: z.string().trim().min(1).max(500),
  suspend: z.boolean().optional(),
});
export const CorrectionQueue = z.object({
  status: z.enum(['aberta', 'aceita', 'rejeitada', 'cancelada']).default('aberta'),
  limit: z.coerce.number().int().min(1).max(100).default(30),
  cursor: z.string().max(200).optional(),
});
export const ReportQueue = z.object({
  status: z.enum(['aberta', 'procedente', 'improcedente']).default('aberta'),
  limit: z.coerce.number().int().min(1).max(100).default(30),
  cursor: z.string().max(200).optional(),
});

const isoDate = (v: string | Date) => new Date(v).toISOString();
const encodeCursor = (r: { cursor_at?: string; created_at: string; id: string }) =>
  Buffer.from(JSON.stringify([r.cursor_at ?? isoDate(r.created_at), r.id])).toString('base64url');
function decodeCursor(raw: string): { at: string; id: string } | null {
  try {
    const [at, id] = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')) as [
      unknown,
      unknown,
    ];
    return typeof at === 'string' &&
      !Number.isNaN(Date.parse(at)) &&
      typeof id === 'string' &&
      UUID.test(id)
      ? { at, id }
      : null;
  } catch {
    return null;
  }
}

const correctionJson = (r: repo.CorrectionRow) => ({
  id: r.id,
  status: r.status,
  field: r.field,
  proposed: r.proposed,
  note: r.note,
  decisionReason: r.decision_reason,
  createdAt: isoDate(r.created_at),
  decidedAt: r.decided_at ? isoDate(r.decided_at) : null,
  business: { id: r.business_id, slug: r.business_slug, name: r.business_name, city: r.city_slug },
  ...(r.requester_email ? { requester: { name: r.requester_name, email: r.requester_email } } : {}),
});
const reportJson = (r: repo.ReportRow) => ({
  id: r.id,
  status: r.status,
  reason: r.reason,
  details: r.details,
  priority: r.priority,
  suspended: r.suspended,
  decisionReason: r.decision_reason,
  createdAt: isoDate(r.created_at),
  decidedAt: r.decided_at ? isoDate(r.decided_at) : null,
  business: {
    id: r.business_id,
    slug: r.business_slug,
    name: r.business_name,
    city: r.city_slug,
    status: r.business_status,
  },
  openForBusiness: r.open_for_business,
  ...(r.reporter_email ? { reporter: { name: r.reporter_name, email: r.reporter_email } } : {}),
});

export async function registerModerationRoutes(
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
      const mapped = repo.moderationError(error);
      if (!mapped) throw error;
      return fail(req, reply, mapped.status, mapped.code, mapped.message);
    };
    const bad = (req: FastifyRequest, reply: FastifyReply, message: string) =>
      fail(req, reply, 400, 'dados_invalidos', message);
    const session = (req: FastifyRequest, reply: FastifyReply, csrf: boolean) =>
      authApi.guard(req, reply, { csrf, needComplete: true });
    const idParam = (req: FastifyRequest) => {
      const p = uuid.safeParse((req.params as { id?: string }).id);
      return p.success ? p.data : null;
    };
    const limit = (max = rateMax) => ({ config: { rateLimit: { max, timeWindow: '1 minute' } } });
    const slugs = (req: FastifyRequest) => {
      const p = req.params as { city?: string; slug?: string };
      const c = slug.safeParse(p.city);
      const s = slug.safeParse(p.slug);
      return c.success && s.success ? { city: c.data, slug: s.data } : null;
    };
    const listQuery = <T extends { cursor?: string; limit: number }>(
      schema: z.ZodType<T>,
      req: FastifyRequest,
    ) => {
      const q = schema.safeParse(req.query);
      const cursor = q.success && q.data.cursor ? decodeCursor(q.data.cursor) : null;
      if (!q.success || (q.data.cursor && !cursor)) return null;
      return { q: q.data, cursor };
    };

    /** Empresa vista por quem pergunta; some (404) para quem não edita nem modera, sem revelar que existe. */
    async function managed(
      req: FastifyRequest,
      reply: FastifyReply,
      ctx: { userId: string; mfa: boolean },
    ) {
      const s = slugs(req);
      const found = s ? await repo.findManagedBusiness(db, ctx, s.city, s.slug) : null;
      if (!found || (!found.can_edit && !found.can_moderate)) {
        void fail(req, reply, 404, 'not_found', 'Empresa não encontrada.');
        return null;
      }
      return found;
    }

    // ------------------------------------------------------------------ perfil (dono ou moderação) ----------
    scope.get('/v1/cities/:city/businesses/:slug/manage', async (req, reply) => {
      const ctx = await session(req, reply, false);
      if (!ctx) return reply;
      const b = await managed(req, reply, ctx);
      if (!b) return reply;
      const p = await repo.readProfile(db, ctx, b.id);
      // Dados cadastrais (nome, categoria, endereço, pin, sinais do importador): só para a moderação.
      const core = b.can_moderate ? await readCore(db, ctx, b.id) : null;
      return reply.send({
        business: {
          slug: b.slug,
          name: b.name,
          status: b.status,
          claim: b.claim,
          city: { slug: b.city_slug, name: b.city_name },
        },
        access: b.can_moderate ? 'moderacao' : 'proprietario',
        ...(core ? { core } : {}),
        description: p.description,
        contacts: p.contacts,
        hours: p.hours,
        history: p.history.map((h) => ({
          at: h.at,
          kind: h.kind,
          field: h.field,
          actor: h.actor_role,
          old: h.old_value,
          new: h.new_value,
          reason: h.reason,
        })),
      });
    });

    scope.post(
      '/v1/cities/:city/businesses/:slug/profile',
      limit(rateMax * 3),
      async (req, reply) => {
        const ctx = await session(req, reply, true);
        if (!ctx) return reply;
        const body = ProfileBody.safeParse(req.body);
        if (!body.success)
          return bad(req, reply, 'Confira a descrição, os contatos e os horários informados.');
        const b = await managed(req, reply, ctx);
        if (!b) return reply;
        try {
          const changed = await repo.updateProfile(db, ctx, b.id, body.data);
          return reply.send({ changed });
        } catch (error) {
          return failFrom(req, reply, error);
        }
      },
    );

    for (const action of ['suspend', 'reopen'] as const) {
      scope.post(
        `/v1/cities/:city/businesses/:slug/${action}`,
        limit(rateMax * 3),
        async (req, reply) => {
          const ctx = await session(req, reply, true);
          if (!ctx) return reply;
          const body = ReasonBody.safeParse(req.body);
          const s = slugs(req);
          if (!body.success || !s)
            return fail(
              req,
              reply,
              400,
              'moderacao_motivo_obrigatorio',
              'Explique o motivo (de 10 a 500 caracteres).',
            );
          const b = await repo.findManagedBusiness(db, ctx, s.city, s.slug);
          if (!b) return fail(req, reply, 404, 'not_found', 'Empresa não encontrada.');
          try {
            await (action === 'suspend' ? repo.suspendBusiness : repo.reopenBusiness)(
              db,
              ctx,
              b.id,
              body.data.reason,
            );
            return reply.code(204).send();
          } catch (error) {
            return failFrom(req, reply, error);
          }
        },
      );
    }

    scope.get('/v1/cities/:city/moderation/suspended', async (req, reply) => {
      const ctx = await session(req, reply, false);
      if (!ctx) return reply;
      const c = slug.safeParse((req.params as { city?: string }).city);
      const city = c.success ? await findCity(db, c.data) : null;
      if (!city) return fail(req, reply, 404, 'not_found', 'Cidade não encontrada.');
      try {
        const rows = await repo.listSuspended(db, ctx, city.id);
        return reply.send({
          items: rows.map((r) => ({
            slug: r.slug,
            name: r.name,
            city: r.city_slug,
            reason: r.reason,
            since: r.since,
          })),
        });
      } catch (error) {
        return failFrom(req, reply, error);
      }
    });

    // ------------------------------------------------------------------ correções --------------------------
    scope.post('/v1/cities/:city/businesses/:slug/corrections', limit(), async (req, reply) => {
      const ctx = await session(req, reply, true);
      if (!ctx) return reply;
      const body = CorrectionBody.safeParse(req.body);
      const s = slugs(req);
      if (!body.success || !s)
        return bad(
          req,
          reply,
          'Escolha o que corrigir e descreva a correção (até 500 caracteres).',
        );
      const city = await findCity(db, s.city);
      const businessId = city ? await findPublicBusinessId(db, city.id, s.slug) : null;
      if (!businessId)
        return fail(req, reply, 404, 'correcao_empresa_indisponivel', 'Empresa não encontrada.');
      try {
        const id = await repo.createCorrection(
          db,
          ctx,
          businessId,
          body.data.field,
          body.data.proposed,
          body.data.note ?? null,
        );
        return reply.code(201).send({ id, status: 'aberta' });
      } catch (error) {
        return failFrom(req, reply, error);
      }
    });

    scope.get('/v1/me/corrections', async (req, reply) => {
      const ctx = await session(req, reply, false);
      if (!ctx) return reply;
      const rows = await repo.listCorrections(db, ctx, {
        scope: 'mine',
        cityId: null,
        status: null,
        limit: 50,
        afterAt: null,
        afterId: null,
      });
      return reply.send({ items: rows.map(correctionJson) });
    });

    scope.post('/v1/corrections/:id/cancel', async (req, reply) => {
      const ctx = await session(req, reply, true);
      if (!ctx) return reply;
      const id = idParam(req);
      if (!id) return fail(req, reply, 404, 'correcao_nao_encontrada', 'Correção não encontrada.');
      try {
        await repo.cancelCorrection(db, ctx, id);
        return reply.code(204).send();
      } catch (error) {
        return failFrom(req, reply, error);
      }
    });

    scope.get('/v1/cities/:city/corrections', async (req, reply) => {
      const ctx = await session(req, reply, false);
      if (!ctx) return reply;
      const parsed = listQuery(CorrectionQueue, req);
      const c = slug.safeParse((req.params as { city?: string }).city);
      if (!parsed || !c.success)
        return fail(req, reply, 400, 'consulta_invalida', 'Parâmetros inválidos.');
      const city = await findCity(db, c.data);
      if (!city) return fail(req, reply, 404, 'not_found', 'Cidade não encontrada.');
      try {
        const rows = await repo.listCorrections(db, ctx, {
          scope: 'queue',
          cityId: city.id,
          status: parsed.q.status,
          limit: parsed.q.limit + 1,
          afterAt: parsed.cursor?.at ?? null,
          afterId: parsed.cursor?.id ?? null,
        });
        const page = rows.slice(0, parsed.q.limit);
        return reply.send({
          items: page.map(correctionJson),
          nextCursor:
            rows.length > parsed.q.limit && page.length > 0 ? encodeCursor(page.at(-1)!) : null,
        });
      } catch (error) {
        return failFrom(req, reply, error);
      }
    });

    scope.post('/v1/corrections/:id/decision', limit(rateMax * 6), async (req, reply) => {
      const ctx = await session(req, reply, true);
      if (!ctx) return reply;
      const id = idParam(req);
      const body = CorrectionDecision.safeParse(req.body);
      if (!id) return fail(req, reply, 404, 'correcao_nao_encontrada', 'Correção não encontrada.');
      if (!body.success) return bad(req, reply, 'Informe a decisão (aceitar ou rejeitar).');
      try {
        await repo.decideCorrection(
          db,
          ctx,
          id,
          body.data.decision === 'aceitar',
          body.data.reason ?? null,
        );
        return reply.code(204).send();
      } catch (error) {
        return failFrom(req, reply, error);
      }
    });

    // ------------------------------------------------------------------ denúncias --------------------------
    scope.post('/v1/cities/:city/businesses/:slug/reports', limit(), async (req, reply) => {
      const ctx = await session(req, reply, true);
      if (!ctx) return reply;
      const body = ReportBody.safeParse(req.body);
      const s = slugs(req);
      if (!body.success || !s)
        return bad(
          req,
          reply,
          'Escolha o motivo da denúncia e explique, se precisar (até 500 caracteres).',
        );
      const city = await findCity(db, s.city);
      const businessId = city ? await findPublicBusinessId(db, city.id, s.slug) : null;
      if (!businessId)
        return fail(req, reply, 404, 'denuncia_empresa_indisponivel', 'Empresa não encontrada.');
      try {
        const id = await repo.createReport(
          db,
          ctx,
          businessId,
          body.data.reason,
          body.data.details ?? null,
        );
        return reply.code(201).send({ id, status: 'aberta' });
      } catch (error) {
        return failFrom(req, reply, error);
      }
    });

    scope.get('/v1/me/reports', async (req, reply) => {
      const ctx = await session(req, reply, false);
      if (!ctx) return reply;
      const rows = await repo.listReports(db, ctx, {
        scope: 'mine',
        cityId: null,
        status: null,
        limit: 50,
        afterAt: null,
        afterId: null,
      });
      return reply.send({ items: rows.map(reportJson) });
    });

    scope.get('/v1/cities/:city/reports', async (req, reply) => {
      const ctx = await session(req, reply, false);
      if (!ctx) return reply;
      const parsed = listQuery(ReportQueue, req);
      const c = slug.safeParse((req.params as { city?: string }).city);
      if (!parsed || !c.success)
        return fail(req, reply, 400, 'consulta_invalida', 'Parâmetros inválidos.');
      const city = await findCity(db, c.data);
      if (!city) return fail(req, reply, 404, 'not_found', 'Cidade não encontrada.');
      try {
        const rows = await repo.listReports(db, ctx, {
          scope: 'queue',
          cityId: city.id,
          status: parsed.q.status,
          limit: parsed.q.limit + 1,
          afterAt: parsed.cursor?.at ?? null,
          afterId: parsed.cursor?.id ?? null,
        });
        const page = rows.slice(0, parsed.q.limit);
        return reply.send({
          items: page.map(reportJson),
          nextCursor:
            rows.length > parsed.q.limit && page.length > 0 ? encodeCursor(page.at(-1)!) : null,
        });
      } catch (error) {
        return failFrom(req, reply, error);
      }
    });

    scope.post('/v1/reports/:id/decision', limit(rateMax * 6), async (req, reply) => {
      const ctx = await session(req, reply, true);
      if (!ctx) return reply;
      const id = idParam(req);
      const body = ReportDecision.safeParse(req.body);
      if (!id) return fail(req, reply, 404, 'denuncia_nao_encontrada', 'Denúncia não encontrada.');
      if (!body.success)
        return fail(
          req,
          reply,
          400,
          'denuncia_motivo_obrigatorio',
          'Informe a decisão e explique (de 10 a 500 caracteres).',
        );
      try {
        await repo.decideReport(
          db,
          ctx,
          id,
          body.data.decision === 'procedente',
          body.data.reason,
          body.data.suspend === true,
        );
        return reply.code(204).send();
      } catch (error) {
        return failFrom(req, reply, error);
      }
    });
  });
}
