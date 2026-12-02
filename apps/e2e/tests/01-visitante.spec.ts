/**
 * Visitante (sem conta): cidade → busca → perfil, mapa da cidade, cidade fechada e o que a página entrega por baixo
 * (noindex fora de produção, nonce em todo script, JSON-LD do perfil).
 */
import { expect, test } from '../support/fixtures';

test('busca na cidade e abre o perfil da empresa', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('na sua cidade');
  // A página inicial lista as cidades abertas (missão F1C) e leva ao guia; cidade de teste nunca aparece.
  await expect(page.getByText(/ainda está em construção/)).toHaveCount(0);
  await page.getByRole('link', { name: 'Abrir o guia de Cidade Demo' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/Empresas em Cidade Demo/);

  await page.getByLabel('O que você procura?').fill('padaria');
  await page.getByLabel('O que você procura?').press('Enter');
  await expect(page.getByRole('heading', { name: /Resultados para “padaria”/ })).toBeVisible();
  await page
    .getByRole('link', { name: /Padaria Estrela/ })
    .first()
    .click();

  await expect(page).toHaveURL(/\/cidade-demo\/empresas\/padaria-estrela$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Padaria Estrela');
  await expect(page.getByRole('heading', { name: 'Endereço' })).toBeVisible();
  await expect(page.getByText('Rua Fictícia')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'É o dono desta empresa?' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Sugerir uma correção' })).toBeVisible();

  // Fora de produção: nunca indexável, e a faixa de "dados fictícios" aparece.
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
  await expect(page.getByText(/as empresas mostradas aqui são fictícias/)).toBeVisible();
  // Dado estruturado para buscadores (JSON-LD) só em produção indexável: aqui não sai.
  await expect(page.locator('script[type="application/ld+json"]')).toHaveCount(0);
});

test('busca sem resultado explica o estado vazio', async ({ page }) => {
  await page.goto('/cidade-demo?q=zzzz-nada-assim');
  await expect(page.getByRole('heading', { name: /Resultados para/ })).toBeVisible();
  await expect(page.getByRole('link', { name: /Padaria Estrela/ })).toHaveCount(0);
});

test('mapa da cidade lista as empresas da área visível', async ({ page }) => {
  await page.goto('/cidade-demo/mapa');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    /Mapa de empresas em Cidade Demo/,
  );
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
  // A lista acessível ao lado do mapa (não depende de enxergar o mapa).
  await expect(page.getByRole('link', { name: /Farmácia Central/ }).first()).toBeVisible({
    timeout: 20_000,
  });
});

test('cidade em preparação e cidade inexistente não existem para o visitante', async ({ page }) => {
  for (const path of ['/cidade-preparo', '/cidade-preparo/mapa', '/nao-existe']) {
    const res = await page.goto(path);
    expect(res?.status(), path).toBe(404);
  }
  const api = await page.request.get('/api/v1/cities/cidade-preparo');
  expect(api.status()).toBe(404);
});

test('todo script da página leva o nonce da requisição, e o nonce muda a cada requisição', async ({
  page,
}) => {
  const nonces: string[] = [];
  for (let i = 0; i < 2; i++) {
    const res = await page.goto('/cidade-demo/empresas/farmacia-central');
    const csp = res?.headers()['content-security-policy'] ?? '';
    expect(csp).toContain("'strict-dynamic'");
    expect(csp).not.toMatch(/script-src[^;]*'unsafe-inline'/);
    const nonce = /'nonce-([^']+)'/.exec(csp)?.[1];
    expect(nonce).toBeTruthy();
    nonces.push(nonce!);
    // `nonce` de <script> não aparece como atributo no DOM (o navegador o esconde): confere pela propriedade.
    const withoutNonce = await page
      .locator('script')
      .evaluateAll(
        (els, n) => els.filter((e) => (e as HTMLScriptElement).nonce !== n).length,
        nonce,
      );
    expect(withoutNonce).toBe(0);
  }
  expect(nonces[0]).not.toBe(nonces[1]);
});
