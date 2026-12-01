/**
 * Limite por IP × montagem de páginas do site. Antes, todas as chamadas do servidor do site (que saem do MESMO
 * endereço interno) dividiam um balde de 300/min: com algum movimento o site todo mostrava erro — e o E2E longo achou
 * isso. Agora: pedido interno (endereço privado, sem X-Forwarded-For) não entra no limite; quem vem de fora (sempre com
 * X-Forwarded-For pelo Traefik, ou de endereço público) continua limitado por visitante.
 */
import { createTestDb, type TestDb } from '@mc360/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp, type BuiltApp } from '../src/app';
import { internalWithoutProxy, netsToCidrs, parseInternalNets } from '../src/internal';

let t: TestDb;
let app: BuiltApp;

beforeAll(async () => {
  t = await createTestDb();
  app = await buildApp({ db: t.db, version: 't', logLevel: 'silent', rateLimitMax: 3 });
}, 180_000);
afterAll(async () => {
  await app.close();
  await t.close();
});

const call = (opts: { xff?: string; remoteAddress?: string } = {}) =>
  app
    .inject({
      method: 'GET',
      url: '/v1/version',
      remoteAddress: opts.remoteAddress ?? '10.0.1.7',
      headers: opts.xff ? { 'x-forwarded-for': opts.xff } : {},
    })
    .then((r) => r.statusCode);

describe('limite por IP', () => {
  it('chamada interna do site (endereço privado, sem X-Forwarded-For) nunca é barrada', async () => {
    const codes = await Promise.all(Array.from({ length: 10 }, () => call()));
    expect(codes.every((c) => c === 200)).toBe(true);
  });

  it('visitante (com X-Forwarded-For) é limitado, cada um no seu balde', async () => {
    const a = [];
    for (let i = 0; i < 5; i++) a.push(await call({ xff: '203.0.113.7' }));
    expect(a.slice(0, 3)).toEqual([200, 200, 200]);
    expect(a[3]).toBe(429);
    expect(await call({ xff: '198.51.100.9' })).toBe(200); // outra pessoa, outro balde
  });

  it('endereço público sem X-Forwarded-For também é limitado (não é interno)', async () => {
    const a = [];
    for (let i = 0; i < 5; i++) a.push(await call({ remoteAddress: '203.0.113.50' }));
    expect(a[4]).toBe(429);
  });

  it('reconhece só endereço privado de verdade', () => {
    const req = (remoteAddress: string, xff?: string) =>
      ({ headers: xff ? { 'x-forwarded-for': xff } : {}, socket: { remoteAddress } }) as never;
    for (const ok of [
      '127.0.0.1',
      '10.0.5.4',
      '172.18.0.3',
      '192.168.1.2',
      '::1',
      '::ffff:10.0.0.9',
      'fd12::1',
    ])
      expect(internalWithoutProxy(req(ok)), ok).toBe(true);
    for (const no of ['8.8.8.8', '172.32.0.1', '1270.0.0.1', '203.0.113.1', '::ffff:8.8.4.4'])
      expect(internalWithoutProxy(req(no)), no).toBe(false);
    expect(internalWithoutProxy(req('10.0.0.1', '1.2.3.4'))).toBe(false);
  });
});

describe('MC_INTERNAL_NETS: só a rede do stack é confiável (auditoria da Etapa 3)', () => {
  // Na VPS a API está em DUAS redes: a do stack (10.0.7.0/24, onde está o site) e a compartilhada Nutef (10.0.1.0/24,
  // ~77 contêineres de outros serviços), só para falar com o servidor de e-mail.
  let app2: BuiltApp;
  beforeAll(async () => {
    app2 = await buildApp({
      db: t.db,
      version: 't',
      logLevel: 'silent',
      rateLimitMax: 3,
      internalNets: '10.0.7.0/24',
    });
  });
  afterAll(async () => app2.close());
  const call2 = (remoteAddress: string, xff?: string) =>
    app2
      .inject({
        method: 'GET',
        url: '/v1/version',
        remoteAddress,
        headers: xff ? { 'x-forwarded-for': xff } : {},
      })
      .then((r) => r.statusCode);

  it('o site (rede do stack, sem X-Forwarded-For) continua fora do limite', async () => {
    const codes = await Promise.all(Array.from({ length: 10 }, () => call2('10.0.7.5')));
    expect(codes.every((c) => c === 200)).toBe(true);
  });

  it('vizinho da rede compartilhada entra no limite e NÃO forja o IP do visitante', async () => {
    const a = [];
    for (let i = 0; i < 5; i++) a.push(await call2('10.0.1.9', `198.51.100.${i}`));
    expect(a.slice(0, 3)).toEqual([200, 200, 200]);
    expect(a[3]).toBe(429); // trocar o X-Forwarded-For não cria balde novo
  });

  it('pelo site, cada visitante tem o próprio balde (X-Forwarded-For confiável)', async () => {
    const a = [];
    for (let i = 0; i < 4; i++) a.push(await call2('10.0.7.5', '203.0.113.77'));
    expect(a[3]).toBe(429);
    expect(await call2('10.0.7.5', '203.0.113.78')).toBe(200);
  });

  it('lê e devolve as redes; entrada inválida falha em vez de abrir tudo', () => {
    expect(netsToCidrs(parseInternalNets(' 10.0.7.0/24 , 192.168.0.0/16'))).toEqual([
      '10.0.7.0/24',
      '192.168.0.0/16',
    ]);
    expect(netsToCidrs(parseInternalNets('10.0.7.9/24'))).toEqual(['10.0.7.0/24']);
    expect(parseInternalNets('')).toEqual([]);
    for (const ruim of ['10.0.7.0', '10.0.7.0/33', '300.0.0.0/8', 'rede', '10.0.7.0/4'])
      expect(() => parseInternalNets(ruim), ruim).toThrow(/MC_INTERNAL_NETS/);
    const req = (remoteAddress: string) => ({ headers: {}, socket: { remoteAddress } }) as never;
    const nets = parseInternalNets('10.0.7.0/24');
    expect(internalWithoutProxy(req('10.0.7.200'), nets)).toBe(true);
    expect(internalWithoutProxy(req('::ffff:10.0.7.3'), nets)).toBe(true);
    expect(internalWithoutProxy(req('10.0.1.9'), nets)).toBe(false);
    expect(internalWithoutProxy(req('127.0.0.1'), nets)).toBe(false);
  });
});
