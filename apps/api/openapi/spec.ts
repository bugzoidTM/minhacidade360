/**
 * OpenAPI 3.1 da API do MinhaCidade360 (F1-T1). Gerado dos MESMOS esquemas Zod que a API usa para validar consulta e
 * corpo (exportados dos módulos de rotas) e dos contratos compartilhados (`@mc360/contracts`) para as respostas
 * públicas — documentação e validação não divergem. `test/openapi.test.ts` reprova rota sem documentação, documentação
 * sem rota e o arquivo `docs/api/openapi.json` desatualizado. Gerar: `pnpm --filter @mc360/api run openapi`.
 */
import {
  AnalyticsEvent,
  BusinessListResponse,
  BusinessProfile,
  CategoryListResponse,
  CityBoundaryResponse,
  CityListResponse,
  CityNumbersResponse,
  ErrorResponse,
  HealthResponse,
  MapPinsResponse,
  PublicCity,
  ReadyResponse,
  SitemapResponse,
} from '@mc360/contracts';
import { z, type ZodType } from 'zod';
import { NumbersQuery } from '../src/analytics/routes';
import * as emailRoutes from '../src/auth/email-routes';
import * as auth from '../src/auth/routes';
import { Body as InclusionBody } from '../src/claims/inclusion';
import * as claims from '../src/claims/routes';
import { listQuery, pinsQuery, sitemapQuery } from '../src/directory/routes';
import * as mod from '../src/moderation/routes';
import * as review from '../src/review/routes';

type Access = 'publico' | 'sessao' | 'sessao+csrf';
interface Route {
  method: 'GET' | 'POST';
  path: string;
  summary: string;
  tag: string;
  access: Access;
  query?: ZodType;
  body?: ZodType;
  /** Resposta de sucesso com esquema conhecido; sem ela: objeto JSON descrito em `ok`. */
  response?: ZodType;
  ok?: { status: number; description: string; contentType?: string };
}

const R = (r: Route) => r;
const created = { status: 201, description: 'Criado.' };
const noContent = { status: 204, description: 'Feito (sem corpo).' };

export const ROUTES: Route[] = [
  // --- saúde e versão
  R({
    method: 'GET',
    path: '/healthz',
    summary: 'O processo está de pé (não toca no banco).',
    tag: 'Saúde',
    access: 'publico',
    response: HealthResponse,
  }),
  R({
    method: 'GET',
    path: '/readyz',
    summary:
      'Pronto para tráfego: banco, versão do esquema e papel de conexão seguro (503 se não).',
    tag: 'Saúde',
    access: 'publico',
    response: ReadyResponse,
  }),
  R({
    method: 'GET',
    path: '/v1/version',
    summary: 'Versão da API e do esquema exigido.',
    tag: 'Saúde',
    access: 'publico',
  }),

  // --- diretório público (F1-02/03/04)
  R({
    method: 'GET',
    path: '/v1/cities',
    summary: 'Cidades abertas ao público.',
    tag: 'Diretório',
    access: 'publico',
    response: CityListResponse,
  }),
  R({
    method: 'GET',
    path: '/v1/cities/{city}',
    summary: 'Uma cidade aberta (404 para cidade em preparação).',
    tag: 'Diretório',
    access: 'publico',
    response: PublicCity,
  }),
  R({
    method: 'GET',
    path: '/v1/cities/{city}/boundary',
    summary: 'Contorno oficial do município (IBGE) para o mapa.',
    tag: 'Diretório',
    access: 'publico',
    response: CityBoundaryResponse,
  }),
  R({
    method: 'GET',
    path: '/v1/cities/{city}/categories',
    summary: 'Categorias com empresas publicadas na cidade.',
    tag: 'Diretório',
    access: 'publico',
    response: CategoryListResponse,
  }),
  R({
    method: 'GET',
    path: '/v1/cities/{city}/businesses',
    summary: 'Busca de empresas (texto, categoria, bairro), paginada por cursor.',
    tag: 'Diretório',
    access: 'publico',
    query: listQuery,
    response: BusinessListResponse,
  }),
  R({
    method: 'GET',
    path: '/v1/cities/{city}/businesses/{slug}',
    summary: 'Perfil público (só campos publicáveis; contato só se autorizado).',
    tag: 'Diretório',
    access: 'publico',
    response: BusinessProfile,
  }),
  R({
    method: 'GET',
    path: '/v1/cities/{city}/map/pins',
    summary: 'Pins da área visível do mapa (bbox), com precisão.',
    tag: 'Diretório',
    access: 'publico',
    query: pinsQuery,
    response: MapPinsResponse,
  }),
  R({
    method: 'GET',
    path: '/v1/cities/{city}/sitemap',
    summary: 'Perfis que merecem o índice (público + endereço ou contato).',
    tag: 'Diretório',
    access: 'publico',
    query: sitemapQuery,
    response: SitemapResponse,
  }),
  R({
    method: 'GET',
    path: '/v1/cities/{city}/redirects/{slug}',
    summary: 'Endereço antigo de perfil arquivado como repetido → endereço do perfil mantido.',
    tag: 'Diretório',
    access: 'publico',
  }),

  // --- métricas sem dado pessoal (F1-07c)
  R({
    method: 'POST',
    path: '/v1/eventos',
    summary:
      'Evento de uso (visita, perfil, contato, busca). 204 sempre que válido; robôs, outro site, GPC/DNT e repetições não contam.',
    tag: 'Métricas',
    access: 'publico',
    body: AnalyticsEvent,
    ok: noContent,
  }),
  R({
    method: 'GET',
    path: '/v1/cities/{city}/numeros',
    summary: 'Resumo de uso da cidade (só a moderação dela).',
    tag: 'Métricas',
    access: 'sessao',
    query: NumbersQuery,
    response: CityNumbersResponse,
  }),

  // --- autenticação (F1-05a) e e-mail (0019)
  R({
    method: 'POST',
    path: '/v1/auth/register',
    summary: 'Criar conta (pode estar fechado no ambiente).',
    tag: 'Conta',
    access: 'publico',
    body: auth.Register,
    ok: created,
  }),
  R({
    method: 'POST',
    path: '/v1/auth/login',
    summary: 'Entrar. Bloqueio progressivo; a resposta não diz se o e-mail existe.',
    tag: 'Conta',
    access: 'publico',
    body: auth.Login,
  }),
  R({
    method: 'POST',
    path: '/v1/auth/logout',
    summary: 'Sair (encerra a sessão).',
    tag: 'Conta',
    access: 'sessao+csrf',
    ok: noContent,
  }),
  R({
    method: 'GET',
    path: '/v1/auth/me',
    summary: 'Sessão atual, estado do 2º fator e token de CSRF.',
    tag: 'Conta',
    access: 'sessao',
  }),
  R({
    method: 'POST',
    path: '/v1/auth/mfa/enroll',
    summary: 'Começar o cadastro do 2º fator (chave e otpauth://).',
    tag: 'Conta',
    access: 'sessao+csrf',
  }),
  R({
    method: 'POST',
    path: '/v1/auth/mfa/confirm',
    summary: 'Confirmar o 2º fator com o 1º código; devolve os códigos de recuperação.',
    tag: 'Conta',
    access: 'sessao+csrf',
    body: auth.Code,
  }),
  R({
    method: 'POST',
    path: '/v1/auth/mfa/verify',
    summary: 'Resolver o 2º fator da sessão (código do aplicativo ou de recuperação).',
    tag: 'Conta',
    access: 'sessao+csrf',
    body: auth.Verify,
  }),
  R({
    method: 'POST',
    path: '/v1/auth/password',
    summary: 'Trocar a senha (encerra as outras sessões).',
    tag: 'Conta',
    access: 'sessao+csrf',
    body: auth.ChangePassword,
  }),
  R({
    method: 'POST',
    path: '/v1/auth/password/forgot',
    summary: 'Esqueci a senha: manda o link por e-mail (resposta igual exista ou não a conta).',
    tag: 'Conta',
    access: 'publico',
    body: emailRoutes.Forgot,
  }),
  R({
    method: 'POST',
    path: '/v1/auth/password/reset',
    summary: 'Nova senha com o token do e-mail (30 min, uso único).',
    tag: 'Conta',
    access: 'publico',
    body: emailRoutes.Reset,
  }),
  R({
    method: 'POST',
    path: '/v1/auth/email/verify',
    summary: 'Confirmar o e-mail com o token do link.',
    tag: 'Conta',
    access: 'publico',
    body: emailRoutes.VerifyEmail,
  }),
  R({
    method: 'GET',
    path: '/v1/auth/email',
    summary: 'Situação do e-mail da conta (confirmado ou não).',
    tag: 'Conta',
    access: 'sessao',
  }),
  R({
    method: 'POST',
    path: '/v1/auth/email/resend',
    summary: 'Reenviar o link de confirmação.',
    tag: 'Conta',
    access: 'sessao+csrf',
  }),
  R({
    method: 'GET',
    path: '/v1/me/access',
    summary: 'Atalhos da pessoa: cidades que modera e empresas pelas quais responde.',
    tag: 'Conta',
    access: 'sessao',
  }),

  // --- reivindicação e cadastro pelo dono (F1-05b, F1-08a)
  R({
    method: 'POST',
    path: '/v1/cities/{city}/businesses/{slug}/claims',
    summary: 'Pedir a posse de um perfil publicado ("Sou o dono").',
    tag: 'Posse',
    access: 'sessao+csrf',
    body: claims.CreateBody,
    ok: created,
  }),
  R({
    method: 'GET',
    path: '/v1/empresas/cidades',
    summary: 'Cidades que aceitam cadastro de empresa (abertas e em preparação) e as categorias.',
    tag: 'Posse',
    access: 'publico',
  }),
  R({
    method: 'POST',
    path: '/v1/empresas/cadastro',
    summary:
      'Cadastrar minha empresa (inclusão pelo dono; MEI só por aqui). 409 inclusao_ja_no_guia traz o endereço do perfil.',
    tag: 'Posse',
    access: 'sessao+csrf',
    body: InclusionBody,
    ok: created,
  }),
  R({
    method: 'GET',
    path: '/v1/me/claims',
    summary: 'Meus pedidos de posse e de inclusão.',
    tag: 'Posse',
    access: 'sessao',
  }),
  R({
    method: 'GET',
    path: '/v1/claims/{id}',
    summary: 'Um pedido (de quem pediu ou da moderação da cidade).',
    tag: 'Posse',
    access: 'sessao',
  }),
  R({
    method: 'POST',
    path: '/v1/claims/{id}/evidence',
    summary: 'Anexar documento (PDF, JPEG ou PNG, conferido pelo conteúdo; até 3; cifrado).',
    tag: 'Posse',
    access: 'sessao+csrf',
    body: claims.EvidenceBody,
    ok: created,
  }),
  R({
    method: 'GET',
    path: '/v1/claims/{id}/evidence/{evidenceId}',
    summary: 'Baixar um documento (anexo, CSP sandbox; só quem pediu e a moderação).',
    tag: 'Posse',
    access: 'sessao',
    ok: { status: 200, description: 'O arquivo.', contentType: 'application/octet-stream' },
  }),
  R({
    method: 'POST',
    path: '/v1/claims/{id}/cancel',
    summary: 'Cancelar o próprio pedido (cadastro de empresa nova vai para o arquivo).',
    tag: 'Posse',
    access: 'sessao+csrf',
    ok: noContent,
  }),
  R({
    method: 'GET',
    path: '/v1/cities/{city}/claims',
    summary: 'Fila de posse da cidade (moderação; também em cidade em preparação).',
    tag: 'Moderação',
    access: 'sessao',
    query: claims.QueueQuery,
  }),
  R({
    method: 'POST',
    path: '/v1/claims/{id}/decision',
    summary: 'Aprovar ou rejeitar (com motivo). Aprovar inclusão aprova também a empresa.',
    tag: 'Moderação',
    access: 'sessao+csrf',
    body: claims.DecisionBody,
    ok: noContent,
  }),

  // --- perfil, correções e denúncias (F1-06)
  R({
    method: 'GET',
    path: '/v1/cities/{city}/businesses/{slug}/manage',
    summary: 'Perfil para edição (dono ou moderação; a moderação recebe os dados cadastrais).',
    tag: 'Perfil',
    access: 'sessao',
  }),
  R({
    method: 'POST',
    path: '/v1/cities/{city}/businesses/{slug}/profile',
    summary: 'Salvar descrição, contatos e horário (histórico antes/depois).',
    tag: 'Perfil',
    access: 'sessao+csrf',
    body: mod.ProfileBody,
  }),
  R({
    method: 'POST',
    path: '/v1/cities/{city}/businesses/{slug}/suspend',
    summary: 'Tirar o perfil do ar na hora (moderação, com motivo).',
    tag: 'Moderação',
    access: 'sessao+csrf',
    body: mod.ReasonBody,
  }),
  R({
    method: 'POST',
    path: '/v1/cities/{city}/businesses/{slug}/reopen',
    summary: 'Devolver o perfil ao ar (moderação, com motivo).',
    tag: 'Moderação',
    access: 'sessao+csrf',
    body: mod.ReasonBody,
  }),
  R({
    method: 'POST',
    path: '/v1/cities/{city}/businesses/{slug}/corrections',
    summary: 'Sugerir uma correção (qualquer pessoa com conta; limites por pessoa e empresa).',
    tag: 'Perfil',
    access: 'sessao+csrf',
    body: mod.CorrectionBody,
    ok: created,
  }),
  R({
    method: 'POST',
    path: '/v1/cities/{city}/businesses/{slug}/reports',
    summary: 'Denunciar (nada suspende sozinho por quantidade).',
    tag: 'Perfil',
    access: 'sessao+csrf',
    body: mod.ReportBody,
    ok: created,
  }),
  R({
    method: 'GET',
    path: '/v1/me/corrections',
    summary: 'Minhas correções sugeridas.',
    tag: 'Perfil',
    access: 'sessao',
  }),
  R({
    method: 'GET',
    path: '/v1/me/reports',
    summary: 'Minhas denúncias.',
    tag: 'Perfil',
    access: 'sessao',
  }),
  R({
    method: 'POST',
    path: '/v1/corrections/{id}/cancel',
    summary: 'Cancelar a própria correção.',
    tag: 'Perfil',
    access: 'sessao+csrf',
    ok: noContent,
  }),
  R({
    method: 'GET',
    path: '/v1/cities/{city}/corrections',
    summary: 'Fila de correções da cidade.',
    tag: 'Moderação',
    access: 'sessao',
    query: mod.CorrectionQueue,
  }),
  R({
    method: 'POST',
    path: '/v1/corrections/{id}/decision',
    summary: 'Aceitar ou rejeitar uma correção.',
    tag: 'Moderação',
    access: 'sessao+csrf',
    body: mod.CorrectionDecision,
    ok: noContent,
  }),
  R({
    method: 'GET',
    path: '/v1/cities/{city}/reports',
    summary: 'Fila de denúncias da cidade.',
    tag: 'Moderação',
    access: 'sessao',
    query: mod.ReportQueue,
  }),
  R({
    method: 'POST',
    path: '/v1/reports/{id}/decision',
    summary: 'Decidir uma denúncia (procedente pode tirar do ar).',
    tag: 'Moderação',
    access: 'sessao+csrf',
    body: mod.ReportDecision,
    ok: noContent,
  }),
  R({
    method: 'GET',
    path: '/v1/cities/{city}/moderation/suspended',
    summary: 'Perfis fora do ar na cidade.',
    tag: 'Moderação',
    access: 'sessao',
  }),

  // --- revisão, duplicidades, dados cadastrais e abertura (F1-06c/d)
  R({
    method: 'GET',
    path: '/v1/cities/{city}/moderation/overview',
    summary: 'Visão geral da cidade para a moderação (contadores e categorias).',
    tag: 'Moderação',
    access: 'sessao',
  }),
  R({
    method: 'GET',
    path: '/v1/cities/{city}/candidates',
    summary: 'Fila de candidatos (nada importado vai ao ar sem pessoa).',
    tag: 'Moderação',
    access: 'sessao',
    query: review.CandidateQuery,
  }),
  R({
    method: 'GET',
    path: '/v1/cities/{city}/candidates/queue',
    summary:
      'Fila por prioridade: lista curta primeiro, depois a nota do enriquecimento (só sugestões; nada é aplicado).',
    tag: 'Moderação',
    access: 'sessao',
    query: review.QueueQuery,
  }),
  R({
    method: 'POST',
    path: '/v1/cities/{city}/businesses/{slug}/review',
    summary: 'Aprovar, arquivar ou suprimir um candidato.',
    tag: 'Moderação',
    access: 'sessao+csrf',
    body: review.ReviewBody,
  }),
  R({
    method: 'POST',
    path: '/v1/cities/{city}/businesses/{slug}/core',
    summary: 'Nome, categoria, endereço e pin (moderação, com motivo; URL estável).',
    tag: 'Moderação',
    access: 'sessao+csrf',
    body: review.CoreBody,
  }),
  R({
    method: 'GET',
    path: '/v1/cities/{city}/duplicates',
    summary: 'Suspeitas de duplicidade (pontuação e motivos; nunca mescla).',
    tag: 'Moderação',
    access: 'sessao',
    query: review.DuplicateQuery,
  }),
  R({
    method: 'POST',
    path: '/v1/cities/{city}/duplicates/scan',
    summary: 'Procurar duplicidades agora na cidade inteira.',
    tag: 'Moderação',
    access: 'sessao+csrf',
  }),
  R({
    method: 'POST',
    path: '/v1/duplicates/{id}/decision',
    summary: 'Mesma empresa (arquiva uma e redireciona) ou empresas diferentes.',
    tag: 'Moderação',
    access: 'sessao+csrf',
    body: review.DuplicateDecision,
  }),
  R({
    method: 'GET',
    path: '/v1/cities/{city}/opening',
    summary: 'Prévia da abertura da cidade (só administrador com 2º fator).',
    tag: 'Moderação',
    access: 'sessao',
  }),
  R({
    method: 'POST',
    path: '/v1/cities/{city}/open',
    summary: 'Abrir a cidade e publicar os aprovados (relatório do que ficou de fora).',
    tag: 'Moderação',
    access: 'sessao+csrf',
    body: mod.ReasonBody,
  }),
  R({
    method: 'POST',
    path: '/v1/cities/{city}/close',
    summary: 'Tirar a cidade inteira do ar na hora.',
    tag: 'Moderação',
    access: 'sessao+csrf',
    body: mod.ReasonBody,
  }),
];

/** "/v1/cities/{city}" → "/v1/cities/:city" (formato do Fastify). */
export const toFastifyPath = (p: string) => p.replace(/\{([A-Za-z]+)\}/g, ':$1');

const PATH_PARAM: Record<string, { description: string; schema: object }> = {
  city: {
    description: 'Slug da cidade.',
    schema: { type: 'string', pattern: '^[a-z0-9]+(-[a-z0-9]+)*$', maxLength: 80 },
  },
  slug: {
    description: 'Slug da empresa.',
    schema: { type: 'string', pattern: '^[a-z0-9]+(-[a-z0-9]+)*$', maxLength: 80 },
  },
  id: { description: 'Identificador (UUID).', schema: { type: 'string', format: 'uuid' } },
  evidenceId: {
    description: 'Identificador do documento (UUID).',
    schema: { type: 'string', format: 'uuid' },
  },
};

const schemaOf = (s: ZodType, io: 'input' | 'output') => {
  const { $schema: _drop, ...rest } = z.toJSONSchema(s, { io, unrepresentable: 'any' }) as Record<
    string,
    unknown
  >;
  return rest;
};

function queryParams(q: ZodType) {
  const js = schemaOf(q, 'input') as { properties?: Record<string, object>; required?: string[] };
  return Object.entries(js.properties ?? {}).map(([name, schema]) => ({
    name,
    in: 'query',
    required: (js.required ?? []).includes(name),
    schema,
  }));
}

const ERRORS = {
  '400': 'Dados inválidos (`dados_invalidos` ou código da regra).',
  '401': 'Sem sessão.',
  '403': 'Sem CSRF, 2º fator pendente ou sem permissão.',
  '404': 'Não encontrado (também para quem não modera a cidade, sem revelar se ela existe).',
  '409': 'Conflito com a regra (código `<área>_<motivo>`).',
  '429': 'Limite de pedidos (por visitante) ou da regra.',
};

export function buildOpenApi(version = '0.1.0') {
  const paths: Record<string, Record<string, object>> = {};
  for (const r of ROUTES) {
    const params = [
      ...[...r.path.matchAll(/\{([A-Za-z]+)\}/g)].map(([, name]) => ({
        name,
        in: 'path',
        required: true,
        ...(PATH_PARAM[name!] ?? { schema: { type: 'string' } }),
      })),
      ...(r.query ? queryParams(r.query) : []),
    ];
    const ok = r.ok ?? { status: 200, description: 'Sucesso.' };
    const success =
      ok.status === 204
        ? { description: ok.description }
        : {
            description: ok.description,
            content: {
              [ok.contentType ?? 'application/json']: {
                schema: r.response
                  ? schemaOf(r.response, 'output')
                  : ok.contentType
                    ? { type: 'string', format: 'binary' }
                    : { type: 'object' },
              },
            },
          };
    const errors = Object.fromEntries(
      Object.entries(ERRORS)
        .filter(
          ([code]) =>
            !(r.access === 'publico' && (code === '401' || code === '403')) || r.method === 'POST',
        )
        .map(([code, description]) => [
          code,
          {
            description,
            content: { 'application/json': { schema: { $ref: '#/components/schemas/Erro' } } },
          },
        ]),
    );
    (paths[r.path] ??= {})[r.method.toLowerCase()] = {
      summary: r.summary,
      tags: [r.tag],
      ...(r.access === 'publico'
        ? { security: [] }
        : r.access === 'sessao'
          ? { security: [{ sessao: [] }] }
          : { security: [{ sessao: [], csrf: [] }] }),
      ...(params.length ? { parameters: params } : {}),
      ...(r.body
        ? {
            requestBody: {
              required: true,
              content: { 'application/json': { schema: schemaOf(r.body, 'input') } },
            },
          }
        : {}),
      responses: { [String(ok.status)]: success, ...errors },
    };
  }
  return {
    openapi: '3.1.0',
    info: {
      title: 'MinhaCidade360 — API',
      version,
      description:
        'Guia comercial multicidade (NUTEF). Rotas públicas de leitura, conta, posse/cadastro de empresa, perfil, moderação e métricas sem dado pessoal. ' +
        'Erros seguem `{ error: { code, message, requestId } }`; `code` é `<área>_<motivo>`. ' +
        'Rotas que alteram estado com sessão exigem o cabeçalho `x-csrf-token` (devolvido em login/cadastro/`/v1/auth/me`). ' +
        'Gerado de `apps/api/openapi/spec.ts` a partir dos esquemas que a própria API usa para validar.',
    },
    servers: [{ url: '/api', description: 'Pelo site (Traefik leva /api/v1 à API)' }],
    tags: [...new Set(ROUTES.map((r) => r.tag))].map((name) => ({ name })),
    components: {
      securitySchemes: {
        sessao: {
          type: 'apiKey',
          in: 'cookie',
          name: '__Host-mc_session',
          description: 'Cookie HttpOnly da sessão (`mc_session` em desenvolvimento).',
        },
        csrf: {
          type: 'apiKey',
          in: 'header',
          name: 'x-csrf-token',
          description: 'HMAC do token da sessão.',
        },
      },
      schemas: { Erro: schemaOf(ErrorResponse, 'output') },
    },
    paths,
  };
}
