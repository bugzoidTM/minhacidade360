#!/usr/bin/env node
/**
 * Verificação ponta a ponta da reivindicação de perfil contra uma API em execução (staging/teste interno).
 *   API=http://mc360_api:4000 CITY=cidade-sintetica MOD_EMAIL=... MOD_PASSWORD=... node verifica-reivindicacao.mjs
 * Precisa de um MODERADOR da cidade (crie com `auth.js criar-usuario --papel moderador --cidade <slug>`).
 * Cria um solicitante de teste (`verifica-<hora>@exemplo.test`), pede a reivindicação de UMA empresa, envia um
 * PDF, a moderação aprova. Ao final o operador desfaz (o script imprime o comando):
 *   DELETE FROM mc.users WHERE email LIKE 'verifica-%@exemplo.test';
 *   UPDATE mc.businesses SET claim_status = 'nao_reivindicado' WHERE slug = '<slug impresso>';
 * Usa poucos pedidos às rotas de entrada (limite por IP). Não imprime senha, cookie nem documento.
 */
import { randomBytes } from 'node:crypto';

const api = (process.env.API ?? 'http://127.0.0.1:4000').replace(/\/+$/, '');
const city = process.env.CITY ?? 'cidade-sintetica';
const modEmail = process.env.MOD_EMAIL;
const modPassword = process.env.MOD_PASSWORD;
if (!modEmail || !modPassword) {
  console.error('Defina MOD_EMAIL e MOD_PASSWORD (moderador da cidade).');
  process.exit(2);
}

let failures = 0;
const check = (ok, what, detail = '') => {
  console.log(`${ok ? '✔' : '✖'} ${what}${detail ? ` — ${detail}` : ''}`);
  if (!ok) failures += 1;
};

class Session {
  cookie = '';
  csrf = '';
  async call(method, path, body) {
    const res = await fetch(`${api}${path}`, {
      method,
      headers: {
        ...(body ? { 'content-type': 'application/json' } : {}),
        ...(this.cookie ? { cookie: this.cookie } : {}),
        ...(this.csrf && method !== 'GET' ? { 'x-csrf-token': this.csrf } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const setCookie = res.headers.get('set-cookie');
    if (setCookie) this.cookie = setCookie.split(';')[0];
    const raw = Buffer.from(await res.arrayBuffer());
    let json = {};
    try {
      json = JSON.parse(raw.toString('utf8'));
    } catch {
      /* corpo binário (download) ou vazio */
    }
    if (typeof json.csrfToken === 'string') this.csrf = json.csrfToken;
    return { status: res.status, json, headers: res.headers, raw };
  }
}

const email = `verifica-${Date.now()}@exemplo.test`;
const password = `${randomBytes(12).toString('hex')} aqui`;
const pdf = Buffer.from('%PDF-1.4\n% documento de teste da verificação\n%%EOF\n');

const list = await new Session().call('GET', `/v1/cities/${city}/businesses?limit=1`);
const business = list.json.items?.[0];
check(
  list.status === 200 && business,
  `há empresa pública em /${city} para o teste`,
  business?.slug,
);
if (!business) process.exit(1);
const claimPath = `/v1/cities/${city}/businesses/${business.slug}/claims`;

const owner = new Session();
const reg = await owner.call('POST', '/v1/auth/register', {
  email,
  name: 'Solicitante de Teste',
  password,
});
check(reg.status === 201, 'solicitante se cadastra');
check(
  (await new Session().call('POST', claimPath, { relationship: 'proprietario' })).status === 401,
  'sem sessão não há pedido (401)',
);

const created = await owner.call('POST', claimPath, {
  relationship: 'proprietario',
  message: 'Verificação automática.',
});
check(created.status === 201 && created.json.status === 'pendente', 'pedido criado e pendente');
const claimId = created.json.id;
check(
  (await owner.call('POST', claimPath, { relationship: 'proprietario' })).status === 409,
  'pedido repetido => 409',
);

const badUpload = await owner.call('POST', `/v1/claims/${claimId}/evidence`, {
  filename: 'falso.pdf',
  contentType: 'application/pdf',
  dataBase64: Buffer.from('isto não é um PDF de verdade').toString('base64'),
});
check(badUpload.status === 415, 'arquivo que não é PDF é recusado pelo conteúdo (415)');
const upload = await owner.call('POST', `/v1/claims/${claimId}/evidence`, {
  filename: 'contrato.pdf',
  contentType: 'application/pdf',
  dataBase64: pdf.toString('base64'),
});
check(upload.status === 201, 'PDF de prova enviado');
const evidenceId = upload.json.id;

const stranger = new Session();
await stranger.call('POST', '/v1/auth/register', {
  email: `verifica-x-${Date.now()}@exemplo.test`,
  name: 'Estranho de Teste',
  password,
});
check(
  (await stranger.call('GET', `/v1/claims/${claimId}/evidence/${evidenceId}`)).status === 404,
  'estranho não baixa a prova (404)',
);
check(
  (await owner.call('POST', `/v1/claims/${claimId}/decision`, { decision: 'aprovar' })).status ===
    403,
  'o próprio solicitante não decide (403)',
);

const mod = new Session();
const login = await mod.call('POST', '/v1/auth/login', { email: modEmail, password: modPassword });
check(
  login.status === 200 && login.json.mfa?.complete === true,
  'moderador entra',
  login.json.mfa?.state,
);
const queue = await mod.call('GET', `/v1/cities/${city}/claims?status=pendente&limit=100`);
const inQueue = queue.json.items?.find((c) => c.id === claimId);
check(
  queue.status === 200 && inQueue?.requester?.email === email,
  'o pedido aparece na fila com o solicitante',
);
const download = await mod.call('GET', `/v1/claims/${claimId}/evidence/${evidenceId}`);
check(
  download.status === 200 && download.raw.equals(pdf),
  'moderação baixa o PDF idêntico ao enviado (decifrado)',
);
check(
  download.headers.get('x-content-type-options') === 'nosniff' &&
    /^attachment;/.test(download.headers.get('content-disposition') ?? ''),
  'download como anexo, com nosniff',
);

const approve = await mod.call('POST', `/v1/claims/${claimId}/decision`, {
  decision: 'aprovar',
  reason: 'Verificação automática.',
});
check(approve.status === 204, 'moderador aprova');
const mine = await owner.call('GET', '/v1/me/claims');
check(mine.json.items?.[0]?.status === 'aprovada', 'solicitante vê o pedido aprovado');
const profile = await new Session().call('GET', `/v1/cities/${city}/businesses/${business.slug}`);
check(profile.json.claim === 'verificado', 'perfil público ganhou o selo "verificado"');
check(
  (await mod.call('POST', `/v1/claims/${claimId}/decision`, { decision: 'aprovar' })).status ===
    409,
  'decidir de novo => 409',
);
check(
  (await new Session().call('POST', claimPath, { relationship: 'proprietario' })).status === 401,
  'anônimo continua sem poder pedir',
);

console.log(
  `\nDesfazer no banco:\n  DELETE FROM mc.users WHERE email LIKE 'verifica-%@exemplo.test';\n  UPDATE mc.businesses SET claim_status = 'nao_reivindicado' WHERE slug = '${business.slug}';`,
);
console.log(
  failures === 0
    ? '\nVerificação da reivindicação: OK'
    : `\n${failures} verificação(ões) falharam.`,
);
process.exit(failures === 0 ? 0 : 1);
