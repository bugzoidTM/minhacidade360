/**
 * OpenAPI (F1-T1): o documento cobre TODAS as rotas que a API registra (e nenhuma a mais), o arquivo versionado está em
 * dia e a estrutura é a de um OpenAPI 3.1 (parâmetros de caminho declarados, referências que existem, respostas em
 * toda operação). Mudou rota ou esquema → `pnpm --filter @mc360/api run openapi`.
 */
import { readFileSync } from 'node:fs';
import { createTestDb, type TestDb } from '@mc360/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { OPENAPI_FILE, renderOpenApi } from '../openapi/gerar';
import { ROUTES, buildOpenApi, toFastifyPath } from '../openapi/spec';
import { buildApp, type BuiltApp } from '../src/app';
import { AuthKey } from '../src/auth/keys';
import { MemoryMailer } from '../src/mail/mailer';
import { authDeps } from './helpers';

let t: TestDb;
let app: BuiltApp;

beforeAll(async () => {
  t = await createTestDb({ migrate: false });
  // Com e-mail configurado: as rotas de "esqueci a senha" e "confirmar e-mail" também existem.
  app = await buildApp({
    db: t.db,
    version: 't',
    logLevel: 'silent',
    auth: authDeps(AuthKey.random(), {
      mail: { mailer: new MemoryMailer(), siteUrl: 'https://site.exemplo' },
    }),
  });
  await app.ready();
}, 180_000);
afterAll(async () => {
  await app.close();
  await t.close();
});

describe('OpenAPI', () => {
  it('documenta exatamente as rotas que a API registra', () => {
    const registered = [...new Set(app.routeList)].sort();
    const documented = ROUTES.map((r) => `${r.method} ${toFastifyPath(r.path)}`).sort();
    expect(
      registered.filter((x) => !documented.includes(x)),
      'rota sem documentação',
    ).toEqual([]);
    expect(
      documented.filter((x) => !registered.includes(x)),
      'documentação sem rota',
    ).toEqual([]);
    expect(new Set(documented).size).toBe(documented.length);
  });

  it('o arquivo docs/api/openapi.json está em dia (rode `pnpm --filter @mc360/api run openapi`)', () => {
    expect(readFileSync(OPENAPI_FILE, 'utf8')).toBe(renderOpenApi());
  });

  it('estrutura de OpenAPI 3.1: parâmetros de caminho, referências e respostas', () => {
    const doc = buildOpenApi() as unknown as {
      openapi: string;
      components: { schemas: Record<string, unknown>; securitySchemes: Record<string, unknown> };
      paths: Record<
        string,
        Record<
          string,
          { parameters?: { name: string; in: string }[]; responses: object; security: object[] }
        >
      >;
    };
    expect(doc.openapi).toBe('3.1.0');
    const text = JSON.stringify(doc);
    for (const [, ref] of text.matchAll(/"\$ref":"#\/components\/schemas\/([^"]+)"/g))
      expect(doc.components.schemas, ref).toHaveProperty(ref!);
    expect(text).not.toContain('"$schema"');
    for (const [path, ops] of Object.entries(doc.paths)) {
      const inPath = [...path.matchAll(/\{([A-Za-z]+)\}/g)].map((m) => m[1]);
      for (const [method, op] of Object.entries(ops)) {
        const declared = (op.parameters ?? []).filter((p) => p.in === 'path').map((p) => p.name);
        expect(declared.sort(), `${method} ${path}`).toEqual([...inPath].sort());
        expect(Object.keys(op.responses).length, `${method} ${path}`).toBeGreaterThan(1);
        for (const s of op.security.flatMap((x) => Object.keys(x)))
          expect(doc.components.securitySchemes, s).toHaveProperty(s);
      }
    }
  });

  it('os esquemas vêm dos mesmos objetos que a API usa para validar', () => {
    const doc = buildOpenApi() as unknown as {
      paths: Record<
        string,
        Record<
          string,
          {
            requestBody?: {
              content: Record<
                string,
                { schema: { properties?: Record<string, unknown>; required?: string[] } }
              >;
            };
          }
        >
      >;
    };
    const inclusion =
      doc.paths['/v1/empresas/cadastro']!.post!.requestBody!.content['application/json']!.schema;
    expect(Object.keys(inclusion.properties!)).toEqual(
      expect.arrayContaining([
        'cidade',
        'nome',
        'cnpj',
        'categoria',
        'endereco',
        'contatos',
        'vinculo',
      ]),
    );
    expect(inclusion.required).toEqual(
      expect.arrayContaining(['cidade', 'nome', 'cnpj', 'categoria', 'vinculo']),
    );
    const login =
      doc.paths['/v1/auth/login']!.post!.requestBody!.content['application/json']!.schema;
    expect(login.required).toEqual(['email', 'password']);
  });
});
