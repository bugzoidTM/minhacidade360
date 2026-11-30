/**
 * Reivindicação de perfil, de ponta a ponta: cadastro → "Sou o dono" com documento → a moderação vê o documento e
 * aprova → o novo responsável edita o perfil → o visitante vê a mudança. Mais a correção sugerida e a denúncia
 * chegando à moderação.
 */
import { MODERATOR } from '../../api/dev/contas-locais';
import { expect, guardPage, signIn, signUp, test, uniqueEmail } from '../support/fixtures';

// PDF mínimo: a API confere a assinatura do arquivo (%PDF-), não só a extensão.
const PDF = Buffer.from('%PDF-1.4\n1 0 obj << >> endobj\ntrailer << >>\n%%EOF\n');
const PASSWORD = 'girassol mesa caneta longe';

test('cadastro, pedido de posse com documento, aprovação e edição do perfil pelo novo dono', async ({
  page,
  browser,
}) => {
  const email = uniqueEmail('dona');
  await signUp(page, 'Dona da Papelaria', email, PASSWORD);
  await expect(page).toHaveURL(/\/conta/);

  await page.goto('/cidade-demo/empresas/papelaria-aurora');
  await page.getByRole('link', { name: 'Sou o dono desta empresa' }).click();
  await expect(page).toHaveURL(/\/cidade-demo\/empresas\/papelaria-aurora\/reivindicar$/);
  await page.getByLabel('Mensagem para a moderação (opcional)').fill('Sou a dona desde 2019.');
  await page.getByLabel('Documentos de prova').setInputFiles({
    name: 'contrato-social.pdf',
    mimeType: 'application/pdf',
    buffer: PDF,
  });
  await page.getByRole('button', { name: 'Enviar pedido' }).click();
  await expect(page).toHaveURL(/\/conta\/pedidos/);
  await expect(page.getByText('Papelaria Aurora').first()).toBeVisible();

  // A moderação, em outra sessão (outro navegador), vê o pedido e o documento e aprova.
  const modContext = await browser.newContext();
  const mod = await modContext.newPage();
  const modProblems = guardPage(mod);
  await signIn(mod, MODERATOR.email, MODERATOR.password, '/moderacao/cidade-demo');
  await expect(mod).toHaveURL(/\/moderacao\/cidade-demo/);
  const card = mod.getByRole('article').filter({ hasText: 'Papelaria Aurora' });
  await card.getByRole('button', { name: 'Ver documentos' }).click();
  await expect(card.getByRole('link', { name: 'contrato-social.pdf' })).toBeVisible();
  await card.getByRole('button', { name: 'Aprovar', exact: true }).click();
  await expect(card).toHaveCount(0); // saiu de "Em análise"
  await mod.getByRole('button', { name: 'Aprovados', exact: true }).click();
  await expect(mod.getByRole('article').filter({ hasText: 'Papelaria Aurora' })).toBeVisible();
  expect(modProblems).toEqual([]);
  await modContext.close();

  // O novo responsável edita a descrição; o visitante vê na hora.
  await page.goto('/conta/empresas/cidade-demo/papelaria-aurora');
  await page.getByLabel('Descrição').fill('Papelaria, cópias e encadernação no centro.');
  await page.getByRole('button', { name: 'Salvar alterações' }).click();
  await expect(page.getByText('Perfil salvo')).toBeVisible();

  const visitor = await browser.newContext();
  const pub = await visitor.newPage();
  await pub.goto('/cidade-demo/empresas/papelaria-aurora');
  await expect(pub.getByRole('heading', { name: 'Sobre' })).toBeVisible();
  await expect(pub.getByText('Papelaria, cópias e encadernação no centro.')).toBeVisible();
  await visitor.close();
});

test('correção sugerida e denúncia chegam à fila da moderação', async ({ page, browser }) => {
  await signUp(page, 'Pessoa Atenta', uniqueEmail('atenta'), PASSWORD);
  await expect(page).toHaveURL(/\/conta/);

  await page.goto('/cidade-demo/empresas/oficina-do-ze');
  await page.getByRole('link', { name: 'Sugerir uma correção' }).click();
  await expect(page).toHaveURL(/\/corrigir$/);
  await page.getByLabel('O que precisa de correção?').selectOption({ label: 'Endereço' });
  await page.getByLabel('Como deveria ser?').fill('O número correto da oficina é 12, não 30.');
  await page.getByLabel('Como você sabe? (opcional)').fill('Passei lá hoje.');
  await page.getByRole('button', { name: 'Enviar correção' }).click();
  await expect(page.getByText('Correção enviada')).toBeVisible();

  await page.goto('/cidade-demo/empresas/oficina-do-ze');
  await page.getByRole('link', { name: 'Denunciar' }).click();
  await expect(page).toHaveURL(/\/denunciar$/);
  await page.getByLabel('Qual o problema?').selectOption({ index: 1 });
  await page.getByLabel('Detalhes (opcional)').fill('Parece um perfil repetido de outro.');
  await page.getByRole('button', { name: 'Enviar denúncia' }).click();
  await expect(page.getByText('Denúncia recebida')).toBeVisible();

  const modContext = await browser.newContext();
  const mod = await modContext.newPage();
  await signIn(mod, MODERATOR.email, MODERATOR.password, '/moderacao/cidade-demo');
  await mod.getByRole('button', { name: 'Correções' }).click();
  await expect(mod.getByText('O número correto da oficina é 12, não 30.')).toBeVisible();
  await mod.getByRole('button', { name: 'Denúncias' }).click();
  await expect(mod.getByRole('article').filter({ hasText: 'Oficina do Zé' }).first()).toBeVisible();
  await modContext.close();
});
