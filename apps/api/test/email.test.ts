/**
 * E-mail do sistema (0019) pela API: confirmar e-mail no cadastro, esqueci/redefinir senha e a fila de avisos das
 * decisões. O envio de verdade é trocado por `MemoryMailer` (nada sai deste computador).
 */
import { seedAll } from '@mc360/db';
import { createTestDb, type TestDb } from '@mc360/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { buildApp, type BuiltApp } from '../src/app';
import { issueLink } from '../src/auth/email-routes';
import { AuthKey } from '../src/auth/keys';
import { loadConfig, mailFromConfig } from '../src/config';
import { MemoryMailer } from '../src/mail/mailer';
import { outboxTick } from '../src/mail/outbox';
import { decisionMessage, oneLine } from '../src/mail/templates';
import { Browser, PASSWORD, authDeps, newEmail } from './helpers';

let t: TestDb;
let app: BuiltApp;
let noMail: BuiltApp;
const key = AuthKey.random();
const mailer = new MemoryMailer();
const SITE = 'https://minhacidade360.exemplo';
const sql = async (q: string, p: unknown[] = []) =>
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (await t.db.query<Record<string, any>>(q, p)).rows;

/** Último e-mail para `to` (espera o envio, que acontece fora da resposta). */
async function lastMailTo(to: string, count = 1) {
  await vi.waitFor(() => expect(mailer.sent.filter((m) => m.to === to).length).toBe(count), {
    timeout: 3000,
  });
  return mailer.sent.filter((m) => m.to === to).at(-1)!;
}
const tokenOf = (text: string, page: string) => {
  const m = new RegExp(`${SITE}${page}#t=([A-Za-z0-9_-]{43})`).exec(text);
  if (!m) throw new Error(`link de ${page} não encontrado no e-mail`);
  return m[1]!;
};

async function signUp(name = 'Ana Souza', email = newEmail()) {
  const b = new Browser(() => app);
  const res = await b.post('/v1/auth/register', { email, name, password: PASSWORD });
  expect(res.status).toBe(201);
  return { b, email, userId: res.body.user.id as string };
}

beforeAll(async () => {
  t = await createTestDb();
  await seedAll(t.db, { env: 'test', includeTestCity: true });
  app = await buildApp({
    db: t.db,
    version: 't',
    logLevel: 'silent',
    auth: authDeps(key, { mail: { mailer, siteUrl: SITE } }),
  });
  noMail = await buildApp({ db: t.db, version: 't', logLevel: 'silent', auth: authDeps(key) });
}, 180_000);
afterAll(async () => {
  await app.close();
  await noMail.close();
  await t.close();
});

describe('confirmar e-mail', () => {
  it('o cadastro manda o link; o link confirma uma vez; /email mostra a situação', async () => {
    const { b, email } = await signUp('Bia Lima');
    const msg = await lastMailTo(email);
    expect(msg.subject).toBe('Confirme seu e-mail no MinhaCidade360');
    expect(msg.text).toContain('Olá, Bia Lima.');
    expect((await b.get('/v1/auth/email')).body).toEqual({ email, verified: false });
    const token = tokenOf(msg.text, '/confirmar-email');
    const anon = new Browser(() => app);
    expect((await anon.post('/v1/auth/email/verify', { token })).status).toBe(200);
    expect((await b.get('/v1/auth/email')).body.verified).toBe(true);
    const again = await anon.post('/v1/auth/email/verify', { token });
    expect(again.status).toBe(400);
    expect(again.body.error.code).toBe('link_invalido');
    // Já confirmado: reenviar não manda nada.
    expect((await b.post('/v1/auth/email/resend')).body).toEqual({ verified: true });
    await new Promise((r) => setTimeout(r, 50));
    expect(mailer.sent.filter((m) => m.to === email)).toHaveLength(1);
  });

  it('reenviar exige sessão e CSRF; o link novo substitui o antigo', async () => {
    const { b, email } = await signUp();
    const first = tokenOf((await lastMailTo(email)).text, '/confirmar-email');
    expect((await new Browser(() => app).post('/v1/auth/email/resend')).status).toBe(401);
    expect((await b.post('/v1/auth/email/resend', undefined, { 'x-csrf-token': 'x' })).status).toBe(
      403,
    );
    const r = await b.post('/v1/auth/email/resend');
    expect(r.status).toBe(202);
    const second = tokenOf((await lastMailTo(email, 2)).text, '/confirmar-email');
    expect(second).not.toBe(first);
    const anon = new Browser(() => app);
    expect((await anon.post('/v1/auth/email/verify', { token: first })).status).toBe(400);
    expect((await anon.post('/v1/auth/email/verify', { token: second })).status).toBe(200);
  });

  it('servidor de e-mail fora do ar não impede o cadastro', async () => {
    mailer.failNext = 1;
    const { email } = await signUp();
    await new Promise((r) => setTimeout(r, 50));
    expect(mailer.sent.filter((m) => m.to === email)).toHaveLength(0);
    mailer.failNext = 0;
  });

  it('o operador (CLI conectado como dono do esquema) também emite o link', async () => {
    const { email } = await signUp('Fabi');
    await lastMailTo(email);
    const warns: unknown[] = [];
    const r = await issueLink(
      t.db,
      { mailer, siteUrl: SITE },
      { warn: (o: object) => warns.push(o) },
      email,
      'confirmar_email',
      'operador',
    );
    await r.sending;
    expect(r.issued).toBe(true);
    expect(warns).toEqual([]);
    expect(tokenOf((await lastMailTo(email, 2)).text, '/confirmar-email')).toHaveLength(43);
  });
});

describe('esqueci a senha', () => {
  it('mesma resposta exista a conta ou não; só a conta existente recebe o link', async () => {
    const { email } = await signUp('Caio');
    const anon = new Browser(() => app);
    const known = await anon.post('/v1/auth/password/forgot', { email: email.toUpperCase() });
    const unknown = await anon.post('/v1/auth/password/forgot', {
      email: 'ninguem-aqui@exemplo.test',
    });
    expect([known.status, unknown.status]).toEqual([202, 202]);
    expect(known.text).toBe(unknown.text);
    const msg = await lastMailTo(email, 2); // 1º = confirmação do cadastro
    expect(msg.subject).toBe('Redefinir sua senha no MinhaCidade360');
    expect(mailer.sent.some((m) => m.to === 'ninguem-aqui@exemplo.test')).toBe(false);
    expect(msg.text).not.toMatch(/<[a-z]/i); // texto puro
  });

  it('redefinir: aplica a política, troca a senha, derruba as sessões, confirma o e-mail e o link morre', async () => {
    const { b, email } = await signUp('Dani Rocha');
    await new Browser(() => app).post('/v1/auth/password/forgot', { email });
    const token = tokenOf((await lastMailTo(email, 2)).text, '/redefinir-senha');
    const anon = new Browser(() => app);
    const weak = await anon.post('/v1/auth/password/reset', { token, password: 'curta' });
    expect(weak.status).toBe(400);
    expect(weak.body.error.code).toBe('senha_fraca');
    // A política conhece o dono do link (não pode conter o e-mail).
    const local = email.split('@')[0]!;
    const withEmail = await anon.post('/v1/auth/password/reset', {
      token,
      password: `${local} e mais palavras`,
    });
    expect(withEmail.body.error?.code).toBe('senha_fraca');
    const novo = 'girassol janela trem azul';
    const ok = await anon.post('/v1/auth/password/reset', { token, password: novo });
    expect(ok.status).toBe(204);
    expect((await b.get('/v1/auth/me')).status).toBe(401); // sessão antiga caiu
    expect(
      (await new Browser(() => app).post('/v1/auth/login', { email, password: PASSWORD })).status,
    ).toBe(401);
    const back = new Browser(() => app);
    expect((await back.post('/v1/auth/login', { email, password: novo })).status).toBe(200);
    expect((await back.get('/v1/auth/email')).body.verified).toBe(true);
    const reuse = await anon.post('/v1/auth/password/reset', {
      token,
      password: 'outra frase bem longa',
    });
    expect(reuse.status).toBe(400);
    expect(reuse.body.error.code).toBe('link_invalido');
    expect(
      await sql(`SELECT 1 FROM mc.audit_logs WHERE action = 'senha_redefinida_por_email'`),
    ).not.toHaveLength(0);
  });

  it('token malformado ou inventado => link_invalido, sem erro 500', async () => {
    const anon = new Browser(() => app);
    for (const token of ['', 'abc', 'x'.repeat(43), '../../etc/passwd'.padEnd(43, 'a')]) {
      const r = await anon.post('/v1/auth/password/reset', {
        token,
        password: 'frase longa e boa',
      });
      expect(r.status).toBe(400);
      expect(r.body.error.code).toBe('link_invalido');
    }
  });

  it('sem e-mail configurado as rotas não existem e o cadastro segue', async () => {
    const anon = new Browser(() => noMail);
    expect((await anon.post('/v1/auth/password/forgot', { email: 'a@b.cd' })).status).toBe(404);
    const reg = await anon.post('/v1/auth/register', {
      email: newEmail(),
      name: 'Sem Email',
      password: PASSWORD,
    });
    expect(reg.status).toBe(201);
  });
});

describe('avisos das decisões (fila)', () => {
  it('a decisão vira e-mail; falha fica para depois; o corpo não traz a nota interna da denúncia', async () => {
    const { email, userId } = await signUp('Edu Pires');
    const city = (await sql(`SELECT id FROM mc.cities WHERE is_test LIMIT 1`))[0]!.id;
    const biz = (
      await sql(
        `INSERT INTO mc.businesses (city_id, name, slug, status, source) VALUES ($1, 'Padaria do Edu', 'padaria-do-edu', 'importado', 'sintetico') RETURNING id`,
        [city],
      )
    )[0]!.id;
    const rep = (
      await sql(
        `INSERT INTO mc.reports (business_id, city_id, user_id, reason) VALUES ($1, $2, $3, 'duplicada') RETURNING id`,
        [biz, city, userId],
      )
    )[0]!.id;
    await sql(
      `UPDATE mc.reports SET status = 'improcedente', decided_at = now(), decision_reason = 'Nota interna: perfil confere.' WHERE id = $1`,
      [rep],
    );
    const corr = (
      await sql(
        `INSERT INTO mc.corrections (business_id, city_id, user_id, field, proposed) VALUES ($1, $2, $3, 'horario', 'Abre às 6h') RETURNING id`,
        [biz, city, userId],
      )
    )[0]!.id;
    await sql(
      `UPDATE mc.corrections SET status = 'rejeitada', decided_at = now(), decision_reason = 'Horário confirmado com o dono.' WHERE id = $1`,
      [corr],
    );

    mailer.failNext = 1;
    const deps = { db: t.db, mailer, siteUrl: SITE };
    expect(await outboxTick(deps)).toEqual({ sent: 1, failed: 1 });
    const mine = mailer.sent.filter(
      (m) => m.to === email && m.subject !== 'Confirme seu e-mail no MinhaCidade360',
    );
    expect(mine).toHaveLength(1);
    // O que falhou espera; adiantando o relógio dele, sai na rodada seguinte.
    expect(await outboxTick(deps)).toEqual({ sent: 0, failed: 0 });
    await sql(`UPDATE mc.mail_outbox SET next_attempt_at = now() WHERE sent_at IS NULL`);
    expect(await outboxTick(deps)).toEqual({ sent: 1, failed: 0 });
    const all = mailer.sent
      .filter((m) => m.to === email)
      .map((m) => m.text)
      .join('\n');
    expect(all).toContain('Horário confirmado com o dono.');
    expect(all).toContain('(horário)');
    expect(all).toContain('"Padaria do Edu"');
    expect(all).not.toContain('Nota interna');
    expect(all).toContain(`${SITE}/conta/pedidos`);
  });

  it('textos: sem caractere de controle vindo de fora; assunto nunca leva dado do usuário', () => {
    expect(oneLine('Linha\r\nBcc: x@y.z fim')).toBe('Linha Bcc: x@y.z fim');
    const m = decisionMessage(
      'posse_decidida',
      { situacao: 'aprovada', empresa: 'Loja\nSubject: golpe' },
      'a@b.cd',
      'Ana',
      SITE,
    );
    expect(m.subject).toBe('Seu pedido de posse de perfil foi analisado');
    expect(m.text).toContain('"Loja Subject: golpe" foi APROVADO');
  });
});

describe('configuração do e-mail', () => {
  const base = { DATABASE_URL: 'postgres://x@y/z' };
  it('SMTP exige MC_SITE_URL https fora do local e a senha quando há usuário', () => {
    expect(() => loadConfig({ ...base, MC_SMTP_HOST: 'smtp' })).toThrow(/MC_SITE_URL/);
    expect(() =>
      loadConfig({
        ...base,
        MC_ENV: 'staging',
        MC_AUTH_KEY: 'k',
        MC_SMTP_HOST: 'smtp',
        MC_SITE_URL: 'http://exemplo.test',
      }),
    ).toThrow(/https/);
    expect(() =>
      loadConfig({ ...base, MC_SMTP_HOST: 'smtp', MC_SITE_URL: SITE, MC_SMTP_USER: 'u' }),
    ).toThrow(/MC_SMTP_PASSWORD_FILE/);
    expect(() => loadConfig({ ...base, MC_SITE_URL: `${SITE}/` })).toThrow(/sem barra/);
  });
  it('sem SMTP: local mostra no terminal; staging/produção ficam sem e-mail', () => {
    expect(mailFromConfig(loadConfig(base))?.mailer.kind).toBe('console');
    expect(
      mailFromConfig(loadConfig({ ...base, MC_ENV: 'staging', MC_AUTH_KEY: 'k' })),
    ).toBeUndefined();
    const smtp = mailFromConfig(
      loadConfig({
        ...base,
        MC_SMTP_HOST: 'smtp',
        MC_SITE_URL: SITE,
        MC_SMTP_USER: 'u',
        MC_SMTP_PASSWORD: 'p',
      }),
    );
    expect(smtp?.mailer.kind).toBe('smtp');
    expect(smtp?.siteUrl).toBe(SITE);
    smtp?.mailer.close?.();
  });
});
