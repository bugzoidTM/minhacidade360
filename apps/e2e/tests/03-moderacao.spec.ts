/**
 * Moderação de uma cidade EM PREPARAÇÃO (a fila que o dono usa com os candidatos reais): aprovar um candidato, a recusa
 * do nome de empresa falida (ADR 0014) e o arquivamento dele, e a decisão de uma duplicidade. E, numa cidade aberta,
 * tirar um perfil do ar e devolver.
 */
import { MODERATOR } from '../../api/dev/contas-locais';
import type { Page } from '@playwright/test';
import { expect, signIn, test } from '../support/fixtures';

/** Explorer 3D (build de produção, servidor próprio do E2E): o fechamento/despublicação vale para ele também. */
const EXPLORER = `http://127.0.0.1:${process.env.E2E_EXPLORER_PORT ?? 4364}`;

test.beforeEach(async ({ page }) => {
  await signIn(page, MODERATOR.email, MODERATOR.password, '/moderacao/cidade-preparo');
  await expect(page).toHaveURL(/\/moderacao\/cidade-preparo/);
});

const candidate = (page: Page, name: string) =>
  page.getByRole('article').filter({ has: page.getByRole('heading', { name, exact: true }) });

test('aprova candidato; nome de empresa falida é recusado e vai para o arquivo', async ({
  page,
}) => {
  // Cidade em preparação: só as filas que fazem sentido antes de abrir (posse = pedidos de inclusão, 0022).
  await expect(page.getByRole('button', { name: 'Candidatos' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Pedidos de posse' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Correções' })).toHaveCount(0);

  const mercearia = candidate(page, 'Mercearia Boa Vista');
  await mercearia.getByRole('button', { name: 'Aprovar…' }).click();
  await mercearia.getByRole('button', { name: 'Confirmar: aprovar' }).click();
  await expect(mercearia).toHaveCount(0); // saiu da fila "a revisar"

  const falida = candidate(page, 'Eletro Exemplo Ltda - Massa Falida');
  await falida.getByRole('button', { name: 'Aprovar…' }).click();
  await falida.getByRole('button', { name: 'Confirmar: aprovar' }).click();
  await expect(falida.getByText(/falida ou em liquidação/)).toBeVisible();
  await falida.getByRole('button', { name: 'Voltar' }).click();
  await falida.getByRole('button', { name: 'Arquivar…' }).click();
  await falida.getByLabel('Por que arquivar').fill('Massa falida: a empresa não funciona mais.');
  await falida.getByRole('button', { name: 'Confirmar: arquivar' }).click();
  await expect(falida).toHaveCount(0);

  // A aprovada aparece em "Aprovados", aguardando a cidade abrir.
  await page.getByRole('button', { name: /^Aprovados/ }).click();
  await expect(candidate(page, 'Mercearia Boa Vista')).toBeVisible();
});

test('duplicidade: decide que são empresas diferentes e a suspeita sai da fila', async ({
  page,
}) => {
  await page.getByRole('button', { name: 'Duplicidades' }).click();
  const pair = page.getByRole('article').filter({ hasText: 'Auto Pecas Avenida Ltda' }).first();
  await expect(pair.getByText('Mesmo telefone')).toBeVisible();
  await pair.getByRole('button', { name: 'São empresas diferentes…' }).click();
  await pair.getByLabel('Observação').fill('Matriz e revenda com CNPJ próprio, mesmo endereço.');
  await pair.getByRole('button', { name: 'Confirmar: empresas diferentes' }).click();
  await expect(pair.getByText(/diferentes/i).first()).toBeVisible();
});

test('cidade aberta: tirar um perfil do ar some na hora para o visitante; devolver traz de volta', async ({
  page,
  browser,
}) => {
  await page.goto('/conta/empresas/cidade-demo/farmacia-central');
  await page.getByRole('button', { name: 'Tirar do ar…' }).click();
  await page.getByLabel('Motivo para tirar do ar').fill('Conferência de dados com o responsável.');
  await page.getByRole('button', { name: 'Tirar do ar', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Perfil fora do ar' })).toBeVisible();

  const visitor = await browser.newContext();
  const pub = await visitor.newPage();
  expect((await pub.goto('/cidade-demo/empresas/farmacia-central'))?.status()).toBe(404);
  // Some também do Explorer (lista do modo leve = os pins da API). Contexto novo: sem o cache de 10 s do navegador.
  const semEla = await browser.newContext();
  const exp = await semEla.newPage();
  await exp.goto(`${EXPLORER}/explorar/cidade-demo?leve=1`);
  await expect(exp.getByRole('heading', { name: /^Empresas \(\d+\)$/ })).toBeVisible();
  await expect(exp.getByRole('link', { name: 'Padaria Estrela' })).toBeVisible();
  await expect(exp.getByRole('link', { name: 'Farmácia Central' })).toHaveCount(0);
  await semEla.close();

  await page.getByRole('button', { name: 'Devolver ao ar…' }).click();
  await page.getByLabel('Motivo para devolver ao ar').fill('Dados conferidos com o responsável.');
  await page.getByRole('button', { name: 'Devolver ao ar', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Moderação' })).toBeVisible();
  expect((await pub.goto('/cidade-demo/empresas/farmacia-central'))?.status()).toBe(200);
  const comEla = await browser.newContext();
  const exp2 = await comEla.newPage();
  await exp2.goto(`${EXPLORER}/explorar/cidade-demo?leve=1`);
  await expect(exp2.getByRole('link', { name: 'Farmácia Central' })).toBeVisible();
  await comEla.close();
  await visitor.close();
});
