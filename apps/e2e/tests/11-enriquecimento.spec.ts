/**
 * Etapa 2 da missão de lançamento: a fila "Por prioridade" (lista curta primeiro) e, no editor de dados cadastrais,
 * o painel de sugestões e o MAPA para marcar o pin — clicar no mapa preenche as coordenadas. Dados fictícios da API
 * local (`apps/api/dev/dev-local.ts`); nada é salvo aqui.
 */
import { MODERATOR } from '../../api/dev/contas-locais';
import { expect, signIn, test } from '../support/fixtures';

test('fila por prioridade → sugestões → clicar no mapa marca o pin', async ({ page }) => {
  await signIn(page, MODERATOR.email, MODERATOR.password, '/moderacao/cidade-preparo');
  await page.getByRole('button', { name: 'Por prioridade' }).click();
  const primeiro = page.getByRole('article').first();
  await expect(primeiro.getByRole('heading', { name: 'Maria Doces Caseiros' })).toBeVisible();
  await expect(primeiro.getByText('Prioridade 78/100')).toBeVisible();
  await expect(primeiro.getByText('Lista curta: nº 1')).toBeVisible();
  await expect(
    primeiro.getByText(/local \(rua perto do bairro informado, confiança média\)/),
  ).toBeVisible();

  await primeiro.getByRole('link', { name: 'Editar dados' }).click();
  await expect(page.getByRole('heading', { name: 'Sugestões do enriquecimento' })).toBeVisible();
  await page.getByRole('button', { name: 'Usar (rua com acentos)' }).click();
  await expect(page.getByLabel('Rua')).toHaveValue('Rua do Sol');

  await page.getByRole('button', { name: 'Partir deste ponto no mapa' }).click();
  const coords = page.getByLabel('Coordenadas (latitude, longitude)');
  await expect(coords).toHaveValue('-20, -31');
  await expect(page.getByLabel('Precisão')).toHaveValue('aproximada');
  const mapa = page.getByRole('region', { name: /Mapa para marcar o pin/ });
  await expect(mapa).toHaveAttribute('data-ready', 'true', { timeout: 20_000 });

  // Clica a ~60 px a nordeste do centro: o pin vai para lá e o campo muda (6 casas decimais).
  // (clique pelo elemento: o Playwright rola o mapa para a tela antes; `page.mouse` clicaria fora dela)
  const caixa = (await mapa.boundingBox())!;
  await mapa.click({ position: { x: caixa.width / 2 + 60, y: caixa.height / 2 - 60 } });
  await expect(coords).not.toHaveValue('-20, -31');
  const [lat, lng] = (await coords.inputValue()).split(',').map((v) => Number(v.trim()));
  expect(lat).toBeGreaterThan(-20);
  expect(lng).toBeGreaterThan(-31);
  expect(lat).toBeLessThan(-19.9);
  expect(lng).toBeLessThan(-30.9);
  // Evidência para docs/qa (só quando pedida): MC_CAPTURAS=<pasta>
  if (process.env.MC_CAPTURAS) {
    await page
      .getByRole('group', { name: 'Pin no mapa' })
      .screenshot({ path: `${process.env.MC_CAPTURAS}/pin-no-mapa.png` });
  }
});
