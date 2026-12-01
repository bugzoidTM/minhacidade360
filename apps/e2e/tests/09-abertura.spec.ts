/**
 * Administrador: o 1º login exige cadastrar o 2º fator (código calculado da chave mostrada na tela, como um aplicativo
 * autenticador faria); depois abre a cidade em preparação (prévia → abrir → os aprovados vão ao ar) e a tira do ar.
 * Fica por último: muda o estado da cidade fictícia.
 */
import { ADMIN } from '../../api/dev/contas-locais';
import { expect, signIn, test } from '../support/fixtures';
import { totp } from '../support/totp';

/** Explorer 3D (build de produção, servidor próprio do E2E): o fechamento/despublicação vale para ele também. */
const EXPLORER = `http://127.0.0.1:${process.env.E2E_EXPLORER_PORT ?? 4364}`;

test('administrador cadastra o 2º fator, abre a cidade e a tira do ar', async ({
  page,
  browser,
}) => {
  await signIn(page, ADMIN.email, ADMIN.password, '/moderacao/cidade-preparo');
  await expect(page).toHaveURL(/\/conta\/seguranca/);
  await page.getByRole('button', { name: 'Ativar verificação em duas etapas' }).click();
  const secret = (await page.getByTestId('chave-2fa').textContent()) ?? '';
  expect(secret.replace(/\s/g, '')).toMatch(/^[A-Z2-7]{16,}$/);
  await page.getByLabel('Código do aplicativo').fill(totp(secret));
  await page.getByRole('button', { name: 'Confirmar e ativar' }).click();
  await expect(page.getByTestId('codigos-recuperacao').getByRole('listitem')).not.toHaveCount(0);
  await page.getByLabel('Guardei os códigos em um lugar seguro').check();
  await page.getByRole('button', { name: 'Continuar' }).click();

  await page.goto('/moderacao/cidade-preparo');
  // Um aprovado garantido (independe dos outros testes): "Auto Peças Avenida" tem telefone público.
  const auto = page
    .getByRole('article')
    .filter({ has: page.getByRole('heading', { name: 'Auto Peças Avenida', exact: true }) });
  await auto.getByRole('button', { name: 'Aprovar…' }).click();
  await auto.getByRole('button', { name: 'Confirmar: aprovar' }).click();
  await expect(auto).toHaveCount(0);

  const opening = page.getByRole('region', { name: 'Abertura da cidade' });
  await opening.getByRole('button', { name: 'Ver o que acontece ao abrir…' }).click();
  await opening.getByLabel('Motivo da abertura').fill('Teste de ponta a ponta da abertura.');
  await opening.getByRole('button', { name: /^Abrir a cidade e publicar/ }).click();
  await expect(opening.getByText('No ar', { exact: true })).toBeVisible();

  const visitor = await browser.newContext();
  const pub = await visitor.newPage();
  expect((await pub.goto('/cidade-preparo'))?.status()).toBe(200);
  await expect(pub.getByRole('link', { name: /Auto Peças Avenida/ }).first()).toBeVisible();
  // Aberta: o Explorer também abre a cidade.
  const exp = await visitor.newPage();
  await exp.goto(`${EXPLORER}/explorar/cidade-preparo?leve=1`);
  await expect(exp.getByRole('heading', { name: /^Explorer 3D — Cidade Preparo/ })).toBeVisible();

  await opening.getByRole('button', { name: 'Tirar a cidade do ar…' }).click();
  await opening
    .getByLabel('Motivo para tirar a cidade do ar')
    .fill('Fim do teste de ponta a ponta.');
  await opening.getByRole('button', { name: 'Confirmar: tirar a cidade do ar' }).click();
  await expect(opening.getByText('Fora do ar', { exact: true })).toBeVisible();
  expect((await pub.goto('/cidade-preparo'))?.status()).toBe(404);
  await visitor.close();
  // Fora do ar: o Explorer diz que a cidade não está aberta — com 3D e no modo leve (antes, o leve culpava o aparelho)
  // — e o link volta ao início do guia (o mapa da cidade também é 404). Contexto novo: sem cache do navegador.
  for (const url of [
    `${EXPLORER}/explorar/cidade-preparo`,
    `${EXPLORER}/explorar/cidade-preparo?leve=1`,
  ]) {
    const ctx = await browser.newContext();
    const p = await ctx.newPage();
    await p.goto(url);
    await expect(p.getByRole('alert')).toHaveText('Esta cidade ainda não está aberta ao público.');
    await expect(p.getByRole('link', { name: 'Voltar ao guia' })).toHaveAttribute('href', '/');
    await ctx.close();
  }
});
