/**
 * Métricas sem dado pessoal (F1-07c): um visitante comum (navegador de celular, não um robô) visita a cidade, busca,
 * abre um perfil e toca no telefone; a moderação vê o "contato iniciado" (métrica norte) na aba "Números".
 * O navegador de teste padrão se identifica como "HeadlessChrome" e por isso NÃO conta — por isso o visitante aqui
 * usa o User-Agent de um celular comum.
 */
import { MODERATOR } from '../../api/dev/contas-locais';
import { expect, guardPage, signIn, test } from '../support/fixtures';

const CELULAR =
  'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';

test('visita, busca, perfil e contato chegam à aba Números da moderação', async ({
  page,
  browser,
}) => {
  const visitor = await browser.newContext({ userAgent: CELULAR });
  const v = await visitor.newPage();
  const problems = guardPage(v);
  const sent = (tipo: string) =>
    v.waitForResponse(
      (r) =>
        r.url().endsWith('/api/v1/eventos') &&
        r.request().postDataJSON()?.tipo === tipo &&
        r.status() === 204,
    );

  let wait = sent('visita');
  await v.goto('/cidade-demo');
  await wait;
  wait = sent('busca');
  await v.goto('/cidade-demo?q=nada-existe-assim');
  await wait;
  wait = sent('perfil');
  await v.goto('/cidade-demo/empresas/oficina-do-ze');
  await wait;
  // O link de telefone abriria o discador: impede a navegação, mas o clique continua chegando ao rastreador.
  await v.evaluate(() =>
    window.addEventListener(
      'click',
      (e) => {
        if ((e.target as Element).closest('a[href^="tel:"]')) e.preventDefault();
      },
      true,
    ),
  );
  wait = sent('contato');
  await v.getByRole('link', { name: 'Ligar: (73) 3000-0004' }).click();
  await wait;
  expect(problems).toEqual([]);
  await visitor.close();

  await signIn(page, MODERATOR.email, MODERATOR.password, '/moderacao/cidade-demo');
  await page.getByRole('button', { name: 'Números' }).click();
  const resumo = page.getByRole('definition').filter({ hasText: 'no período' }).first();
  await expect(resumo).toContainText(/[1-9]\d* no período/);
  const linha = page.getByRole('row').filter({ hasText: 'Oficina do Zé' });
  await expect(linha.getByRole('cell').nth(1)).toHaveText(/[1-9]/);
  await expect(page.getByText(/^Telefone: [1-9]/)).toBeVisible();
});
