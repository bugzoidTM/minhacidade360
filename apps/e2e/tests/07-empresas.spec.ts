/**
 * Onboarding de empresas (F1-08): a página Para empresas; "Cadastrar minha empresa" (inclusão pelo dono — o caminho do
 * MEI) numa cidade em preparação e numa cidade aberta; a moderação aprova na fila de posse; na cidade aberta o perfil
 * vai ao ar já verificado e o dono vê o link e o QR code para divulgar.
 */
import type { Browser, Page } from '@playwright/test';
import { MODERATOR } from '../../api/dev/contas-locais';
import { computeCnpjCheckDigits } from '../../../packages/domain/src/cnpj';
import { expect, signIn, signUp, test, uniqueEmail } from '../support/fixtures';

const PDF = Buffer.from('%PDF-1.4\n% CCMEI de teste\n%%EOF\n');
const PASSWORD = 'girassol mesa caneta longe';
let n = 0;
const cnpj = () => {
  const base = `ZZE2E${String(Date.now() % 1_000_000).padStart(6, '0')}${++n}`.slice(0, 12);
  return `${base}${computeCnpjCheckDigits(base)}`;
};

async function cadastrar(page: Page, city: string, name: string) {
  await page.goto('/para-empresas/cadastrar');
  await page.getByLabel('Cidade da empresa').selectOption({ label: city });
  await page.getByLabel('Nome da empresa').fill(name);
  await page.getByLabel('CNPJ').fill(cnpj());
  await page.getByLabel('Categoria').selectOption({ index: 1 });
  await page.getByLabel('Rua').fill('Rua das Encomendas');
  await page.getByLabel('Número', { exact: true }).fill('12');
  await page.getByLabel('Contato 1', { exact: true }).fill('(73) 99999-1234');
  await page.getByLabel('Documentos de prova').setInputFiles({
    name: 'ccmei.pdf',
    mimeType: 'application/pdf',
    buffer: PDF,
  });
  await page.getByRole('button', { name: 'Enviar cadastro' }).click();
  await expect(page).toHaveURL(/\/conta\/pedidos/);
  await expect(page.getByText('Cadastro de empresa nova').first()).toBeVisible();
}

async function aprovar(browser: Browser, citySlug: string, name: string) {
  const ctx = await browser.newContext();
  const mod = await ctx.newPage();
  await signIn(mod, MODERATOR.email, MODERATOR.password, `/moderacao/${citySlug}`);
  await mod.getByRole('button', { name: 'Pedidos de posse' }).click();
  const card = mod.getByRole('article').filter({ hasText: name });
  await expect(card.getByText('Empresa nova, cadastrada pelo dono')).toBeVisible();
  await card.getByRole('button', { name: 'Aprovar', exact: true }).click();
  await expect(card).toHaveCount(0);
  await ctx.close();
}

test('a página Para empresas explica o caminho e leva ao cadastro', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Coloque no guia de graça' }).click();
  await expect(page).toHaveURL(/\/para-empresas$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/de graça/);
  await expect(page.getByRole('heading', { name: 'Como funciona' })).toBeVisible();
  await page.getByText('Sou MEI. Vou aparecer no guia?').click();
  await expect(page.getByText(/Só se você pedir/)).toBeVisible();
  await page.getByRole('link', { name: 'Cadastrar minha empresa' }).first().click();
  await expect(page).toHaveURL(/\/entrar\?next=%2Fpara-empresas%2Fcadastrar/);
});

test('cidade em preparação: o dono cadastra, a moderação aprova e o perfil espera a abertura', async ({
  page,
  browser,
}) => {
  await signUp(page, 'Ana Doceira', uniqueEmail('ana'), PASSWORD);
  await expect(page).toHaveURL(/\/conta/);
  await cadastrar(page, 'Cidade Preparo (fictícia) (XX)', 'Doceria da Ana E2E');
  await aprovar(browser, 'cidade-preparo', 'Doceria da Ana E2E');

  await page.goto('/conta/pedidos');
  await expect(page.getByText('Aprovado').first()).toBeVisible();
  // A cidade continua fechada: nada aparece ao visitante.
  const visitor = await browser.newContext();
  const pub = await visitor.newPage();
  expect((await pub.goto('/cidade-preparo'))?.status()).toBe(404);
  await visitor.close();
});

test('cidade aberta: aprovado, o perfil vai ao ar verificado e o dono ganha link e QR code', async ({
  page,
  browser,
}) => {
  await signUp(page, 'Beto Marceneiro', uniqueEmail('beto'), PASSWORD);
  await expect(page).toHaveURL(/\/conta/);
  await cadastrar(page, 'Cidade Demo (fictícia) (XX)', 'Marcenaria do Beto E2E');
  await aprovar(browser, 'cidade-demo', 'Marcenaria do Beto E2E');

  const visitor = await browser.newContext();
  const pub = await visitor.newPage();
  await pub.goto('/cidade-demo/empresas/marcenaria-do-beto-e2e');
  await expect(pub.getByRole('heading', { level: 1 })).toHaveText('Marcenaria do Beto E2E');
  await expect(pub.getByText('Perfil verificado')).toBeVisible();
  await expect(pub.getByRole('link', { name: /\(73\) 99999-1234/ })).toBeVisible();
  // O endereço não foi marcado para aparecer: não aparece.
  await expect(pub.getByText('Rua das Encomendas')).toHaveCount(0);
  await visitor.close();

  await page.goto('/conta/empresas/cidade-demo/marcenaria-do-beto-e2e');
  await expect(page.getByRole('heading', { name: 'Divulgue seu perfil' })).toBeVisible();
  await expect(
    page.getByRole('img', { name: /QR code do perfil de Marcenaria do Beto E2E/ }),
  ).toBeVisible();
  await expect(
    page.getByRole('link', { name: /\/cidade-demo\/empresas\/marcenaria-do-beto-e2e$/ }),
  ).toBeVisible();
});
