/**
 * Limite por IP × montagem de páginas do site. Antes, todas as chamadas do servidor do site (que saem do MESMO
 * endereço interno) dividiam um balde de 300/min: com algum movimento o site todo mostrava erro — e o E2E longo achou
 * isso. Agora: pedido interno (endereço privado, sem X-Forwarded-For) não entra no limite; quem vem de fora (sempre com
 * X-Forwarded-For pelo Traefik, ou de endereço público) continua limitado por visitante.
 */
import { createTestDb, type TestDb } from '@mc360/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp, type BuiltApp } from '../src/app';
import { internalWithoutProxy } from '../src/internal';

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
