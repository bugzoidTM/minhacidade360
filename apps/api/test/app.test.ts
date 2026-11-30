import { ErrorResponse, HealthResponse, ReadyResponse } from '@mc360/contracts';
import { loadMigrations, type SqlExecutor } from '@mc360/db';
import { createTestDb, type TestDb } from '@mc360/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app';
import { describeConfig, loadConfig } from '../src/config';

/** Última migração do repositório: o banco de teste é migrado até aqui. */
const HEAD = loadMigrations().at(-1)!.id;

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
}, 180_000);
afterAll(async () => t.close());

const app = (overrides: Partial<Parameters<typeof buildApp>[0]> = {}) =>
  buildApp({ db: t.db, version: '1.2.3', logLevel: 'silent', ...overrides });

describe('/healthz', () => {
  it('responde 200 sem depender do banco', async () => {
    const dead: SqlExecutor = {
      query: () => Promise.reject(new Error('banco fora')),
      exec: () => Promise.reject(new Error('banco fora')),
      transaction: () => Promise.reject(new Error('banco fora')),
    };
    const server = await app({ db: dead });
    const res = await server.inject('/healthz');
    expect(res.statusCode).toBe(200);
    expect(HealthResponse.parse(res.json())).toMatchObject({ status: 'ok', version: '1.2.3' });
    await server.close();
  });
});

describe('/readyz', () => {
  it('papel de conexão seguro + esquema atual => pronto', async () => {
    const server = await app({ roleToCheck: 'mc_app', expectedSchema: HEAD });
    const res = await server.inject('/readyz');
    expect(res.statusCode).toBe(200);
    const body = ReadyResponse.parse(res.json());
    expect(body).toMatchObject({ status: 'ready', schemaVersion: HEAD, problems: [] });
    expect(body.checks).toEqual({ db: 'ok', schema: 'ok', db_role_safe: 'ok' });
    await server.close();
  });

  it('conexão como superusuário/dono => NÃO pronto (503) com o motivo', async () => {
    const server = await app(); // sem roleToCheck = session_user = postgres (privilegiado)
    const res = await server.inject('/readyz');
    expect(res.statusCode).toBe(503);
    const body = ReadyResponse.parse(res.json());
    expect(body.status).toBe('not_ready');
    expect(body.checks.db_role_safe).toBe('fail');
    expect(body.problems.join(' ')).toMatch(/superusuario/);
    await server.close();
  });

  it('esquema abaixo do exigido => não pronto', async () => {
    const server = await app({ roleToCheck: 'mc_app', expectedSchema: '0099' });
    const res = await server.inject('/readyz');
    expect(res.statusCode).toBe(503);
    expect(ReadyResponse.parse(res.json()).checks.schema).toBe('fail');
    await server.close();
  });

  it('banco fora => 503 sem vazar o erro interno', async () => {
    const dead: SqlExecutor = {
      query: () => Promise.reject(new Error('password authentication failed for user "secreto"')),
      exec: () => Promise.reject(new Error('x')),
      transaction: () => Promise.reject(new Error('x')),
    };
    const server = await app({ db: dead });
    const res = await server.inject('/readyz');
    expect(res.statusCode).toBe(503);
    expect(res.body).not.toContain('secreto');
    expect(ReadyResponse.parse(res.json()).problems).toEqual(['banco indisponível']);
    await server.close();
  });
});

describe('diagnóstico do papel no banco (função SQL)', () => {
  it('detecta superusuário e dono de objetos; aceita o papel de runtime', async () => {
    const q = async (role: string) =>
      (await t.db.query<{ p: string[] }>('SELECT mc.runtime_role_problems($1::name) AS p', [role]))
        .rows[0]!.p;
    expect(await q('postgres')).toEqual(
      expect.arrayContaining(['superusuario', 'dono_de_objetos']),
    );
    expect(await q('mc_app')).toEqual([]);
    expect(await q('mc_worker')).toEqual([]);
    expect(await q('papel_que_nao_existe')).toEqual(['papel_inexistente']);
  });
});

describe('borda HTTP', () => {
  it('cabeçalhos de segurança, request-id e 404 padronizado', async () => {
    const server = await app();
    const res = await server.inject({
      url: '/nao-existe',
      headers: { 'x-request-id': 'req-teste-12345' },
    });
    expect(res.statusCode).toBe(404);
    expect(res.headers['x-request-id']).toBe('req-teste-12345');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['strict-transport-security']).toBeDefined();
    expect(ErrorResponse.parse(res.json()).error).toMatchObject({
      code: 'not_found',
      requestId: 'req-teste-12345',
    });
    await server.close();
  });

  it('request-id malformado é descartado e substituído (sem injeção em log)', async () => {
    const server = await app();
    const res = await server.inject({ url: '/healthz', headers: { 'x-request-id': 'x\ny; DROP' } });
    expect(res.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
    await server.close();
  });

  it('limita requisições por IP (429) mas nunca as sondas de saúde', async () => {
    const server = await app({ rateLimitMax: 3 });
    const codes: number[] = [];
    // Visitante de verdade sempre chega com X-Forwarded-For (Traefik ou o repasse /api/v1 do site); sem ele, de endereço
    // privado, é a montagem de páginas do próprio site — que não entra no limite (test/limite-interno.test.ts).
    const visitor = { 'x-forwarded-for': '203.0.113.20' };
    for (let i = 0; i < 5; i++)
      codes.push((await server.inject({ url: '/v1/version', headers: visitor })).statusCode);
    expect(codes).toEqual([200, 200, 200, 429, 429]);
    for (let i = 0; i < 10; i++) expect((await server.inject('/healthz')).statusCode).toBe(200);
    await server.close();
  });

  it('erro interno não vaza detalhes', async () => {
    const server = await app();
    server.get('/boom', async () => {
      throw new Error('segredo-interno postgres://u:senha@host/db');
    });
    const res = await server.inject('/boom');
    expect(res.statusCode).toBe(500);
    expect(res.body).not.toContain('segredo-interno');
    expect(res.body).not.toContain('senha');
    expect(ErrorResponse.parse(res.json()).error.code).toBe('internal_error');
    await server.close();
  });
});

describe('configuração', () => {
  it('exige DATABASE_URL e valida tipos, sem ecoar valores', () => {
    expect(() => loadConfig({})).toThrow(/DATABASE_URL/);
    expect(() => loadConfig({ DATABASE_URL: 'mysql://x' })).toThrow(/postgres/);
    try {
      loadConfig({ DATABASE_URL: 'postgres://u:SENHA-SECRETA@h/db', API_PORT: 'abc' }); // check-secrets:allow
    } catch (error) {
      expect(String(error)).toMatch(/API_PORT/);
      expect(String(error)).not.toContain('SENHA-SECRETA');
    }
  });

  it('descrição para log nunca contém a URL do banco', () => {
    const config = loadConfig({ DATABASE_URL: 'postgres://u:SENHA-SECRETA@h/db' }); // check-secrets:allow
    expect(JSON.stringify(describeConfig(config))).not.toMatch(/SENHA|postgres:/);
    expect(config).toMatchObject({ MC_ENV: 'local', API_PORT: 4000, API_HOST: '127.0.0.1' });
  });
});
