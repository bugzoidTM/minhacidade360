/**
 * Recuperação de senha e confirmação de e-mail por link (migração 0019). Regras e onde são testadas
 * (apps/api/test/email.test.ts):
 *  - o link leva um token de 256 bits no FRAGMENTO (`#t=`): o fragmento não vai ao servidor nem a logs de proxy;
 *    o banco guarda só o SHA-256; vale uma vez, vence (senha: 30 min; e-mail: 48 h) e só o último pedido vale;
 *  - "esqueci a senha" responde igual (202) exista a conta ou não, e no máximo 3 links por hora por conta;
 *  - redefinir aplica a mesma política de senha do cadastro e encerra TODAS as sessões da conta;
 *  - o envio do e-mail é feito fora da resposta (o tempo não revela se a conta existe) e nunca loga o link.
 */
import { runInSession, type SqlExecutor } from '@mc360/db';
import type { FastifyBaseLogger, FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { Mailer } from '../mail/mailer';
import { resetPasswordMessage, verifyEmailMessage } from '../mail/templates';
import { hashToken, newSessionToken } from './keys';
import { PASSWORD_MESSAGES, checkPassword, hashPassword } from './password';
import type { AuthApi } from './routes';

export interface MailDeps {
  mailer: Mailer;
  /** Endereço público do site, sem barra no fim (base dos links). */
  siteUrl: string;
}

type Purpose = 'redefinir_senha' | 'confirmar_email';
const TTL: Record<Purpose, string> = { redefinir_senha: '30 minutes', confirmar_email: '48 hours' };
const PAGE: Record<Purpose, string> = {
  redefinir_senha: '/redefinir-senha',
  confirmar_email: '/confirmar-email',
};

const run = <T>(db: SqlExecutor, fn: (tx: SqlExecutor) => Promise<T>) =>
  runInSession(db, { role: 'mc_app' }, fn, { commit: true });

export const Token = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
export const Forgot = z.object({ email: z.string().trim().min(3).max(254) });
export const Reset = z.object({ token: Token, password: z.string().max(256) });
export const VerifyEmail = z.object({ token: Token });

const LINK_INVALIDO =
  'Este link não vale mais: ele já foi usado, venceu ou foi trocado por um mais novo. Peça outro link.';

/**
 * Gera o link e (se houver conta ativa) envia. O token é criado ANTES; o envio acontece fora da resposta.
 * Devolve uma promessa do envio (os testes esperam por ela; as rotas não).
 */
export async function issueLink(
  db: SqlExecutor,
  mail: MailDeps,
  log: Pick<FastifyBaseLogger, 'warn'>,
  email: string,
  purpose: Purpose,
  /** `operador` = CLI conectado como dono do esquema (não pode assumir `mc_app`; chama a função direto). */
  as: 'runtime' | 'operador' = 'runtime',
): Promise<{ issued: boolean; sending: Promise<void> }> {
  const token = newSessionToken();
  const issue = async (tx: SqlExecutor) =>
    (
      await tx.query<{ user_id: string; email: string; display_name: string | null }>(
        'SELECT * FROM mc.auth_token_issue($1, $2, $3, $4::interval)',
        [email, purpose, hashToken(token), TTL[purpose]],
      )
    ).rows;
  const rows = as === 'operador' ? await issue(db) : await run(db, issue);
  const row = rows[0];
  if (!row) return { issued: false, sending: Promise.resolve() };
  const link = `${mail.siteUrl}${PAGE[purpose]}#t=${token}`;
  const message =
    purpose === 'redefinir_senha'
      ? resetPasswordMessage(row.email, row.display_name, link)
      : verifyEmailMessage(row.email, row.display_name, link);
  const sending = mail.mailer.send(message).catch((e: unknown) => {
    log.warn(
      { purpose, err: e instanceof Error ? e.message : String(e) },
      'e-mail de link não saiu',
    );
  });
  return { issued: true, sending };
}

export function registerEmailRoutes(
  scope: FastifyInstance,
  deps: {
    db: SqlExecutor;
    mail: MailDeps;
    guard: AuthApi['guard'];
    fail: (
      req: FastifyRequest,
      reply: FastifyReply,
      status: number,
      code: string,
      message: string,
    ) => FastifyReply;
    entryLimit: object;
  },
): void {
  const { db, mail, guard, fail, entryLimit } = deps;

  scope.post('/password/forgot', entryLimit, async (req, reply) => {
    const body = Forgot.safeParse(req.body);
    if (!body.success)
      return fail(req, reply, 400, 'dados_invalidos', 'Informe o e-mail da sua conta.');
    await issueLink(db, mail, req.log, body.data.email, 'redefinir_senha');
    // Mesma resposta exista a conta ou não.
    return reply.code(202).send({ ok: true });
  });

  scope.post('/password/reset', entryLimit, async (req, reply) => {
    const body = Reset.safeParse(req.body);
    if (!body.success) return fail(req, reply, 400, 'link_invalido', LINK_INVALIDO);
    const hash = hashToken(body.data.token);
    const owner = await run(
      db,
      async (tx) =>
        (
          await tx.query<{ email: string; display_name: string | null }>(
            'SELECT * FROM mc.auth_token_peek($1, $2)',
            [hash, 'redefinir_senha'],
          )
        ).rows[0],
    );
    if (!owner) return fail(req, reply, 400, 'link_invalido', LINK_INVALIDO);
    const problem = checkPassword(body.data.password, {
      email: owner.email,
      name: owner.display_name ?? undefined,
    });
    if (problem) return fail(req, reply, 400, 'senha_fraca', PASSWORD_MESSAGES[problem]);
    const newHash = await hashPassword(body.data.password);
    const userId = await run(
      db,
      async (tx) =>
        (
          await tx.query<{ r: string | null }>('SELECT mc.auth_password_reset($1, $2) AS r', [
            hash,
            newHash,
          ])
        ).rows[0]?.r ?? null,
    );
    if (!userId) return fail(req, reply, 400, 'link_invalido', LINK_INVALIDO);
    return reply.code(204).send();
  });

  scope.post('/email/verify', entryLimit, async (req, reply) => {
    const body = VerifyEmail.safeParse(req.body);
    if (!body.success) return fail(req, reply, 400, 'link_invalido', LINK_INVALIDO);
    const ok = await run(
      db,
      async (tx) =>
        (
          await tx.query<{ r: boolean }>('SELECT mc.auth_email_verify($1) AS r', [
            hashToken(body.data.token),
          ])
        ).rows[0]!.r,
    );
    if (!ok) return fail(req, reply, 400, 'link_invalido', LINK_INVALIDO);
    return reply.send({ verified: true });
  });

  const verified = (userId: string) =>
    run(
      db,
      async (tx) =>
        (await tx.query<{ v: boolean }>('SELECT mc.auth_email_verified($1) AS v', [userId]))
          .rows[0]!.v,
    );

  scope.get('/email', async (req, reply) => {
    const ctx = await guard(req, reply, { csrf: false });
    if (!ctx) return reply;
    return reply.send({ email: ctx.email, verified: await verified(ctx.userId) });
  });

  scope.post('/email/resend', entryLimit, async (req, reply) => {
    const ctx = await guard(req, reply, { csrf: true });
    if (!ctx) return reply;
    if (await verified(ctx.userId)) return reply.send({ verified: true });
    await issueLink(db, mail, req.log, ctx.email, 'confirmar_email');
    return reply.code(202).send({ verified: false, sent: true });
  });
}
