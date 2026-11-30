/**
 * Rotas de autenticação (F1-05a, ADR 0004 A). Decisões de segurança, por que existem e onde são testadas
 * (apps/api/test/auth.test.ts):
 *  - sessão = token opaco de 256 bits em cookie HttpOnly/SameSite=Lax (`__Host-` + Secure fora de dev);
 *    o banco guarda só o SHA-256; expira por tempo absoluto, ocioso (equipe: ≤ 4 h) e pode ser revogada;
 *  - CSRF: toda rota que altera estado e usa a sessão exige `x-csrf-token` (HMAC do token); login/cadastro
 *    (sem sessão) conferem `Origin` quando há lista de origens permitidas;
 *  - login: resposta e TEMPO iguais para e-mail inexistente, senha errada e conta bloqueada; bloqueio
 *    progressivo por conta (5ª falha: 1, 2, 4… até 60 min) + limite por IP em cada rota;
 *  - segundo fator TOTP: obrigatório para administrador/financeiro (a API só libera o resto da conta depois
 *    de cadastrado e verificado), cada código vale uma vez, e há 10 códigos de recuperação de uso único;
 *  - trocar a senha revoga todas as outras sessões;
 *  - nunca se registra senha, token, código nem segredo (nem em log, nem na auditoria).
 */
import { timingSafeEqual } from 'node:crypto';
import type { SqlExecutor } from '@mc360/db';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { errorBody } from '../http';
import {
  PASSWORD_MESSAGES,
  checkPassword,
  dummyHash,
  hashPassword,
  verifyPassword,
} from './password';
import * as repo from './repository';
import { hashToken, newRecoveryCodes, newSessionToken, type AuthKey } from './keys';
import { generateSecret, matchStep, otpauthUri } from './totp';
import { issueLink, registerEmailRoutes, type MailDeps } from './email-routes';

export interface AuthDeps {
  key: AuthKey;
  /** Cookie `Secure` + prefixo `__Host-` (obrigatório fora de desenvolvimento local, onde há HTTPS). */
  cookieSecure: boolean;
  /** Origens aceitas em POST sem sessão (ex.: https://minhacidade360.exemplo). Vazio = não confere. */
  allowedOrigins: string[];
  sessionTtlHours: number;
  sessionIdleHours: number;
  registrationOpen: boolean;
  /** Nome que aparece no aplicativo autenticador. */
  issuer: string;
  /** Limite por IP e por minuto nas rotas de entrada (login, cadastro, 2º fator). */
  entryRateMax: number;
  /** E-mail do sistema (0019). Ausente = sem recuperação de senha nem confirmação de e-mail por link. */
  mail?: MailDeps;
}

export type MfaState = 'nao_exigido' | 'verificado' | 'pendente' | 'cadastro_obrigatorio';

export interface AuthContext {
  userId: string;
  sessionId: string;
  email: string;
  name: string | null;
  mfa: boolean;
  mfaState: MfaState;
  isStaff: boolean;
  csrfToken: string;
  /** Contexto para `runInSession` (papel mc_app + usuário + MFA) — só use quando `complete`. */
  complete: boolean;
}

const EMAIL = /^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']{2,}$/;
export const email = z
  .string()
  .trim()
  .max(254)
  .regex(EMAIL)
  .transform((v) => v.toLowerCase());
export const Register = z.object({
  email,
  name: z.string().trim().min(2).max(80),
  password: z.string().max(256),
});
export const Login = z.object({ email, password: z.string().min(1).max(256) });
export const Code = z.object({ code: z.string().trim().min(6).max(12) });
export const Verify = z
  .object({
    code: z.string().trim().max(12).optional(),
    recoveryCode: z.string().trim().max(24).optional(),
  })
  .refine((v) => (v.code === undefined) !== (v.recoveryCode === undefined));
export const ChangePassword = z.object({
  currentPassword: z.string().min(1).max(256),
  newPassword: z.string().max(256),
});

const GENERIC_LOGIN_ERROR =
  'E-mail ou senha incorretos, ou o acesso está bloqueado por alguns minutos. Confira os dados e tente de novo.';

function readCookie(header: string | undefined, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) {
      try {
        return decodeURIComponent(part.slice(i + 1).trim());
      } catch {
        return null;
      }
    }
  }
  return null;
}

const mfaStateOf = (s: repo.SessionRow): MfaState =>
  s.mfa
    ? 'verificado'
    : s.totp_enrolled
      ? 'pendente'
      : s.mfa_mandatory
        ? 'cadastro_obrigatorio'
        : 'nao_exigido';

export interface AuthApi {
  /** Resolve a sessão do pedido (ou null). */
  authenticate(req: FastifyRequest): Promise<(AuthContext & { token: string }) | null>;
  /**
   * Porteiro das rotas protegidas: exige sessão (401), CSRF quando `csrf` (403) e 2º fator resolvido quando
   * `needComplete` (403). Já responde ao cliente quando devolve null.
   */
  guard(
    req: FastifyRequest,
    reply: FastifyReply,
    opts: { csrf: boolean; needComplete?: boolean },
  ): Promise<(AuthContext & { token: string }) | null>;
}

export async function registerAuthRoutes(
  app: FastifyInstance,
  deps: { db: SqlExecutor; auth: AuthDeps },
): Promise<AuthApi> {
  const { db, auth } = deps;
  const cookieName = auth.cookieSecure ? '__Host-mc_session' : 'mc_session';
  const maxAge = auth.sessionTtlHours * 3600;

  const setCookie = (reply: FastifyReply, token: string) =>
    reply.header(
      'set-cookie',
      `${cookieName}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${auth.cookieSecure ? '; Secure' : ''}`,
    );
  const clearCookie = (reply: FastifyReply) =>
    reply.header(
      'set-cookie',
      `${cookieName}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT${auth.cookieSecure ? '; Secure' : ''}`,
    );

  const authenticate: AuthApi['authenticate'] = async (req) => {
    const token = readCookie(req.headers.cookie, cookieName);
    if (!token || token.length > 100) return null;
    const row = await repo.getSession(db, hashToken(token), auth.sessionIdleHours);
    if (!row) return null;
    const state = mfaStateOf(row);
    return {
      token,
      userId: row.user_id,
      sessionId: row.session_id,
      email: row.email,
      name: row.display_name,
      mfa: row.mfa,
      mfaState: state,
      isStaff: row.is_staff,
      csrfToken: auth.key.csrfFor(token),
      complete: state === 'verificado' || state === 'nao_exigido',
    };
  };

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

  const payload = (c: AuthContext) => ({
    user: { id: c.userId, email: c.email, name: c.name },
    mfa: { state: c.mfaState, complete: c.complete },
    csrfToken: c.csrfToken,
  });

  const entryLimit = { config: { rateLimit: { max: auth.entryRateMax, timeWindow: '1 minute' } } };

  /** Exige sessão válida; `needComplete` também exige 2º fator resolvido; `csrf` confere o token. */
  async function guard(
    req: FastifyRequest,
    reply: FastifyReply,
    opts: { csrf: boolean; needComplete?: boolean },
  ): Promise<(AuthContext & { token: string }) | null> {
    const ctx = await authenticate(req);
    if (!ctx) {
      await fail(req, reply, 401, 'nao_autenticado', 'Entre na sua conta para continuar.');
      return null;
    }
    if (opts.csrf) {
      const sent = req.headers['x-csrf-token'];
      const a = Buffer.from(typeof sent === 'string' ? sent : '');
      const b = Buffer.from(ctx.csrfToken);
      if (a.length !== b.length || !timingSafeEqual(a, b)) {
        await fail(
          req,
          reply,
          403,
          'csrf_invalido',
          'Não foi possível confirmar o pedido. Recarregue a página e tente de novo.',
        );
        return null;
      }
    }
    if (opts.needComplete && !ctx.complete) {
      await fail(
        req,
        reply,
        403,
        ctx.mfaState === 'pendente' ? 'mfa_pendente' : 'mfa_cadastro_obrigatorio',
        ctx.mfaState === 'pendente'
          ? 'Confirme o código do aplicativo autenticador para continuar.'
          : 'Sua função exige verificação em duas etapas. Cadastre o aplicativo autenticador para continuar.',
      );
      return null;
    }
    return ctx;
  }

  async function startSession(
    reply: FastifyReply,
    userId: string,
  ): Promise<AuthContext & { token: string }> {
    const token = newSessionToken();
    await repo.createSession(db, userId, hashToken(token), auth.sessionTtlHours, false);
    const row = (await repo.getSession(db, hashToken(token), auth.sessionIdleHours))!;
    setCookie(reply, token);
    const state = mfaStateOf(row);
    return {
      token,
      userId: row.user_id,
      sessionId: row.session_id,
      email: row.email,
      name: row.display_name,
      mfa: row.mfa,
      mfaState: state,
      isStaff: row.is_staff,
      csrfToken: auth.key.csrfFor(token),
      complete: state === 'verificado' || state === 'nao_exigido',
    };
  }

  await app.register(
    async (scope) => {
      // Origem: um site de terceiros não consegue disparar login/cadastro por formulário em nome do visitante.
      scope.addHook('onRequest', async (req, reply) => {
        if (req.method === 'GET' || req.method === 'HEAD' || auth.allowedOrigins.length === 0)
          return;
        const origin = req.headers.origin;
        if (origin !== undefined && !auth.allowedOrigins.includes(origin)) {
          return fail(req, reply, 403, 'origem_invalida', 'Pedido de origem não permitida.');
        }
      });
      scope.addHook('onSend', async (_req, reply) => {
        void reply.header('cache-control', 'no-store');
      });

      scope.post('/register', entryLimit, async (req, reply) => {
        if (!auth.registrationOpen) {
          return fail(req, reply, 403, 'cadastro_fechado', 'O cadastro está fechado no momento.');
        }
        const body = Register.safeParse(req.body);
        if (!body.success) {
          return fail(
            req,
            reply,
            400,
            'dados_invalidos',
            'Confira o e-mail, o nome e a senha informados.',
          );
        }
        const { email: mail, name, password } = body.data;
        const problem = checkPassword(password, { email: mail, name });
        if (problem) return fail(req, reply, 400, 'senha_fraca', PASSWORD_MESSAGES[problem]);
        let userId: string;
        try {
          userId = await repo.register(db, mail, name, await hashPassword(password));
        } catch (error) {
          if ((error as { code?: string }).code === '23505') {
            return fail(
              req,
              reply,
              409,
              'cadastro_indisponivel',
              'Não foi possível concluir o cadastro. Se você já tem conta, entre.',
            );
          }
          throw error;
        }
        const ctx = await startSession(reply, userId);
        // Link de confirmação do e-mail (fora da resposta; falha de envio não impede o cadastro).
        if (auth.mail) await issueLink(db, auth.mail, req.log, mail, 'confirmar_email');
        return reply.code(201).send(payload(ctx));
      });

      scope.post('/login', entryLimit, async (req, reply) => {
        const body = Login.safeParse(req.body);
        if (!body.success)
          return fail(req, reply, 401, 'credenciais_invalidas', GENERIC_LOGIN_ERROR);
        const { email: mail, password } = body.data;
        const row = await repo.getLogin(db, mail);
        const locked = row?.locked_until
          ? new Date(row.locked_until).getTime() > Date.now()
          : false;
        // Sempre uma verificação de hash completa: mesmo tempo para "não existe", "bloqueada" e "senha errada".
        const ok = await verifyPassword(
          password,
          row && !locked ? row.password_hash : await dummyHash(),
        );
        if (!row || locked || !ok) {
          if (row && !locked) await repo.recordFailure(db, row.user_id);
          return fail(req, reply, 401, 'credenciais_invalidas', GENERIC_LOGIN_ERROR);
        }
        await repo.recordSuccess(db, row.user_id);
        const ctx = await startSession(reply, row.user_id);
        return reply.send(payload(ctx));
      });

      scope.get('/me', async (req, reply) => {
        const ctx = await authenticate(req);
        if (!ctx)
          return fail(req, reply, 401, 'nao_autenticado', 'Entre na sua conta para continuar.');
        return reply.send(payload(ctx));
      });

      scope.post('/logout', async (req, reply) => {
        const ctx = await guard(req, reply, { csrf: true });
        if (!ctx) return reply;
        await repo.revokeSession(db, hashToken(ctx.token));
        clearCookie(reply);
        return reply.code(204).send();
      });

      scope.post('/mfa/enroll', entryLimit, async (req, reply) => {
        const ctx = await guard(req, reply, { csrf: true });
        if (!ctx) return reply;
        if (ctx.mfaState === 'pendente' || ctx.mfaState === 'verificado') {
          return fail(
            req,
            reply,
            409,
            'mfa_ja_cadastrado',
            'A verificação em duas etapas já está ativa nesta conta.',
          );
        }
        const secret = generateSecret();
        if (!(await repo.totpBegin(db, ctx.userId, auth.key.encrypt(secret)))) {
          return fail(
            req,
            reply,
            409,
            'mfa_ja_cadastrado',
            'A verificação em duas etapas já está ativa nesta conta.',
          );
        }
        return reply.send({ secret, otpauthUri: otpauthUri(secret, ctx.email, auth.issuer) });
      });

      scope.post('/mfa/confirm', entryLimit, async (req, reply) => {
        const ctx = await guard(req, reply, { csrf: true });
        if (!ctx) return reply;
        const body = Code.safeParse(req.body);
        const row = await repo.totpGet(db, ctx.userId);
        if (!body.success || !row || row.confirmed) {
          return fail(
            req,
            reply,
            400,
            'codigo_invalido',
            'Código inválido. Confira o aplicativo autenticador e tente de novo.',
          );
        }
        const step = matchStep(auth.key.decrypt(row.secret_enc), body.data.code);
        if (step === null) {
          return fail(
            req,
            reply,
            400,
            'codigo_invalido',
            'Código inválido. Confira o aplicativo autenticador e tente de novo.',
          );
        }
        const codes = newRecoveryCodes();
        if (
          !(await repo.totpConfirm(
            db,
            ctx.userId,
            step,
            codes.map((c) => auth.key.recoveryHash(c)),
          ))
        ) {
          return fail(
            req,
            reply,
            409,
            'mfa_ja_cadastrado',
            'A verificação em duas etapas já está ativa nesta conta.',
          );
        }
        await repo.markSessionMfa(db, ctx.sessionId);
        return reply.send({ recoveryCodes: codes });
      });

      scope.post('/mfa/verify', entryLimit, async (req, reply) => {
        const ctx = await guard(req, reply, { csrf: true });
        if (!ctx) return reply;
        const bad = () =>
          fail(
            req,
            reply,
            401,
            'codigo_invalido',
            'Código inválido ou acesso bloqueado por alguns minutos. Tente de novo.',
          );
        const body = Verify.safeParse(req.body);
        if (!body.success || ctx.mfaState !== 'pendente') return bad();
        const login = await repo.getLogin(db, ctx.email);
        if (!login || (login.locked_until && new Date(login.locked_until).getTime() > Date.now()))
          return bad();

        let ok = false;
        if (body.data.recoveryCode !== undefined) {
          ok = await repo.useRecovery(
            db,
            ctx.userId,
            auth.key.recoveryHash(body.data.recoveryCode),
          );
        } else {
          const totp = await repo.totpGet(db, ctx.userId);
          const step = totp?.confirmed
            ? matchStep(auth.key.decrypt(totp.secret_enc), body.data.code ?? '')
            : null;
          ok = step !== null && (await repo.totpUseStep(db, ctx.userId, step));
        }
        if (!ok) {
          await repo.recordFailure(db, ctx.userId);
          await repo.audit(db, ctx.userId, 'mfa_falha');
          return bad();
        }
        await repo.markSessionMfa(db, ctx.sessionId);
        await repo.audit(db, ctx.userId, 'mfa_ok');
        const remaining =
          body.data.recoveryCode !== undefined
            ? await repo.recoveryRemaining(db, ctx.userId)
            : null;
        return reply.send({
          mfa: { state: 'verificado', complete: true },
          recoveryCodesLeft: remaining,
        });
      });

      scope.post('/password', entryLimit, async (req, reply) => {
        const ctx = await guard(req, reply, { csrf: true, needComplete: true });
        if (!ctx) return reply;
        const body = ChangePassword.safeParse(req.body);
        if (!body.success)
          return fail(req, reply, 400, 'dados_invalidos', 'Confira as senhas informadas.');
        const current = await repo.getPasswordHash(db, ctx.userId);
        if (!current || !(await verifyPassword(body.data.currentPassword, current))) {
          return fail(req, reply, 401, 'senha_atual_incorreta', 'A senha atual está incorreta.');
        }
        const problem = checkPassword(body.data.newPassword, {
          email: ctx.email,
          name: ctx.name ?? undefined,
        });
        if (problem) return fail(req, reply, 400, 'senha_fraca', PASSWORD_MESSAGES[problem]);
        await repo.changePassword(
          db,
          ctx.userId,
          await hashPassword(body.data.newPassword),
          ctx.sessionId,
        );
        return reply.code(204).send();
      });

      if (auth.mail) registerEmailRoutes(scope, { db, mail: auth.mail, guard, fail, entryLimit });
    },
    { prefix: '/v1/auth' },
  );

  return { authenticate, guard };
}
