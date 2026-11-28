import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
// @ts-expect-error — módulos .mjs sem tipos
import { evaluate, satisfies } from '../../scripts/lib/licenses.mjs';
// @ts-expect-error — módulos .mjs sem tipos
import { scanEnvExample, scanRepo, scanText } from '../../scripts/lib/varredura-segredos.mjs';

const root = resolve(fileURLToPath(new URL('../..', import.meta.url)));
// Valores montados em tempo de execução para este arquivo não ser detectado como segredo.
const j = (...p: string[]) => p.join('');

describe('varredura de segredos', () => {
  it('detecta credenciais conhecidas (sem imprimir o valor)', () => {
    const cases: [string, string][] = [
      [j('AK', 'IA', 'ABCDEFGHIJKLMNOP'), 'aws-access-key'],
      [j('gh', 'p_', 'a'.repeat(36)), 'github-token'],
      [j('-----BEGIN ', 'PRIVATE KEY-----'), 'chave-privada'],
      [
        j(
          'ey',
          'JhbGciOiJIUzI1NiJ9',
          '.',
          'ey',
          'JzdWIiOiIxMjM0NTY3ODkwIn0',
          '.',
          'abcdefghijklmnop',
        ),
        'jwt',
      ],
      [j('sk', '-', 'a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6'), 'openai-key'],
      [j('123456789', ':', 'AAH' + 'x'.repeat(32)), 'telegram-bot-token'],
      [
        j('postgres', '://app:', 'Zq9vR7mP2xK8wL4n', '@db.interno.example.net:5432/x'),
        'url-de-banco-com-senha',
      ],
      [j('const api', '_key = "', 'Zq9vR7mP2xK8wL4nB6tY', '"'), 'atribuicao-de-segredo'],
    ];
    for (const [text, rule] of cases) {
      const findings = scanText(text);
      expect(
        findings.map((f: { rule: string }) => f.rule),
        rule,
      ).toContain(rule);
    }
  });

  it('não acusa placeholders, hosts locais, nem linhas marcadas', () => {
    expect(
      scanText(j('DATABASE_URL=postgres', '://mc_app:CHANGE_ME@localhost:5432/mc360')),
    ).toEqual([]);
    expect(scanText(j('postgres', '://postgres:postgres@localhost:5432/postgres'))).toEqual([]);
    expect(scanText('password = "definir-no-ambiente-local"')).toEqual([]);
    expect(scanText(j('postgres', '://u:SENHA-REAL-123@h/db // check-secrets:allow'))).toEqual([]);
    expect(scanText('Nenhum segredo aqui, só texto comum.')).toEqual([]);
  });

  it('valida .env.example: só vazio/placeholder/flag', () => {
    expect(
      scanEnvExample('API_TOKEN=\nAPI_PORT=4000\nMC_ENV=local\nDB_PASSWORD=CHANGE_ME'),
    ).toEqual([]);
    expect(
      scanEnvExample(j('API_', 'TOKEN=', 'Zq9vR7mP2xK8wL4nB6tY')).map(
        (f: { rule: string }) => f.rule,
      ),
    ).toEqual(['env-example-com-valor-real']);
  });

  it('o REPOSITÓRIO está limpo: nenhum segredo versionável e nenhum .env', () => {
    const { scanned, findings } = scanRepo(root);
    expect(scanned).toBeGreaterThan(30);
    expect(findings).toEqual([]);
  });
});

describe('política de licenças', () => {
  it('interpreta expressões SPDX', () => {
    expect(satisfies('MIT')).toBe(true);
    expect(satisfies('(MIT OR GPL-3.0-only)')).toBe(true); // basta uma alternativa permitida
    expect(satisfies('Apache-2.0 AND MIT')).toBe(true);
    expect(satisfies('Apache-2.0 AND GPL-2.0-or-later')).toBe(false); // AND exige todas
    expect(satisfies('GPL-3.0-only')).toBe(false);
    expect(satisfies('AGPL-3.0-or-later')).toBe(false);
    expect(satisfies('UNKNOWN')).toBe(false);
    expect(satisfies('')).toBe(false);
  });

  it('copyleft forte só passa com exceção registrada e só em desenvolvimento', () => {
    const data = { 'Apache-2.0 AND GPL-2.0-or-later': [{ name: 'pacote-gpl' }] };
    const exception = [
      {
        package: 'pacote-gpl',
        scope: 'dev',
        license: 'Apache-2.0 AND GPL-2.0-or-later',
        reason: 'só em testes',
      },
    ];
    expect(evaluate(data, { scope: 'dev', exceptions: [] }).problems).toHaveLength(1);
    expect(evaluate(data, { scope: 'dev', exceptions: exception }).problems).toHaveLength(0);
    expect(evaluate(data, { scope: 'prod', exceptions: exception }).problems[0]).toMatch(
      /só para desenvolvimento/,
    );
  });

  it('copyleft fraco é aceito só em desenvolvimento', () => {
    const data = { 'MPL-2.0': [{ name: 'lib-mpl' }] };
    expect(evaluate(data, { scope: 'dev', exceptions: [] }).problems).toHaveLength(0);
    expect(evaluate(data, { scope: 'prod', exceptions: [] }).problems).toHaveLength(1);
  });
});
