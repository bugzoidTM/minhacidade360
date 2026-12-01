import { randomUUID } from 'node:crypto';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import { internalWithoutProxy, netsToCidrs, parseInternalNets } from './internal';
import type { HealthResponse, ReadyResponse } from '@mc360/contracts';
import type { SqlExecutor } from '@mc360/db';
import Fastify, { type FastifyInstance } from 'fastify';
import { registerAuthRoutes, type AuthApi, type AuthDeps } from './auth/routes';
import { registerClaimRoutes } from './claims/routes';
import { registerModerationRoutes } from './moderation/routes';
import { registerAnalyticsRoutes } from './analytics/routes';
import { registerInclusionRoutes } from './claims/inclusion';
import { registerReviewRoutes } from './review/routes';
import { registerDirectoryRoutes } from './directory/routes';
import { errorBody } from './http';

export interface AppDeps {
  db: SqlExecutor;
  version: string;
  /** Último id de migração exigido (ex.: "0016"); ausente = apenas informa a versão. */
  expectedSchema?: string;
  rateLimitMax?: number;
  /** MC_INTERNAL_NETS: redes do próprio stack (CIDR, vírgula). Vazio = qualquer endereço privado (dev/testes). */
  internalNets?: string;
  logLevel?: string;
  /**
   * Papel cuja segurança será verificada. Padrão (produção): o papel de conexão (session_user).
   * Existe como ponto de teste: o PostgreSQL embutido tem um único usuário privilegiado.
   */
  roleToCheck?: string;
  /** Autenticação (F1-05a). Ausente = as rotas /v1/auth/* não existem (testes e ambientes sem chave). */
  auth?: AuthDeps;
}

export interface BuiltApp extends FastifyInstance {
  /** Resolve a sessão do pedido para as rotas protegidas (null se não há autenticação configurada). */
  authApi: AuthApi | null;
  /** Rotas registradas ("MÉTODO /caminho"): o teste do OpenAPI confere que todas estão documentadas (F1-T1). */
  routeList: string[];
}

export async function buildApp(deps: AppDeps): Promise<BuiltApp> {
  const startedAt = Date.now();
  const nets = parseInternalNets(deps.internalNets);
  const app = Fastify({
    logger: {
      level: deps.logLevel ?? 'info',
      redact: ['req.headers.authorization', 'req.headers.cookie'],
    },
    genReqId: (req) => {
      const incoming = req.headers['x-request-id'];
      return typeof incoming === 'string' && /^[A-Za-z0-9._-]{8,64}$/.test(incoming)
        ? incoming
        : randomUUID();
    },
    // IP real do visitante vem do X-Forwarded-For — mas só de quem está nas redes do stack (o site); sem a lista,
    // confia em qualquer um (desenvolvimento). Ver apps/api/src/internal.ts.
    trustProxy: nets.length > 0 ? netsToCidrs(nets) : true,
  });
  const routeList: string[] = [];
  app.addHook('onRoute', (r) => {
    for (const m of ([] as string[]).concat(r.method))
      if (m !== 'HEAD' && m !== 'OPTIONS') routeList.push(`${m} ${r.url}`);
  });

  await app.register(helmet);
  await app.register(rateLimit, {
    max: deps.rateLimitMax ?? 300,
    timeWindow: '1 minute',
    // Sondas de saúde e a montagem de páginas do próprio site (SSR) não entram no limite por IP: todas as chamadas do
    // servidor do site saem do MESMO endereço interno e dividiriam um único balde — com algum movimento, o site todo
    // passaria a mostrar erro (e uma pessoa sozinha conseguiria isso de propósito). O limite do site fica na borda
    // (Traefik, rótulos do stack); o da API, por visitante (X-Forwarded-For).
    allowList: (req) =>
      req.url === '/healthz' || req.url === '/readyz' || internalWithoutProxy(req, nets),
  });

  app.addHook('onSend', async (req, reply) => {
    reply.header('x-request-id', req.id);
  });

  app.setNotFoundHandler((req, reply) => {
    void reply.code(404).send(errorBody('not_found', 'Recurso não encontrado.', req.id));
  });

  app.setErrorHandler((error: Error & { statusCode?: number; code?: string }, req, reply) => {
    const status = error.statusCode && error.statusCode >= 400 ? error.statusCode : 500;
    if (status >= 500) req.log.error({ err: error }, 'erro interno');
    // 5xx nunca expõe detalhe interno ao cliente
    const message = status >= 500 ? 'Erro interno.' : error.message;
    void reply
      .code(status)
      .send(
        errorBody(
          error.code ?? (status >= 500 ? 'internal_error' : 'bad_request'),
          message,
          req.id,
        ),
      );
  });

  // Liveness: o processo está de pé. Não toca em dependências.
  app.get('/healthz', async (): Promise<HealthResponse> => ({
    status: 'ok',
    service: 'minhacidade360-api',
    version: deps.version,
    uptimeSeconds: Math.round((Date.now() - startedAt) / 1000),
  }));

  // Readiness: pode receber tráfego? Banco responde, esquema na versão exigida, papel de conexão seguro.
  app.get('/readyz', async (req, reply): Promise<ReadyResponse> => {
    const checks: Record<string, 'ok' | 'fail'> = {};
    const problems: string[] = [];
    let schemaVersion: string | null = null;

    try {
      await deps.db.query('SELECT 1');
      checks.db = 'ok';
      const roleArg = deps.roleToCheck;
      const [{ rows: version }, { rows: role }] = await Promise.all([
        deps.db.query<{ v: string | null }>('SELECT mc.schema_version() AS v'),
        roleArg
          ? deps.db.query<{ p: string[] }>('SELECT mc.runtime_role_problems($1::name) AS p', [
              roleArg,
            ])
          : deps.db.query<{ p: string[] }>('SELECT mc.runtime_role_problems() AS p'),
      ]);
      schemaVersion = version[0]?.v ?? null;
      const needed = deps.expectedSchema;
      const schemaOk = needed
        ? schemaVersion !== null && schemaVersion >= needed
        : schemaVersion !== null;
      checks.schema = schemaOk ? 'ok' : 'fail';
      if (!schemaOk)
        problems.push(
          `esquema ${schemaVersion ?? 'ausente'} abaixo do exigido ${needed ?? '(qualquer)'}`,
        );
      const roleProblems = role[0]?.p ?? ['papel_desconhecido'];
      checks.db_role_safe = roleProblems.length === 0 ? 'ok' : 'fail';
      if (roleProblems.length > 0)
        problems.push(`papel de conexão inseguro: ${roleProblems.join(', ')}`);
    } catch (error) {
      req.log.error({ err: error }, 'falha na checagem de prontidão');
      checks.db = 'fail';
      problems.push('banco indisponível');
    }

    const ready = Object.values(checks).every((c) => c === 'ok') && Object.keys(checks).length >= 3;
    if (!ready) void reply.code(503);
    return { status: ready ? 'ready' : 'not_ready', checks, schemaVersion, problems };
  });

  app.get('/v1/version', async () => ({ version: deps.version, schema: schemaVersionHint(deps) }));

  // Leitura pública do diretório: cidade, categorias, busca, perfil e pins do mapa (F1-02/03/04).
  await registerDirectoryRoutes(app, deps);

  const authApi = deps.auth
    ? await registerAuthRoutes(app, { db: deps.db, auth: deps.auth })
    : null;
  if (authApi && deps.auth) {
    await registerClaimRoutes(app, {
      db: deps.db,
      authApi,
      key: deps.auth.key,
      rateMax: deps.auth.entryRateMax,
    });
    await registerInclusionRoutes(app, { db: deps.db, authApi, rateMax: deps.auth.entryRateMax });
    await registerModerationRoutes(app, { db: deps.db, authApi, rateMax: deps.auth.entryRateMax });
    await registerReviewRoutes(app, { db: deps.db, authApi, rateMax: deps.auth.entryRateMax });
    // Métricas de uso sem dado pessoal (F1-07c): o evento é anônimo; o resumo é da moderação.
    await registerAnalyticsRoutes(app, {
      db: deps.db,
      authApi,
      eventRateMax: Math.max(120, deps.auth.entryRateMax),
    });
  }
  return Object.assign(app, { authApi, routeList }) as unknown as BuiltApp;
}

function schemaVersionHint(deps: AppDeps): string | null {
  return deps.expectedSchema ?? null;
}
