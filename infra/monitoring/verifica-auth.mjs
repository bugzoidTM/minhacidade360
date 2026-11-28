#!/usr/bin/env node
/**
 * Verificação ponta a ponta da autenticação contra uma API em execução (staging/teste interno), sem dependências.
 *   API=http://mc360_api:4000 node verifica-auth.mjs        [EXPECT_SECURE=true para HTTPS]
 * Atenção: a conta de teste leva no máximo 4 senhas erradas (a 5ª bloquearia a conta, de propósito) e a
 * verificação usa 9 pedidos às rotas de entrada (limite padrão: 10 por IP por minuto). Rode no máximo 1× por minuto.
 * Cria UMA conta de teste (`verifica-<hora>@exemplo.test`, com senha aleatória); ao final, o operador apaga com:
 *   DELETE FROM mc.users WHERE email LIKE 'verifica-%@exemplo.test';
 * Não imprime senha, token nem cookie.
 */
import { randomBytes } from 'node:crypto';

const api = (process.env.API ?? 'http://127.0.0.1:4000').replace(/\/+$/, '');
const secure = process.env.EXPECT_SECURE === 'true';
const email = `verifica-${Date.now()}@exemplo.test`;
const password = `${randomBytes(12).toString('hex')} aqui`;

let failures = 0;
const check = (ok, what, detail = '') => {
  console.log(`${ok ? '✔' : '✖'} ${what}${detail ? ` — ${detail}` : ''}`);
  if (!ok) failures += 1;
};

async function call(method, path, { body, cookie, csrf } = {}) {
  const started = performance.now();
  const res = await fetch(`${api}${path}`, {
    method,
    headers: {
      ...(body ? { 'content-type': 'application/json' } : {}),
      ...(cookie ? { cookie } : {}),
      ...(csrf ? { 'x-csrf-token': csrf } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    redirect: 'manual',
  });
  const text = await res.text();
  let json = {};
  try {
    json = JSON.parse(text);
  } catch {
    /* corpo vazio */
  }
  const setCookie = res.headers.get('set-cookie') ?? '';
  return {
    status: res.status,
    json,
    text,
    headers: res.headers,
    setCookie,
    ms: performance.now() - started,
  };
}
const pair = (setCookie) => setCookie.split(';')[0] ?? '';

const weak = await call('POST', '/v1/auth/register', {
  body: { email, name: 'Conta de Verificação', password: '123456' },
});
check(
  weak.status === 400 && weak.json.error?.code === 'senha_fraca',
  'cadastro recusa senha fraca',
);

const reg = await call('POST', '/v1/auth/register', {
  body: { email, name: 'Conta de Verificação', password },
});
check(reg.status === 201, 'cadastro cria a conta e abre a sessão');
const cookieName = secure ? '__Host-mc_session' : 'mc_session';
check(reg.setCookie.startsWith(`${cookieName}=`), `cookie se chama ${cookieName}`);
check(
  /HttpOnly/.test(reg.setCookie) && /SameSite=Lax/.test(reg.setCookie),
  'cookie HttpOnly + SameSite=Lax',
);
check(
  secure ? /; Secure/.test(reg.setCookie) : !/; Secure/.test(reg.setCookie),
  secure ? 'cookie Secure (HTTPS)' : 'cookie sem Secure (teste interno em HTTP)',
);
check(reg.headers.get('cache-control') === 'no-store', 'resposta com Cache-Control: no-store');
check(!/argon2|"password"|hash/i.test(reg.text), 'resposta sem hash nem senha');
const cookie = pair(reg.setCookie);
const csrf = reg.json.csrfToken;

const me = await call('GET', '/v1/auth/me', { cookie });
check(me.status === 200 && me.json.user?.email === email, '/me devolve o usuário da sessão');
check((await call('GET', '/v1/auth/me')).status === 401, '/me sem cookie => 401');

const wrong = await call('POST', '/v1/auth/login', {
  body: { email, password: 'senha errada de propósito' },
});
const ghost = await call('POST', '/v1/auth/login', {
  body: { email: 'ninguem-aqui@exemplo.test', password: 'senha errada de propósito' },
});
check(wrong.status === 401 && ghost.status === 401, 'senha errada e e-mail inexistente => 401');
check(
  wrong.json.error?.code === ghost.json.error?.code &&
    wrong.json.error?.message === ghost.json.error?.message,
  'as duas respostas são idênticas (não revela quais e-mails existem)',
);
// 2 amostras por caso: o limite por IP é de 10 pedidos/min nas rotas de entrada (esta verificação usa 9).
const timeOf = async (body) => {
  const t = [];
  for (let i = 0; i < 2; i += 1) t.push((await call('POST', '/v1/auth/login', { body })).ms);
  return (t[0] + t[1]) / 2;
};
const tWrong = await timeOf({ email, password: 'senha errada de propósito' });
const tGhost = await timeOf({
  email: 'ninguem-aqui@exemplo.test',
  password: 'senha errada de propósito',
});
check(
  tGhost > tWrong * 0.5 && tGhost < tWrong * 2,
  'tempo de resposta comparável (sem diferença que denuncie a conta)',
  `${Math.round(tWrong)} ms × ${Math.round(tGhost)} ms`,
);

check(
  (await call('POST', '/v1/auth/logout', { cookie })).status === 403,
  'sair sem token de CSRF => 403',
);
check(
  (await call('POST', '/v1/auth/logout', { cookie, csrf })).status === 204,
  'sair com CSRF => 204',
);
check(
  (await call('GET', '/v1/auth/me', { cookie })).status === 401,
  'sessão encerrada não vale mais',
);
check(
  (await call('POST', '/v1/auth/login', { body: { email, password } })).status === 200,
  'login com a senha certa volta a funcionar',
);

console.log(
  failures === 0
    ? `\nVerificação de autenticação: OK (conta de teste ${email})`
    : `\n${failures} verificação(ões) falharam.`,
);
process.exit(failures === 0 ? 0 : 1);
