/**
 * Rotas da reivindicação de perfil (F1-05b). Toda rota exige sessão com o 2º fator resolvido; as que alteram
 * estado exigem CSRF. Quem pode o quê é decidido no BANCO (`mc.claim_*`); aqui ficam a validação de entrada,
 * a checagem do arquivo (tipo pelo conteúdo, tamanho) e a cifragem das evidências antes de gravar.
 */
import type { SqlExecutor } from '@mc360/db';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { AuthKey } from '../auth/keys';
import type { AuthApi } from '../auth/routes';
import { findCity } from '../directory/repository';
import { errorBody } from '../http';
import { findStaffCity } from '../review/repository';
import * as repo from './repository';

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const uuid = z.string().regex(UUID);
export const slug = z.string().max(80).regex(SLUG);

const MAX_FILE = 2 * 1024 * 1024;
const MAGIC: Record<string, (b: Buffer) => boolean> = {
  'application/pdf': (b) => b.subarray(0, 5).toString('latin1') === '%PDF-',
  'image/jpeg': (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  'image/png': (b) =>
    b.length > 8 &&
    b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
};
const EXTENSION: Record<string, string> = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/png': 'png',
};

export const CreateBody = z.object({
  relationship: z.enum(['proprietario', 'socio', 'representante_legal']),
  message: z.string().trim().max(1000).optional(),
});
export const EvidenceBody = z.object({
  filename: z.string().trim().min(1).max(120),
  contentType: z.enum(['application/pdf', 'image/jpeg', 'image/png']),
  dataBase64: z
    .string()
    .min(8)
    .max(Math.ceil((MAX_FILE * 4) / 3) + 1024),
});
export const DecisionBody = z.object({
  decision: z.enum(['aprovar', 'rejeitar']),
  reason: z.string().trim().max(500).optional(),
});
export const QueueQuery = z.object({
  status: z.enum(['pendente', 'aprovada', 'rejeitada', 'cancelada']).default('pendente'),
  limit: z.coerce.number().int().min(1).max(100).default(30),
  cursor: z.string().max(200).optional(),
});

const isoDate = (v: string | Date) => new Date(v).toISOString();
const claimJson = (r: repo.ClaimRow) => ({
  id: r.id,
  status: r.status,
  relationship: r.relationship,
  message: r.message,
  decisionReason: r.decision_reason,
  createdAt: isoDate(r.created_at),
  decidedAt: r.decided_at ? isoDate(r.decided_at) : null,
  business: {
    id: r.business_id,
    slug: r.business_slug,
    name: r.business_name,
    city: r.city_slug,
    public: r.business_public,
  },
  kind: r.kind,
  evidenceCount: r.evidence_count,
  // Só a moderação vê quem pediu (nome e e-mail); o próprio solicitante não precisa deles de volta.
  ...(r.requester_email ? { requester: { name: r.requester_name, email: r.requester_email } } : {}),
});

function encodeCursor(r: repo.ClaimRow): string {
  return Buffer.from(JSON.stringify([r.cursor_at ?? isoDate(r.created_at), r.id])).toString(
    'base64url',
  );
}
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

export async function registerClaimRoutes(
  app: FastifyInstance,
  deps: { db: SqlExecutor; authApi: AuthApi; key: AuthKey; rateMax: number },
): Promise<void> {
  const { db, authApi, key, rateMax } = deps;

  const fail = (
    req: FastifyRequest,
    reply: FastifyReply,
    status: number,
    code: string,
    message: string,
  ) =>
    reply
      .code(status)
      .header('cache-control', 'no-store')
      .send(errorBody(code, message, req.id));
  const failFrom = (req: FastifyRequest, reply: FastifyReply, error: unknown) => {
    const mapped = repo.claimError(error);
    if (!mapped) throw error;
    return fail(req, reply, mapped.status, `claim_${mapped.code}`, mapped.message);
  };
  const idParam = (req: FastifyRequest, name = 'id') => {
    const parsed = uuid.safeParse((req.params as Record<string, string>)[name]);
    return parsed.success ? parsed.data : null;
  };
  const session = (req: FastifyRequest, reply: FastifyReply, csrf: boolean) =>
    authApi.guard(req, reply, { csrf, needComplete: true });

  app.addHook('onSend', async (req, reply) => {
    if (
      req.url.startsWith('/v1/claims') ||
      req.url.startsWith('/v1/me/claims') ||
      req.url.includes('/claims')
    ) {
      void reply.header('cache-control', 'no-store');
    }
  });

  // Pedir a reivindicação (a partir da página pública da empresa).
  app.post(
    '/v1/cities/:city/businesses/:slug/claims',
    { config: { rateLimit: { max: rateMax, timeWindow: '1 minute' } } },
    async (req, reply) => {
      const ctx = await session(req, reply, true);
      if (!ctx) return reply;
      const p = req.params as { city?: string; slug?: string };
      const body = CreateBody.safeParse(req.body);
      if (!body.success || !slug.safeParse(p.city).success || !slug.safeParse(p.slug).success) {
        return fail(
          req,
          reply,
          400,
          'dados_invalidos',
          'Confira o vínculo informado e a mensagem (até 1000 caracteres).',
        );
      }
      const city = await findCity(db, p.city!);
      const businessId = city ? await repo.findPublicBusinessId(db, city.id, p.slug!) : null;
      if (!businessId)
        return fail(req, reply, 404, 'claim_empresa_indisponivel', 'Empresa não encontrada.');
      try {
        const id = await repo.createClaim(
          db,
          ctx,
          businessId,
          body.data.relationship,
          body.data.message ?? null,
        );
        return reply.code(201).send({ id, status: 'pendente' });
      } catch (error) {
        return failFrom(req, reply, error);
      }
    },
  );

  // O que esta pessoa pode fazer (atalhos das telas): cidades em que modera e empresas pelas quais responde.
  app.get('/v1/me/access', async (req, reply) => {
    const ctx = await session(req, reply, false);
    if (!ctx) return reply;
    return reply.send(await repo.getAccess(db, ctx));
  });

  app.get('/v1/me/claims', async (req, reply) => {
    const ctx = await session(req, reply, false);
    if (!ctx) return reply;
    const rows = await repo.listClaims(db, ctx, {
      scope: 'mine',
      cityId: null,
      status: null,
      limit: 50,
      afterAt: null,
      afterId: null,
    });
    return reply.send({ items: rows.map(claimJson) });
  });

  // Fila da moderação: pedidos da cidade, mais antigos primeiro.
  app.get('/v1/cities/:city/claims', async (req, reply) => {
    const ctx = await session(req, reply, false);
    if (!ctx) return reply;
    const query = QueueQuery.safeParse(req.query);
    const citySlug = slug.safeParse((req.params as { city?: string }).city);
    const cursor = query.success && query.data.cursor ? decodeCursor(query.data.cursor) : null;
    if (!query.success || !citySlug.success || (query.data.cursor && !cursor)) {
      return fail(req, reply, 400, 'consulta_invalida', 'Parâmetros inválidos.');
    }
    // Cidade vista pela moderação (inclui cidade em PREPARAÇÃO: pedidos de inclusão chegam antes de abrir — 0022).
    const city = await findStaffCity(db, ctx, citySlug.data);
    if (!city) return fail(req, reply, 404, 'not_found', 'Cidade não encontrada.');
    try {
      const rows = await repo.listClaims(db, ctx, {
        scope: 'queue',
        cityId: city.id,
        status: query.data.status,
        limit: query.data.limit + 1,
        afterAt: cursor?.at ?? null,
        afterId: cursor?.id ?? null,
      });
      const page = rows.slice(0, query.data.limit);
      return reply.send({
        items: page.map(claimJson),
        nextCursor:
          rows.length > query.data.limit && page.length > 0 ? encodeCursor(page.at(-1)!) : null,
      });
    } catch (error) {
      return failFrom(req, reply, error);
    }
  });

  app.get('/v1/claims/:id', async (req, reply) => {
    const ctx = await session(req, reply, false);
    const id = idParam(req);
    if (!ctx) return reply;
    if (!id) return fail(req, reply, 404, 'claim_nao_encontrado', 'Pedido não encontrado.');
    const row = await repo.getClaim(db, ctx, id);
    if (!row) return fail(req, reply, 404, 'claim_nao_encontrado', 'Pedido não encontrado.');
    const evidence = await repo.listEvidence(db, ctx, id);
    return reply.send({
      ...claimJson(row),
      evidence: evidence.map((e) => ({
        id: e.id,
        filename: e.filename,
        contentType: e.content_type,
        sizeBytes: e.size_bytes,
        createdAt: isoDate(e.created_at),
      })),
    });
  });

  app.post(
    '/v1/claims/:id/evidence',
    {
      bodyLimit: Math.ceil((MAX_FILE * 4) / 3) + 4096,
      config: { rateLimit: { max: rateMax * 2, timeWindow: '1 minute' } },
    },
    async (req, reply) => {
      const ctx = await session(req, reply, true);
      if (!ctx) return reply;
      const id = idParam(req);
      const body = EvidenceBody.safeParse(req.body);
      if (!id) return fail(req, reply, 404, 'claim_nao_encontrado', 'Pedido não encontrado.');
      if (!body.success)
        return fail(
          req,
          reply,
          400,
          'dados_invalidos',
          'Envie um arquivo PDF, JPEG ou PNG de até 2 MB.',
        );
      const raw = Buffer.from(body.data.dataBase64, 'base64');
      if (raw.length === 0 || raw.length > MAX_FILE) {
        return fail(req, reply, 413, 'arquivo_grande', 'O arquivo precisa ter no máximo 2 MB.');
      }
      // O tipo vale pelo CONTEÚDO, não pelo que o navegador declarou: um .exe renomeado para .pdf não passa.
      if (!MAGIC[body.data.contentType]!(raw)) {
        return fail(
          req,
          reply,
          415,
          'arquivo_invalido',
          'O conteúdo do arquivo não corresponde a um PDF, JPEG ou PNG.',
        );
      }
      // Nome só para exibição: sem caminho nem caracteres de controle.
      const filename = [...body.data.filename]
        .map((ch) =>
          ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127 || ch === '/' || ch === '\\' ? '_' : ch,
        )
        .join('')
        .slice(0, 120);
      try {
        const evidenceId = await repo.addEvidence(
          db,
          ctx,
          id,
          filename,
          body.data.contentType,
          raw.length,
          key.encryptBytes(raw),
        );
        return reply.code(201).send({ id: evidenceId });
      } catch (error) {
        return failFrom(req, reply, error);
      }
    },
  );

  // Baixar a evidência: só o solicitante e a moderação da cidade (o RLS decide). Nunca é servida como página.
  app.get('/v1/claims/:id/evidence/:evidenceId', async (req, reply) => {
    const ctx = await session(req, reply, false);
    if (!ctx) return reply;
    const id = idParam(req);
    const evidenceId = idParam(req, 'evidenceId');
    const found = id && evidenceId ? await repo.getEvidenceData(db, ctx, id, evidenceId) : null;
    if (!found) return fail(req, reply, 404, 'claim_nao_encontrado', 'Documento não encontrado.');
    const plain = key.decryptBytes(found.data);
    return reply
      .header('content-type', found.contentType)
      .header(
        'content-disposition',
        `attachment; filename="evidencia-${evidenceId}.${EXTENSION[found.contentType] ?? 'bin'}"`,
      )
      .header('x-content-type-options', 'nosniff')
      .header('content-security-policy', "sandbox; default-src 'none'")
      .header('cache-control', 'no-store')
      .send(plain);
  });

  app.post('/v1/claims/:id/cancel', async (req, reply) => {
    const ctx = await session(req, reply, true);
    if (!ctx) return reply;
    const id = idParam(req);
    if (!id) return fail(req, reply, 404, 'claim_nao_encontrado', 'Pedido não encontrado.');
    try {
      await repo.cancelClaim(db, ctx, id);
      return reply.code(204).send();
    } catch (error) {
      return failFrom(req, reply, error);
    }
  });

  app.post(
    '/v1/claims/:id/decision',
    { config: { rateLimit: { max: rateMax * 6, timeWindow: '1 minute' } } },
    async (req, reply) => {
      const ctx = await session(req, reply, true);
      if (!ctx) return reply;
      const id = idParam(req);
      const body = DecisionBody.safeParse(req.body);
      if (!id) return fail(req, reply, 404, 'claim_nao_encontrado', 'Pedido não encontrado.');
      if (!body.success)
        return fail(req, reply, 400, 'dados_invalidos', 'Informe a decisão (aprovar ou rejeitar).');
      try {
        await repo.decideClaim(
          db,
          ctx,
          id,
          body.data.decision === 'aprovar',
          body.data.reason ?? null,
        );
        return reply.code(204).send();
      } catch (error) {
        return failFrom(req, reply, error);
      }
    },
  );
}
