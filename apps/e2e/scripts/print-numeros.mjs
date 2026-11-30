/**
 * Prints da aba "Números" e da página "Sem internet" contra o site LOCAL já no ar (API local 4360 + site 3361, as
 * configurações minhacidade360-api / minhacidade360-web-prod do .claude/launch.json). Uso de desenvolvimento:
 *   pnpm --filter @mc360/e2e exec node scripts/print-numeros.mjs <pasta-de-saída>
 * Mede também se alguma página rola de lado no celular (não deve).
 */
/* global document -- usado só dentro de page.evaluate (roda na página) */
import { chromium, devices } from '@playwright/test';
import { MODERATOR } from '../../api/dev/contas-locais.ts';

const out = process.argv[2] ?? '.';
const base = process.env.SITE ?? 'http://127.0.0.1:3361';
const browser = await chromium.launch();
try {
  for (const [name, opts] of [
    ['computador', { viewport: { width: 1280, height: 900 } }],
    ['celular', devices['Pixel 7']],
  ]) {
    const ctx = await browser.newContext({ ...opts, locale: 'pt-BR' });
    const page = await ctx.newPage();
    await page.goto(`${base}/entrar?next=%2Fmoderacao%2Fcidade-demo`);
    await page.getByLabel('E-mail').fill(MODERATOR.email);
    await page.getByLabel('Senha', { exact: true }).fill(MODERATOR.password);
    await page.getByRole('button', { name: /^Entrar/ }).click();
    await page.waitForURL(/moderacao/);
    await page.getByRole('button', { name: 'Números' }).click();
    await page.getByRole('heading', { name: 'Dia a dia' }).waitFor();
    const wide = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    await page.locator('#numeros-titulo').scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${out}/numeros-${name}.png`, fullPage: true });
    console.log(`numeros-${name}.png (rolagem lateral da página: ${wide}px)`);
    await ctx.close();
  }
  const ctx = await browser.newContext({ ...devices['Pixel 7'], locale: 'pt-BR' });
  const page = await ctx.newPage();
  await page.goto(`${base}/offline`);
  await page.screenshot({ path: `${out}/sem-internet-celular.png` });
  console.log('sem-internet-celular.png');
  await ctx.close();
} finally {
  await browser.close();
}
