/**
 * Métricas de uso sem dado pessoal (F1-07c, ADR 0015).
 *  - POST /v1/eventos — anônimo; o navegador (guia ou Explorer 3D) manda o evento; responde 204 SEMPRE que o corpo é válido (não revela se
 *    contou). Robôs, pedidos de fora da página, quem pede para não ser acompanhado e repetições do dia não contam
 *    (`filter.ts`); equipe e o responsável pela própria empresa não contam (banco, `mc.analytics_record`).
 *  - GET /v1/cities/:city/numeros?dias=30 — o resumo da cidade, só para a moderação dela.
 */
import { AnalyticsEvent, type CityNumbersResponse } from '@mc360/contracts';
import { runInSession, type SqlExecutor } from '@mc360/db';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { AuthApi } from '../auth/routes';
import { errorBody } from '../http';
import { findStaffCity } from '../review/repository';
import { DailyDedup, countable } from './filter';

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
export const NumbersQuery = z.object({ dias: z.coerce.number().int().min(1).max(366).default(30) });
const header = (req: FastifyRequest, name: string) => {
  const v = req.headers[name];
  return typeof v === 'string' ? v : undefined;
};

interface SummaryRow {
  de: string;
  ate: string;
  dias: {
    dia: string;
    visitas: number;
    perfis: number;
    contatos: number;
    buscas_com: number;
    buscas_sem: number;
    explorer_aberto: number;
    explorer_camadas: number;
    explorer_voos: number;
    explorer_perfis: number;
  }[];
  canais: Record<string, number>;
  empresas: { slug: string; nome: string; perfis: number; contatos: number }[];
}

export async function registerAnalyticsRoutes(
  app: FastifyInstance,
  deps: { db: SqlExecutor; authApi: AuthApi; eventRateMax?: number; dedup?: DailyDedup },
): Promise<void> {
  const { db, authApi } = deps;
  const dedup = deps.dedup ?? new DailyDedup();

  await app.register(async (scope) => {
    scope.addHook('onSend', async (_req, reply) => {
      void reply.header('cache-control', 'no-store');
    });

    scope.post(
      '/v1/eventos',
      {
        bodyLimit: 1024,
        config: { rateLimit: { max: deps.eventRateMax ?? 120, timeWindow: '1 minute' } },
      },
      async (req, reply) => {
        const parsed = AnalyticsEvent.safeParse(req.body);
        if (!parsed.success)
          return reply.code(400).send(errorBody('dados_invalidos', 'Evento inválido.', req.id));
        const e = parsed.data;
        const signals = {
          userAgent: header(req, 'user-agent'),
          secFetchSite: header(req, 'sec-fetch-site'),
          gpc: header(req, 'sec-gpc'),
          dnt: header(req, 'dnt'),
        };
        if (!countable(signals)) return reply.code(204).send();

        const [business, metric, detail] =
          e.tipo === 'visita'
            ? [null, 'visita', e.pagina]
            : e.tipo === 'perfil'
              ? [e.empresa, 'perfil', null]
              : e.tipo === 'contato'
                ? [e.empresa, 'contato', e.canal]
                : e.tipo === 'explorer'
                  ? [null, 'explorer', e.acao]
                  : [null, 'busca', e.resultado === 'com' ? 'com_resultado' : 'sem_resultado'];
        // Busca conta toda vez (o limite por minuto segura abuso); o resto, uma vez por pessoa por dia.
        if (
          metric !== 'busca' &&
          !dedup.first([
            req.ip,
            signals.userAgent ?? '',
            metric,
            e.cidade,
            business ?? '',
            detail ?? '',
          ])
        )
          return reply.code(204).send();

        const viewer = await authApi.authenticate(req).catch(() => null);
        await runInSession(
          db,
          { userId: null },
          (tx) =>
            tx.query('SELECT mc.analytics_record($1, $2, $3, $4, $5)', [
              e.cidade,
              business,
              metric,
              detail,
              viewer?.userId ?? null,
            ]),
          { commit: true },
        );
        return reply.code(204).send();
      },
    );

    scope.get('/v1/cities/:city/numeros', async (req, reply) => {
      const ctx = await authApi.guard(req, reply, { csrf: false, needComplete: true });
      if (!ctx) return reply;
      const city = (req.params as { city?: string }).city ?? '';
      const found = SLUG.test(city) ? await findStaffCity(db, ctx, city) : null;
      if (!found) return notFound(req, reply);
      const q = NumbersQuery.safeParse(req.query);
      if (!q.success)
        return reply
          .code(400)
          .send(errorBody('dados_invalidos', 'Período inválido (1 a 366 dias).', req.id));
      const r = await runInSession(
        db,
        { role: 'mc_app', userId: ctx.userId, mfa: ctx.mfa },
        async (tx) =>
          (
            await tx.query<{ r: SummaryRow }>('SELECT mc.analytics_summary($1, $2) AS r', [
              found.id,
              q.data.dias,
            ])
          ).rows[0]!.r,
        { commit: true },
      );
      const body: CityNumbersResponse = {
        from: r.de,
        to: r.ate,
        days: r.dias.map((d) => ({
          day: d.dia,
          visits: d.visitas,
          profiles: d.perfis,
          contacts: d.contatos,
          searchesWithResults: d.buscas_com,
          searchesWithoutResults: d.buscas_sem,
          explorerOpens: d.explorer_aberto,
          explorerLayers: d.explorer_camadas,
          explorerFlights: d.explorer_voos,
          explorerProfiles: d.explorer_perfis,
        })),
        contactsByChannel: r.canais,
        businesses: r.empresas.map((b) => ({
          slug: b.slug,
          name: b.nome,
          profiles: b.perfis,
          contacts: b.contatos,
        })),
      };
      return reply.send(body);
    });
  });
}

const notFound = (req: FastifyRequest, reply: FastifyReply) =>
  reply.code(404).send(errorBody('not_found', 'Cidade não encontrada.', req.id));
