/**
 * "Cadastrar minha empresa" (F1-08a, migração 0022): o próprio dono pede a inclusão — único caminho de um MEI entrar
 * no guia (decisão do dono, 29/11/2026). A regra vive em `mc.business_request`; aqui: contrato, CNPJ com dígito
 * verificador, contatos no mesmo formato do editor do perfil, URL da empresa e tradução dos erros.
 *  - GET  /v1/empresas/cidades — cidades que aceitam cadastro (abertas e em preparação) e as categorias.
 *  - POST /v1/empresas/cadastro — cria o pedido (sessão + CSRF); os documentos vão depois por
 *    POST /v1/claims/:id/evidence, como na reivindicação.
 */
import { isValidCnpj, normalizeCnpj, slugify } from '@mc360/domain';
import { runInSession, type SqlExecutor } from '@mc360/db';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { AuthApi } from '../auth/routes';
import { errorBody } from '../http';
import { validContact } from '../moderation/routes';

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const opt = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .nullable()
    .transform((v) => (v ? v : null));
export const Body = z.object({
  cidade: z.string().max(80).regex(SLUG),
  nome: z.string().trim().min(2).max(120),
  cnpj: z.string().trim().max(24),
  categoria: z.string().max(80).regex(SLUG),
  endereco: z
    .object({
      rua: opt(200),
      numero: opt(40),
      complemento: opt(120),
      bairro: opt(120),
      cep: opt(12),
      publico: z.boolean(),
    })
    .nullable()
    .optional(),
  contatos: z
    .array(
      z.object({
        canal: z.enum(['telefone', 'whatsapp', 'email', 'site', 'instagram', 'facebook']),
        valor: z.string().trim().min(1).max(200),
      }),
    )
    .max(5)
    .default([]),
  descricao: opt(1000),
  vinculo: z.enum(['proprietario', 'socio', 'representante_legal']),
  mensagem: opt(1000),
});

const ERRORS: Record<string, [number, string]> = {
  nao_autenticado: [401, 'Entre na sua conta para continuar.'],
  cidade_indisponivel: [404, 'Esta cidade não está recebendo cadastros.'],
  vinculo_invalido: [400, 'Escolha o seu vínculo com a empresa.'],
  cnpj_invalido: [400, 'Confira o CNPJ: 14 caracteres, com os dígitos verificadores certos.'],
  texto_longo: [400, 'A descrição e a mensagem têm no máximo 1000 caracteres.'],
  limite_usuario: [
    429,
    'Você já tem 5 pedidos em análise. Espere a moderação decidir algum antes de pedir outro.',
  ],
  limite_empresa: [429, 'Esta empresa já tem pedidos em análise. Espere a decisão da moderação.'],
  fale_com_suporte: [
    409,
    'Não dá para cadastrar este CNPJ por aqui. Fale com o suporte do MinhaCidade360 para entender o motivo.',
  ],
  outra_cidade: [409, 'Este CNPJ já está cadastrado em outra cidade do guia.'],
  ja_tem_dono: [409, 'Esta empresa já tem responsável no guia.'],
  ja_pendente: [409, 'Você já pediu esta empresa. Acompanhe em Meus pedidos.'],
  nome_invalido: [400, 'O nome da empresa precisa ter de 2 a 120 caracteres.'],
  nome_indica_encerramento: [
    409,
    'O nome indica empresa falida ou em liquidação, e empresa nessa situação não entra no guia.',
  ],
  categoria_invalida: [400, 'Escolha uma categoria da lista.'],
  endereco_invalido: [
    400,
    'Confira o endereço: CEP com 8 dígitos e, para mostrar no guia, pelo menos a rua ou o bairro.',
  ],
  contatos_demais: [400, 'Informe no máximo 5 contatos.'],
  sem_conteudo: [
    400,
    'Mostre o endereço comercial ou informe pelo menos um contato: sem isso o perfil não ajuda quem procura a empresa.',
  ],
};

export function inclusionError(
  error: unknown,
): { status: number; code: string; message: string } | null {
  const m = /^inclusao:([a-z_]+)$/.exec((error as { message?: string }).message ?? '');
  const hit = m ? ERRORS[m[1]!] : undefined;
  return m && hit ? { status: hit[0], code: `inclusao_${m[1]}`, message: hit[1] } : null;
}

export async function registerInclusionRoutes(
  app: FastifyInstance,
  deps: { db: SqlExecutor; authApi: AuthApi; rateMax: number },
): Promise<void> {
  const { db, authApi, rateMax } = deps;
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

  app.get('/v1/empresas/cidades', async (_req, reply) => {
    const { cities, categories } = await runInSession(db, { userId: null }, async (tx) => ({
      cities: (
        await tx.query<{ slug: string; name: string; uf: string; open: boolean }>(
          'SELECT slug, name, uf, open FROM mc.onboarding_cities()',
        )
      ).rows,
      categories: (
        await tx.query<{ slug: string; name: string }>(
          `SELECT slug, name FROM mc.categories WHERE status = 'ativa' ORDER BY name`,
        )
      ).rows,
    }));
    return reply.header('cache-control', 'public, max-age=300').send({ cities, categories });
  });

  app.post(
    '/v1/empresas/cadastro',
    { config: { rateLimit: { max: rateMax, timeWindow: '1 minute' } } },
    async (req, reply) => {
      const ctx = await authApi.guard(req, reply, { csrf: true, needComplete: true });
      if (!ctx) return reply;
      const parsed = Body.safeParse(req.body);
      if (!parsed.success)
        return fail(req, reply, 400, 'dados_invalidos', 'Confira os campos do cadastro.');
      const b = parsed.data;
      const cnpj = normalizeCnpj(b.cnpj);
      if (!isValidCnpj(cnpj))
        return fail(req, reply, 400, 'inclusao_cnpj_invalido', ERRORS.cnpj_invalido![1]);
      const bad = b.contatos.find((c) => !validContact(c.canal, c.valor));
      if (bad)
        return fail(
          req,
          reply,
          400,
          'inclusao_contato_invalido',
          `Confira o contato "${bad.valor.slice(0, 60)}": o formato não serve para ${bad.canal}.`,
        );
      const slug = slugify(b.nome);
      if (!slug) return fail(req, reply, 400, 'inclusao_nome_invalido', ERRORS.nome_invalido![1]);
      const e = b.endereco;
      try {
        const r = await runInSession(
          db,
          { role: 'mc_app', userId: ctx.userId, mfa: ctx.mfa },
          async (tx) =>
            (
              await tx.query<{
                r: { status: string; claim_id?: string; business_slug: string };
              }>(
                'SELECT mc.business_request($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8, $9, $10) AS r',
                [
                  b.cidade,
                  b.nome,
                  slug,
                  cnpj,
                  b.categoria,
                  e
                    ? JSON.stringify({
                        street: e.rua,
                        number: e.numero,
                        complement: e.complemento,
                        neighborhood: e.bairro,
                        postalCode: e.cep,
                        publish: e.publico,
                      })
                    : null,
                  JSON.stringify(b.contatos.map((c) => ({ channel: c.canal, value: c.valor }))),
                  b.descricao,
                  b.vinculo,
                  b.mensagem,
                ],
              )
            ).rows[0]!.r,
          { commit: true },
        );
        if (r.status === 'ja_no_guia')
          return reply
            .code(409)
            .header('cache-control', 'no-store')
            .send(
              (() => {
                const body = errorBody(
                  'inclusao_ja_no_guia',
                  'Esta empresa já está no guia. Abra o perfil dela e use "Sou o dono desta empresa".',
                  req.id,
                );
                return { ...body, error: { ...body.error, businessSlug: r.business_slug } };
              })(),
            );
        return reply
          .code(201)
          .header('cache-control', 'no-store')
          .send({
            claimId: r.claim_id,
            businessSlug: r.business_slug,
            kind: r.status === 'criado' ? 'inclusao' : 'posse',
          });
      } catch (error) {
        const mapped = inclusionError(error);
        if (!mapped) throw error;
        return fail(req, reply, mapped.status, mapped.code, mapped.message);
      }
    },
  );
}
