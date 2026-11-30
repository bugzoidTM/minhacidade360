/**
 * `test` dos E2E: além do Playwright, cada página é vigiada — violação de CSP ou erro de JavaScript na página reprova o
 * teste (a CSP com nonce da F1-07e quebra em silêncio se um script ficar sem nonce).
 */
import { test as base, expect, type Page } from '@playwright/test';

export { expect };

/** Vigia uma página: devolve a lista (viva) de violações de CSP e erros de JavaScript. */
export function guardPage(page: Page): string[] {
  const problems: string[] = [];
  page.on('console', (msg) => {
    const text = msg.text();
    if (/Content Security Policy|Refused to (execute|load|apply)/i.test(text))
      problems.push(`CSP: ${text}`);
  });
  page.on('pageerror', (err) => problems.push(`erro na página: ${err.message}`));
  return problems;
}

export const test = base.extend<{ guard: void }>({
  guard: [
    async ({ page }, use) => {
      const problems = guardPage(page);
      await use();
      expect(problems, 'a página não pode violar a CSP nem lançar erro de JavaScript').toEqual([]);
    },
    { auto: true },
  ],
});

let seq = 0;
/** E-mail único por execução (a base em memória nasce limpa a cada execução do E2E). */
export const uniqueEmail = (label: string) => `${label}-${Date.now()}-${++seq}@exemplo.test`;

export async function signIn(page: Page, email: string, password: string, next = '/conta') {
  await page.goto(`/entrar?next=${encodeURIComponent(next)}`);
  await page.getByLabel('E-mail').fill(email);
  await page.getByLabel('Senha', { exact: true }).fill(password);
  await page.getByRole('button', { name: /^Entrar/ }).click();
}

export async function signUp(page: Page, name: string, email: string, password: string) {
  await page.goto('/cadastrar');
  await page.getByLabel('Seu nome').fill(name);
  await page.getByLabel('E-mail').fill(email);
  await page.getByLabel('Senha', { exact: true }).fill(password);
  await page.getByRole('button', { name: /Criar conta|Cadastrar/ }).click();
}
