/** Política de licenças das dependências. Expressões SPDX simples: "A OR B", "A AND B", "(A OR B)". */

export const ALLOWED = new Set([
  'MIT',
  'ISC',
  'BSD-2-Clause',
  'BSD-3-Clause',
  'Apache-2.0',
  '0BSD',
  'CC0-1.0',
  'BlueOak-1.0.0',
  'Python-2.0',
  'Unlicense',
  'CC-BY-4.0',
  'MIT-0',
  'Zlib',
]);

/** Copyleft FRACO: aceito apenas como dependência de desenvolvimento/teste, com registro. */
export const WEAK_COPYLEFT = new Set([
  'MPL-2.0',
  'LGPL-2.1-or-later',
  'LGPL-3.0-or-later',
  'LGPL-3.0',
  'LGPL-2.1',
]);

const DEV_ALLOWED = new Set([...ALLOWED, ...WEAK_COPYLEFT]);

const norm = (s) => s.replace(/\s+/g, ' ').trim();

/** @returns {boolean} true se a expressão é satisfeita pelo conjunto `allowed`. */
export function satisfies(expression, allowed = ALLOWED) {
  const expr = norm(expression.replace(/[()]/g, ' '));
  if (expr === '' || /unknown|see license|custom/i.test(expr)) return false;
  // OR tem precedência menor: basta uma alternativa inteira aceitável
  return expr
    .split(/\s+OR\s+/i)
    .some((alt) => alt.split(/\s+AND\s+/i).every((id) => allowed.has(norm(id))));
}

/**
 * @param {Record<string, { name: string, versions?: string[] }[]>} byLicense saída de `pnpm licenses list --json`
 * @param {{ scope: 'prod' | 'dev', exceptions: { package: string, scope: 'dev' | 'prod', license: string, reason: string }[] }} options
 */
export function evaluate(byLicense, { scope, exceptions }) {
  const problems = [];
  const reviewed = [];
  for (const [license, packages] of Object.entries(byLicense)) {
    if (satisfies(license)) continue;
    for (const pkg of packages) {
      const exception = exceptions.find((e) => e.package === pkg.name && e.license === license);
      if (exception) {
        if (exception.scope === 'dev' && scope === 'prod') {
          problems.push(
            `${pkg.name} (${license}) tem exceção só para desenvolvimento, mas está em produção`,
          );
        } else {
          reviewed.push(`${pkg.name} (${license}) — exceção registrada: ${exception.reason}`);
        }
      } else if (scope === 'dev' && satisfies(license, DEV_ALLOWED)) {
        reviewed.push(`${pkg.name} (${license}) — copyleft fraco aceito em desenvolvimento`);
      } else {
        problems.push(
          `${pkg.name} (${license}) não está na lista permitida nem tem exceção registrada`,
        );
      }
    }
  }
  return { problems, reviewed };
}
