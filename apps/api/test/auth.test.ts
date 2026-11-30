import { createHash } from 'node:crypto';
import { runInSession, seedAll } from '@mc360/db';
import { createTestDb, type TestDb } from '@mc360/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp, type BuiltApp } from '../src/app';
import { AuthKey } from '../src/auth/keys';
import type { AuthDeps } from '../src/auth/routes';
import { codeAt, stepOf } from '../src/auth/totp';

let t: TestDb;
let app: BuiltApp;
const key = AuthKey.random();
const PASSWORD = 'cavalo bateria grampo certo';

const authDeps = (over: Partial<AuthDeps> = {}): AuthDeps => ({
  key,
  cookieSecure: false,
  allowedOrigins: [],
  sessionTtlHours: 168,
  sessionIdleHours: 24,
  registrationOpen: true,
  issuer: 'MinhaCidade360',
  entryRateMax: 10_000,
  ...over,
});

/** Navegador mínimo: guarda o cookie da sessão e o token de CSRF, como a tela faz. */
class Browser {
  cookie = '';
  csrf = '';
  constructor(private readonly target: () => BuiltApp = () => app) {}

  async call(
    method: 'GET' | 'POST',
    url: string,
    body?: unknown,
    headers: Record<string, string> = {},
  ) {
    const res = await this.target().inject({
      method,
      url,
      payload: body as object | undefined,
      headers: {
        ...(this.cookie ? { cookie: this.cookie } : {}),
        ...(this.csrf ? { 'x-csrf-token': this.csrf } : {}),
        ...headers,
      },
    });
    const raw = res.headers['set-cookie'];
    const setCookie = Array.isArray(raw) ? raw[0] : raw;
    if (setCookie) {
      const [pair = ''] = setCookie.split(';');
      this.cookie = pair.endsWith('=') ? '' : pair;
    }
    const json = res.body
      ? (() => {
          try {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            return JSON.parse(res.body) as Record<string, any>;
          } catch {
            return {};
          }
        })()
      : {};
    if (typeof json.csrfToken === 'string') this.csrf = json.csrfToken;
    return { status: res.statusCode, body: json, headers: res.headers, setCookie, text: res.body };
  }
  post = (url: string, body?: unknown, headers?: Record<string, string>) =>
    this.call('POST', url, body, headers);
  get = (url: string) => this.call('GET', url);
  get token() {
    return this.cookie.split('=')[1] ?? '';
  }
}

let counter = 0;
const newEmail = () => `pessoa${++counter}-${Date.now()}@exemplo.test`;
const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const sql = async (q: string, p: unknown[] = []) =>
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (await t.db.query<Record<string, any>>(q, p)).rows;

async function signUp(email = newEmail(), name = 'Ana Souza') {
  const b = new Browser();
  const res = await b.post('/v1/auth/register', { email, name, password: PASSWORD });
  expect(res.status).toBe(201);
  return { b, email, userId: res.body.user.id as string };
}
const login = async (email: string, password = PASSWORD) => {
  const b = new Browser();
  const res = await b.post('/v1/auth/login', { email, password });
  return { b, res };
};

async function enrollMfa(b: Browser) {
  const enroll = await b.post('/v1/auth/mfa/enroll');
  expect(enroll.status).toBe(200);
  const secret = enroll.body.secret as string;
  const confirm = await b.post('/v1/auth/mfa/confirm', {
    code: codeAt(secret, stepOf(Date.now())),
  });
  expect(confirm.status).toBe(200);
  return { secret, recoveryCodes: confirm.body.recoveryCodes as string[] };
}

beforeAll(async () => {
  t = await createTestDb();
  await seedAll(t.db, { env: 'test', includeTestCity: true });
  app = await buildApp({ db: t.db, version: 'teste', logLevel: 'silent', auth: authDeps() });
}, 180_000);
afterAll(async () => {
  await app.close();
  await t.close();
});

describe('cadastro e sessão', () => {
  it('cadastra, abre sessão por cookie seguro e nunca devolve hash nem token do banco', async () => {
    const { b, email } = await signUp();
    expect(b.cookie).toMatch(/^mc_session=[A-Za-z0-9_-]{43}$/);
    const me = await b.get('/v1/auth/me');
    expect(me.status).toBe(200);
    expect(me.body.user).toMatchObject({ email, name: 'Ana Souza' });
    expect(me.body.mfa).toEqual({ state: 'nao_exigido', complete: true });
    expect(me.headers['cache-control']).toBe('no-store');
    expect(me.text).not.toMatch(/argon2|password|hash/i);
    // o banco guarda só o SHA-256 do token
    const rows = await sql('SELECT token_hash FROM mc.user_sessions WHERE token_hash = $1', [
      sha(b.token),
    ]);
    expect(rows).toHaveLength(1);
    expect(
      await sql('SELECT 1 FROM mc.user_sessions WHERE token_hash = $1', [b.token]),
    ).toHaveLength(0);
  });

  it('o cookie tem HttpOnly e SameSite=Lax; em ambiente seguro vira __Host- com Secure', async () => {
    const plain = await new Browser().post('/v1/auth/register', {
      email: newEmail(),
      name: 'Bia Lima',
      password: PASSWORD,
    });
    expect(plain.setCookie).toMatch(/HttpOnly/);
    expect(plain.setCookie).toMatch(/SameSite=Lax/);
    expect(plain.setCookie).toMatch(/Path=\//);
    expect(plain.setCookie).not.toMatch(/Secure/);
    const secure = await buildApp({
      db: t.db,
      version: 't',
      logLevel: 'silent',
      auth: authDeps({ cookieSecure: true }),
    });
    const res = await new Browser(() => secure).post('/v1/auth/register', {
      email: newEmail(),
      name: 'Caio Lima',
      password: PASSWORD,
    });
    expect(res.setCookie).toMatch(/^__Host-mc_session=/);
    expect(res.setCookie).toMatch(/; Secure/);
    expect(res.setCookie).not.toMatch(/Domain=/i);
    await secure.close();
  });

  it('recusa senha fraca, e-mail inválido e corpo estranho; cadastro duplicado não revela nada além de "indisponível"', async () => {
    const post = (body: unknown) => new Browser().post('/v1/auth/register', body);
    expect(
      (await post({ email: newEmail(), name: 'Ana Souza', password: '123456' })).body.error.code,
    ).toBe('senha_fraca');
    expect(
      (await post({ email: newEmail(), name: 'Ana Souza', password: 'senha12345' })).body.error
        .code,
    ).toBe('senha_fraca');
    expect(
      (await post({ email: 'sem-arroba', name: 'Ana Souza', password: PASSWORD })).status,
    ).toBe(400);
    expect((await post({ email: newEmail(), name: 'A', password: PASSWORD })).status).toBe(400);
    expect((await post('texto solto')).status).toBeGreaterThanOrEqual(400);
    const { email } = await signUp();
    const dup = await post({
      email: email.toUpperCase(),
      name: 'Outra Pessoa',
      password: PASSWORD,
    });
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe('cadastro_indisponivel');
  });

  it('cadastro fechado => 403 e nada é criado', async () => {
    const closed = await buildApp({
      db: t.db,
      version: 't',
      logLevel: 'silent',
      auth: authDeps({ registrationOpen: false }),
    });
    const email = newEmail();
    const res = await new Browser(() => closed).post('/v1/auth/register', {
      email,
      name: 'Ana Souza',
      password: PASSWORD,
    });
    expect(res.status).toBe(403);
    expect(await sql('SELECT 1 FROM mc.users WHERE email = $1', [email])).toHaveLength(0);
    await closed.close();
  });

  it('sem autenticação configurada as rotas não existem', async () => {
    const bare = await buildApp({ db: t.db, version: 't', logLevel: 'silent' });
    expect(
      (await bare.inject({ method: 'POST', url: '/v1/auth/login', payload: {} })).statusCode,
    ).toBe(404);
    await bare.close();
  });
});

describe('login', () => {
  it('entra com a senha certa; e-mail inexistente e senha errada dão a MESMA resposta', async () => {
    const { email } = await signUp();
    const ok = await login(email);
    expect(ok.res.status).toBe(200);
    expect(ok.res.body.user.email).toBe(email);
    const wrong = await login(email, 'senha errada de propósito');
    const unknown = await login('ninguem@exemplo.test');
    expect(wrong.res.status).toBe(401);
    expect(unknown.res.status).toBe(401);
    expect(wrong.res.body).toEqual({
      error: { ...wrong.res.body.error, requestId: expect.any(String) },
    });
    expect(unknown.res.body.error.code).toBe(wrong.res.body.error.code);
    expect(unknown.res.body.error.message).toBe(wrong.res.body.error.message);
    expect(wrong.b.cookie).toBe('');
    expect(unknown.b.cookie).toBe('');
  });

  it('o e-mail é tratado sem diferença de caixa e espaços', async () => {
    const { email } = await signUp();
    expect((await login(`  ${email.toUpperCase()} `)).res.status).toBe(200);
  });

  it('bloqueio progressivo: a 5ª falha trava; mesmo com a senha certa continua negado; depois do prazo volta e zera', async () => {
    const { email, userId } = await signUp();
    for (let i = 0; i < 5; i++)
      expect((await login(email, 'errada nº ' + i + ' xxxx')).res.status).toBe(401);
    const row = (
      await sql(
        'SELECT failed_attempts, locked_until FROM mc.user_credentials WHERE user_id = $1',
        [userId],
      )
    )[0]!;
    expect(row.failed_attempts).toBe(5);
    const lockMs = new Date(row.locked_until).getTime() - Date.now();
    expect(lockMs).toBeGreaterThan(40_000);
    expect(lockMs).toBeLessThan(70_000);
    const blocked = await login(email); // senha CERTA, mas conta travada
    expect(blocked.res.status).toBe(401);
    expect(blocked.res.body.error.code).toBe('credenciais_invalidas');
    // o travamento só estende com novas falhas reais, não com tentativas durante o bloqueio
    expect(
      (
        await sql('SELECT failed_attempts FROM mc.user_credentials WHERE user_id = $1', [userId])
      )[0]!.failed_attempts,
    ).toBe(5);
    await sql(
      `UPDATE mc.user_credentials SET locked_until = now() - interval '1 second' WHERE user_id = $1`,
      [userId],
    );
    expect((await login(email)).res.status).toBe(200);
    expect(
      (
        await sql(
          'SELECT failed_attempts, locked_until FROM mc.user_credentials WHERE user_id = $1',
          [userId],
        )
      )[0],
    ).toEqual({
      failed_attempts: 0,
      locked_until: null,
    });
  });

  it('a falha seguinte dobra o bloqueio (2 min) e o teto é de 60 min', async () => {
    const { email, userId } = await signUp();
    await sql('UPDATE mc.user_credentials SET failed_attempts = 5 WHERE user_id = $1', [userId]);
    await login(email, 'errada de novo xxxx');
    const at6 =
      new Date(
        (await sql('SELECT locked_until FROM mc.user_credentials WHERE user_id = $1', [userId]))[0]!
          .locked_until,
      ).getTime() - Date.now();
    expect(at6).toBeGreaterThan(100_000);
    expect(at6).toBeLessThan(130_000);
    await sql(
      'UPDATE mc.user_credentials SET failed_attempts = 40, locked_until = NULL WHERE user_id = $1',
      [userId],
    );
    await login(email, 'errada de novo yyyy');
    const capped =
      new Date(
        (await sql('SELECT locked_until FROM mc.user_credentials WHERE user_id = $1', [userId]))[0]!
          .locked_until,
      ).getTime() - Date.now();
    expect(capped).toBeGreaterThan(59 * 60_000);
    expect(capped).toBeLessThan(61 * 60_000);
  });

  it('a auditoria registra os eventos sem senha, token ou e-mail', async () => {
    const { email, userId } = await signUp();
    await login(email, 'errada para auditar');
    await login(email);
    const logs = await sql(
      `SELECT action, metadata::text AS m FROM mc.audit_logs WHERE object_type = 'usuario' AND object_id = $1 ORDER BY id`,
      [userId],
    );
    expect(logs.map((l) => l.action)).toEqual(['cadastro', 'login_falha', 'login_ok']);
    const all = JSON.stringify(logs);
    expect(all).not.toContain(email);
    expect(all).not.toMatch(/argon2|senha|password|token/i);
  });
});

describe('sessão: CSRF, origem, expiração e revogação', () => {
  it('sair exige o token de CSRF; com ele revoga a sessão no banco e apaga o cookie', async () => {
    const { b } = await signUp();
    const old = b.cookie;
    const csrf = b.csrf;
    b.csrf = '';
    const semCsrf = await b.post('/v1/auth/logout');
    expect(semCsrf.status).toBe(403);
    expect(semCsrf.body.error.code).toBe('csrf_invalido');
    expect((await b.get('/v1/auth/me')).status).toBe(200); // continua logado
    b.csrf = 'token-errado';
    expect((await b.post('/v1/auth/logout')).status).toBe(403);
    b.csrf = csrf;
    const out = await b.post('/v1/auth/logout');
    expect(out.status).toBe(204);
    expect(out.setCookie).toMatch(/Max-Age=0/);
    const replay = new Browser();
    replay.cookie = old;
    expect((await replay.get('/v1/auth/me')).status).toBe(401); // token antigo não vale mais
  });

  it('o token de CSRF de outra sessão não serve', async () => {
    const a = await signUp();
    const c = await signUp();
    a.b.csrf = c.b.csrf;
    expect((await a.b.post('/v1/auth/logout')).status).toBe(403);
  });

  it('com origens permitidas, login e cadastro vindos de outro site são recusados', async () => {
    const strict = await buildApp({
      db: t.db,
      version: 't',
      logLevel: 'silent',
      auth: authDeps({ allowedOrigins: ['https://minhacidade.exemplo'] }),
    });
    const { email } = await signUp();
    const b = new Browser(() => strict);
    const evil = await b.post(
      '/v1/auth/login',
      { email, password: PASSWORD },
      { origin: 'https://site-malicioso.test' },
    );
    expect(evil.status).toBe(403);
    expect(evil.body.error.code).toBe('origem_invalida');
    expect(b.cookie).toBe('');
    expect(
      (
        await b.post(
          '/v1/auth/login',
          { email, password: PASSWORD },
          { origin: 'https://minhacidade.exemplo' },
        )
      ).status,
    ).toBe(200);
    expect(
      (await new Browser(() => strict).post('/v1/auth/login', { email, password: PASSWORD }))
        .status,
    ).toBe(200); // sem Origin (cliente que não é navegador)
    await strict.close();
  });

  it('sessão expira por prazo absoluto e por tempo ocioso; equipe tem ocioso de 4 h', async () => {
    const { b, userId } = await signUp();
    await sql(
      `UPDATE mc.user_sessions SET last_seen_at = now() - interval '5 hours' WHERE token_hash = $1`,
      [sha(b.token)],
    );
    expect((await b.get('/v1/auth/me')).status).toBe(200); // comum: 5 h ocioso ainda vale (limite 24 h)
    const staff = await signUp();
    const city = (await sql('SELECT id FROM mc.cities LIMIT 1'))[0]!.id;
    await sql(`INSERT INTO mc.memberships (user_id, role, city_id) VALUES ($1, 'moderador', $2)`, [
      staff.userId,
      city,
    ]);
    await sql(
      `UPDATE mc.user_sessions SET last_seen_at = now() - interval '5 hours' WHERE token_hash = $1`,
      [sha(staff.b.token)],
    );
    expect((await staff.b.get('/v1/auth/me')).status).toBe(401); // moderador: 5 h ocioso já não vale
    await sql(
      `UPDATE mc.user_sessions SET last_seen_at = now() - interval '25 hours' WHERE token_hash = $1`,
      [sha(b.token)],
    );
    expect((await b.get('/v1/auth/me')).status).toBe(401);
    const fresh = await signUp();
    await sql(
      `UPDATE mc.user_sessions SET expires_at = now() - interval '1 second' WHERE token_hash = $1`,
      [sha(fresh.b.token)],
    );
    expect((await fresh.b.get('/v1/auth/me')).status).toBe(401);
    expect(userId).toBeTruthy();
  });

  it('usuário suspenso perde a sessão na hora', async () => {
    const { b, userId } = await signUp();
    expect((await b.get('/v1/auth/me')).status).toBe(200);
    await sql(`UPDATE mc.users SET status = 'suspenso' WHERE id = $1`, [userId]);
    expect((await b.get('/v1/auth/me')).status).toBe(401);
  });

  it('cookie forjado, vazio ou gigante => 401 sem erro 500', async () => {
    for (const cookie of [
      'mc_session=',
      'mc_session=' + 'a'.repeat(5000),
      'mc_session=%E0%A4%A',
      'outro=1',
      'mc_session=nao-existe',
    ]) {
      const b = new Browser();
      b.cookie = cookie;
      expect((await b.get('/v1/auth/me')).status, cookie.slice(0, 20)).toBe(401);
    }
  });

  it('no máximo 10 sessões ativas por usuário: as mais antigas caem', async () => {
    const { email } = await signUp();
    const browsers: Browser[] = [];
    for (let i = 0; i < 11; i++) browsers.push((await login(email)).b);
    expect((await browsers[0]!.get('/v1/auth/me')).status).toBe(401);
    expect((await browsers[10]!.get('/v1/auth/me')).status).toBe(200);
  });
});

describe('segundo fator (TOTP)', () => {
  it('cadastro: enroll → confirma com código → recebe 10 códigos de recuperação (uma vez)', async () => {
    const { b, userId } = await signUp();
    const enroll = await b.post('/v1/auth/mfa/enroll');
    expect(enroll.body.otpauthUri).toMatch(/^otpauth:\/\/totp\//);
    expect(enroll.body.secret).toMatch(/^[A-Z2-7]{32}$/);
    const row = (
      await sql('SELECT secret_enc, confirmed_at FROM mc.user_totp WHERE user_id = $1', [userId])
    )[0]!;
    expect(row.confirmed_at).toBeNull();
    expect(row.secret_enc).not.toContain(enroll.body.secret); // segredo cifrado no banco
    expect((await b.post('/v1/auth/mfa/confirm', { code: '000000' })).status).toBe(400);
    const code = codeAt(enroll.body.secret, stepOf(Date.now()));
    const confirm = await b.post('/v1/auth/mfa/confirm', { code });
    expect(confirm.status).toBe(200);
    expect(confirm.body.recoveryCodes).toHaveLength(10);
    expect(
      JSON.stringify(
        await sql('SELECT code_hash FROM mc.user_recovery_codes WHERE user_id = $1', [userId]),
      ),
    ).not.toContain(confirm.body.recoveryCodes[0].replace('-', ''));
    expect((await b.get('/v1/auth/me')).body.mfa).toEqual({ state: 'verificado', complete: true });
    expect((await b.post('/v1/auth/mfa/enroll')).status).toBe(409); // já ativo
  });

  it('com TOTP ativo o login fica "pendente" até verificar; ações da conta ficam travadas', async () => {
    const { b, email } = await signUp();
    const { secret } = await enrollMfa(b);
    const l = await login(email);
    expect(l.res.body.mfa).toEqual({ state: 'pendente', complete: false });
    const pwd = await l.b.post('/v1/auth/password', {
      currentPassword: PASSWORD,
      newPassword: 'outra frase bem longa 77',
    });
    expect(pwd.status).toBe(403);
    expect(pwd.body.error.code).toBe('mfa_pendente');
    expect((await l.b.post('/v1/auth/mfa/verify', { code: '123456' })).status).toBe(401);
    const code = codeAt(secret, stepOf(Date.now()) + 1); // intervalo seguinte: dentro da janela e ainda não usado
    const ok = await l.b.post('/v1/auth/mfa/verify', { code });
    expect(ok.status).toBe(200);
    expect((await l.b.get('/v1/auth/me')).body.mfa).toEqual({
      state: 'verificado',
      complete: true,
    });
  });

  it('o mesmo código não vale duas vezes (anti-replay), nem em outra sessão', async () => {
    const { b, email } = await signUp();
    const { secret } = await enrollMfa(b);
    const code = codeAt(secret, stepOf(Date.now()) + 1);
    const first = await login(email);
    expect((await first.b.post('/v1/auth/mfa/verify', { code })).status).toBe(200);
    const second = await login(email);
    expect((await second.b.post('/v1/auth/mfa/verify', { code })).status).toBe(401);
    // o código confirmado no cadastro (intervalo atual) também não pode ser reaproveitado
    const third = await login(email);
    expect(
      (await third.b.post('/v1/auth/mfa/verify', { code: codeAt(secret, stepOf(Date.now())) }))
        .status,
    ).toBe(401);
  });

  it('código de recuperação vale uma única vez e é conferido sem hífen/caixa', async () => {
    const { b, email } = await signUp();
    const { recoveryCodes } = await enrollMfa(b);
    const l = await login(email);
    const used = recoveryCodes[0]!;
    const ok = await l.b.post('/v1/auth/mfa/verify', {
      recoveryCode: used.toLowerCase().replace('-', ' '),
    });
    expect(ok.status).toBe(200);
    expect(ok.body.recoveryCodesLeft).toBe(9);
    const again = await login(email);
    expect((await again.b.post('/v1/auth/mfa/verify', { recoveryCode: used })).status).toBe(401);
    expect(
      (await again.b.post('/v1/auth/mfa/verify', { recoveryCode: 'AAAAA-BBBBB' })).status,
    ).toBe(401);
    const audit = await sql(
      `SELECT action FROM mc.audit_logs WHERE object_type = 'usuario' AND action LIKE 'mfa_%' ORDER BY id DESC LIMIT 3`,
    );
    expect(audit.map((a) => a.action)).toContain('mfa_falha');
  });

  it('as falhas no 2º fator contam para o bloqueio da conta', async () => {
    const { b, email, userId } = await signUp();
    await enrollMfa(b);
    const l = await login(email);
    for (let i = 0; i < 5; i++)
      expect((await l.b.post('/v1/auth/mfa/verify', { code: '000000' })).status).toBe(401);
    expect(
      (await sql('SELECT locked_until FROM mc.user_credentials WHERE user_id = $1', [userId]))[0]!
        .locked_until,
    ).not.toBeNull();
  });

  it('verify exige corpo com código OU código de recuperação, nunca os dois', async () => {
    const { b, email } = await signUp();
    await enrollMfa(b);
    const l = await login(email);
    expect((await l.b.post('/v1/auth/mfa/verify', {})).status).toBe(401);
    expect(
      (await l.b.post('/v1/auth/mfa/verify', { code: '123456', recoveryCode: 'AAAAA-BBBBB' }))
        .status,
    ).toBe(401);
  });
});

describe('administrador: 2º fator obrigatório e integração com o RLS', () => {
  it('sem TOTP cadastrado o admin NÃO ganha acesso; depois de cadastrar e verificar, o banco o reconhece', async () => {
    const { email, userId } = await signUp();
    await sql(`INSERT INTO mc.memberships (user_id, role) VALUES ($1, 'administrador')`, [userId]);
    const l = await login(email);
    expect(l.res.body.mfa).toEqual({ state: 'cadastro_obrigatorio', complete: false });
    const blocked = await l.b.post('/v1/auth/password', {
      currentPassword: PASSWORD,
      newPassword: 'outra frase bem longa 77',
    });
    expect(blocked.body.error.code).toBe('mfa_cadastro_obrigatorio');

    const asAdmin = async (
      ctx: NonNullable<Awaited<ReturnType<NonNullable<BuiltApp['authApi']>['authenticate']>>>,
    ) =>
      (
        await runInSession(t.db, { userId: ctx.userId, mfa: ctx.mfa }, (tx) =>
          tx.query<{ a: boolean }>('SELECT mc.is_admin() AS a'),
        )
      ).rows[0]!.a;
    const ctxBefore = (await app.authApi!.authenticate({
      headers: { cookie: l.b.cookie },
    } as never))!;
    expect(await asAdmin(ctxBefore)).toBe(false); // sem MFA o RLS não dá poder de administrador

    await enrollMfa(l.b);
    const ctxAfter = (await app.authApi!.authenticate({
      headers: { cookie: l.b.cookie },
    } as never))!;
    expect(ctxAfter).toMatchObject({ mfa: true, complete: true, isStaff: true });
    expect(await asAdmin(ctxAfter)).toBe(true);

    // novo login: volta a "pendente" e só o código libera
    const again = await login(email);
    expect(again.res.body.mfa.state).toBe('pendente');
    const pending = (await app.authApi!.authenticate({
      headers: { cookie: again.b.cookie },
    } as never))!;
    expect(await asAdmin(pending)).toBe(false);
  });
});

describe('troca de senha', () => {
  it('confere a senha atual, aplica a política e derruba as outras sessões', async () => {
    const { b, email } = await signUp();
    const other = await login(email);
    const wrong = await b.post('/v1/auth/password', {
      currentPassword: 'não é essa senha',
      newPassword: 'frase nova bem comprida 9',
    });
    expect(wrong.status).toBe(401);
    const weak = await b.post('/v1/auth/password', {
      currentPassword: PASSWORD,
      newPassword: 'curta',
    });
    expect(weak.body.error.code).toBe('senha_fraca');
    const ok = await b.post('/v1/auth/password', {
      currentPassword: PASSWORD,
      newPassword: 'frase nova bem comprida 9',
    });
    expect(ok.status).toBe(204);
    expect((await b.get('/v1/auth/me')).status).toBe(200); // a sessão atual continua
    expect((await other.b.get('/v1/auth/me')).status).toBe(401); // as outras caíram
    expect((await login(email, PASSWORD)).res.status).toBe(401); // senha antiga não entra mais
    expect((await login(email, 'frase nova bem comprida 9')).res.status).toBe(200);
    const events = await sql(
      `SELECT action FROM mc.audit_logs WHERE action = 'senha_alterada' ORDER BY id DESC LIMIT 1`,
    );
    expect(events).toHaveLength(1);
  });
});

describe('limite por IP e isolamento no banco', () => {
  it('muitas tentativas de login em um minuto => 429', async () => {
    const limited = await buildApp({
      db: t.db,
      version: 't',
      logLevel: 'silent',
      auth: authDeps({ entryRateMax: 3 }),
    });
    const statuses: number[] = [];
    for (let i = 0; i < 5; i++)
      statuses.push(
        (
          await new Browser(() => limited).post(
            '/v1/auth/login',
            { email: 'x@exemplo.test', password: 'qualquer coisa longa' },
            { 'x-forwarded-for': '203.0.113.21' }, // visitante (vem pelo Traefik ou pelo repasse do site)
          )
        ).status,
      );
    expect(statuses.slice(0, 3)).toEqual([401, 401, 401]);
    expect(statuses.slice(3)).toEqual([429, 429]);
    await limited.close();
  });

  it('o papel da API não lê as tabelas de credenciais; o worker nem executa as funções', async () => {
    for (const table of ['user_credentials', 'user_sessions', 'user_totp', 'user_recovery_codes']) {
      await expect(
        runInSession(t.db, { role: 'mc_app' }, (tx) => tx.query(`SELECT * FROM mc.${table}`)),
      ).rejects.toThrow(/permission denied/);
      await expect(
        runInSession(t.db, { role: 'mc_worker' }, (tx) => tx.query(`SELECT * FROM mc.${table}`)),
      ).rejects.toThrow(/permission denied/);
    }
    await expect(
      runInSession(t.db, { role: 'mc_worker' }, (tx) =>
        tx.query(`SELECT * FROM mc.auth_get_login('a@b.co')`),
      ),
    ).rejects.toThrow(/permission denied/);
    await expect(
      runInSession(t.db, { role: 'mc_app' }, (tx) =>
        tx.query(`SELECT mc.auth_audit(gen_random_uuid(), 'login_ok')`),
      ),
    ).rejects.toThrow(/não permitida/);
  });
});
