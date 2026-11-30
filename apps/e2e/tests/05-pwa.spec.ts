/**
 * PWA (F1-07b): manifesto e ícones; o service worker ativa; sem internet, a navegação mostra a página "Sem internet" —
 * NUNCA uma cópia guardada da página de uma empresa (PRD: cache de interface, não de dado que muda).
 */
import { expect, test } from '../support/fixtures';

test('manifesto instalável com ícones que existem', async ({ page }) => {
  await page.goto('/cidade-demo');
  const href = await page.locator('link[rel="manifest"]').getAttribute('href');
  expect(href).toBe('/manifest.webmanifest');
  const manifest = await (await page.request.get(href!)).json();
  expect(manifest).toMatchObject({ name: 'MinhaCidade360', display: 'standalone', start_url: '/' });
  for (const icon of manifest.icons as { src: string }[]) {
    const res = await page.request.get(icon.src);
    expect(res.status(), icon.src).toBe(200);
    expect(res.headers()['content-type'], icon.src).toContain('image/png');
  }
  await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute(
    'href',
    /apple-touch-icon\.png/,
  );
});

test('sem internet: a página de empresa NÃO vem do cache; aparece a página "Sem internet"', async ({
  page,
  context,
}) => {
  await page.goto('/cidade-demo/empresas/padaria-estrela');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Padaria Estrela');
  // `ready` resolve com o worker ainda em "activating" (aconteceu no CI): espera chegar a "activated".
  await expect
    .poll(
      () =>
        page.evaluate(async () => {
          const reg = await navigator.serviceWorker.ready;
          return reg.active?.state;
        }),
      { timeout: 15_000 },
    )
    .toBe('activated');
  // A página passa a ser controlada pelo service worker depois de recarregar.
  await page.reload();
  await expect
    .poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller)))
    .toBe(true);

  await context.setOffline(true);
  await page.goto('/cidade-demo/empresas/padaria-estrela');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Sem internet no momento');
  await expect(page.getByText('Padaria Estrela')).toHaveCount(0);
  await context.setOffline(false);
  await page.getByRole('button', { name: 'Tentar de novo' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Padaria Estrela');
});
