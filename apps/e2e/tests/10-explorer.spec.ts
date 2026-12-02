/**
 * Explorer 3D (F1B, prova de conceito — ADR 0016), no build de produção servido com a CSP de produção, contra a API
 * local (cidade FICTÍCIA "explorer-demo": 40 empresas inventadas sobre o limite real do IBGE de Teixeira de Freitas).
 * Desktop e celular (Pixel 7). WebGL por software (SwiftShader), como numa máquina sem placa de vídeo.
 */
import { existsSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { axeViolations } from '../support/a11y';
import { expect, test } from '../support/fixtures';

const EXPLORER = `http://127.0.0.1:${process.env.E2E_EXPLORER_PORT ?? 4364}`;
const DEMO = `${EXPLORER}/explorar/explorer-demo`;
const TEM_RECORTE = existsSync(
  new URL('../../explorer/.cache/tiles/teixeira-de-freitas.pmtiles', import.meta.url),
);

interface Diagnostico {
  estado: string;
  modo: '3d' | '2d' | null;
  quantidade: { marcadores: number; visiveis: number } | null;
  reproduzindo: boolean;
  mapaBase: string;
  selecionado: string | null;
  pose: { lat: number; lon: number; alt: number; heading: number; pitch: number } | null;
  recorte?: { vias: number };
}
const diag = (page: Page) =>
  page.evaluate(() => (window as unknown as { __explorer?: Diagnostico }).__explorer ?? null);

/** Só a própria máquina: nenhum Google, Cesium ion, Esri, CDN ou tile de terceiros. */
function vigiarHosts(page: Page) {
  const fora: string[] = [];
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (u.protocol.startsWith('http') && !['127.0.0.1', 'localhost'].includes(u.hostname))
      fora.push(r.url());
  });
  return fora;
}

async function abrir(page: Page, url = DEMO) {
  await page.goto(url);
  await expect.poll(async () => (await diag(page))?.estado, { timeout: 45_000 }).toBe('3d');
  await expect
    .poll(async () => (await diag(page))?.quantidade?.marcadores, { timeout: 45_000 })
    .toBe(40);
}

const celular = (page: Page) => (page.viewportSize()?.width ?? 1280) < 760;

test.describe('Explorer 3D (F1B)', () => {
  test('abre a cidade de demonstração: 40 marcadores, rótulo de dado de teste e nada de terceiros', async ({
    page,
  }) => {
    const fora = vigiarHosts(page);
    await abrir(page);
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Teixeira de Freitas');
    await expect(page.getByRole('note')).toContainText('DADO DE TESTE');
    await expect(page.locator('.palco canvas')).toBeVisible();
    // A abertura voa do planeta até a cidade (diretor do God's Eye View) e termina perto dela.
    await expect
      .poll(async () => (await diag(page))?.pose?.alt ?? Infinity, { timeout: 20_000 })
      .toBeLessThan(10_000);
    if (TEM_RECORTE)
      await expect
        .poll(async () => (await diag(page))?.recorte?.vias ?? 0, { timeout: 30_000 })
        .toBeGreaterThan(500);
    expect(fora, 'nenhuma requisição para fora da nossa origem').toEqual([]);
  });

  test('lista → voo até a empresa → cartão com selo de teste e link para o perfil do guia', async ({
    page,
  }) => {
    await abrir(page);
    if (celular(page)) await page.getByRole('button', { name: 'Camadas e lista' }).click();
    await page.getByRole('button', { name: /Farmácia Fictícia Vida/ }).click();
    const cartao = page.getByRole('region', { name: 'Farmácia Fictícia Vida' });
    await expect(cartao).toBeVisible();
    await expect(cartao).toContainText('DADO DE TESTE');
    await expect(cartao).toContainText('Farmácias e saúde');
    await expect(cartao.getByRole('link', { name: 'Ver perfil completo no guia' })).toHaveAttribute(
      'href',
      /^\/explorer-demo\/empresas\/demo-\d+-farmacia-ficticia-vida$/,
    );
    await expect
      .poll(async () => (await diag(page))?.pose?.alt ?? Infinity, { timeout: 15_000 })
      .toBeLessThan(400);
    // Compartilhar esta empresa (F1C-02): o link estável ?e=, que reabre o Explorer voando até ela.
    await page.evaluate(() => {
      // sem a folha do sistema (navigator.share), o Explorer copia; aqui a área de transferência é simulada
      Object.defineProperty(navigator, 'share', { value: undefined, configurable: true });
      Object.defineProperty(navigator, 'clipboard', {
        value: { writeText: async () => undefined },
        configurable: true,
      });
    });
    await cartao.getByRole('button', { name: 'Compartilhar esta empresa' }).click();
    const link = page.getByRole('textbox', {
      name: 'Link de Farmácia Fictícia Vida no Explorer 3D',
    });
    await expect(link).toHaveValue(/\/explorar\/explorer-demo\?e=demo-\d+-farmacia-ficticia-vida$/);
    await expect(
      page.getByRole('status').filter({ hasText: 'Link da empresa copiado.' }),
    ).toBeVisible();
    const compartilhado = await link.inputValue();
    await page.goto(compartilhado);
    await expect
      .poll(async () => (await diag(page))?.selecionado, { timeout: 45_000 })
      .toMatch(/farmacia-ficticia-vida$/);
  });

  test('link compartilhado restaura câmera, camadas e empresa; link adulterado abre a visão padrão', async ({
    page,
    browser,
  }) => {
    test.slow(); // abre a cena 3D três vezes, com WebGL por software
    await abrir(page);
    if (celular(page)) await page.getByRole('button', { name: 'Camadas e lista' }).click();
    await page.getByRole('checkbox', { name: /Beleza/ }).uncheck();
    await expect.poll(async () => (await diag(page))?.quantidade?.visiveis).toBe(36);
    await page.getByRole('button', { name: /Hotel Fictício Centro/ }).click();
    await expect
      .poll(async () => (await diag(page))?.pose?.alt ?? Infinity, { timeout: 15_000 })
      .toBeLessThan(400);
    // O voo termina (o endereço é regravado no fim do movimento da câmera).
    await expect
      .poll(async () => (await diag(page))?.reproduzindo, { timeout: 15_000 })
      .toBe(false);
    await page.waitForTimeout(800);
    const antes = (await diag(page))!;
    const link = page.url();
    const tela = page.viewportSize() ?? undefined;
    await page.goto('about:blank'); // libera o WebGL por software antes de abrir a segunda cena

    const outra = await browser.newPage({ viewport: tela });
    await abrir(outra, link);
    const depois = (await diag(outra))!;
    expect(depois.selecionado).toBe(antes.selecionado);
    expect(depois.quantidade?.visiveis).toBe(36);
    expect(Math.abs(depois.pose!.lat - antes.pose!.lat)).toBeLessThan(1e-4);
    expect(Math.abs(depois.pose!.lon - antes.pose!.lon)).toBeLessThan(1e-4);
    expect(Math.abs(depois.pose!.alt - antes.pose!.alt)).toBeLessThan(5);

    const adulterado = link.replace(/v=([A-Za-z0-9_-]{6})/, 'v=ZZZZZZ');
    await abrir(outra, adulterado);
    expect((await diag(outra))?.selecionado).toBeNull();
    await outra.close();
  });

  test('2D e 3D sem perder a cidade de vista', async ({ page }) => {
    await abrir(page);
    await expect
      .poll(async () => (await diag(page))?.pose?.alt ?? Infinity, { timeout: 20_000 })
      .toBeLessThan(10_000);
    await page.getByRole('button', { name: 'Ver em 2D' }).click();
    await expect.poll(async () => (await diag(page))?.modo, { timeout: 10_000 }).toBe('2d');
    await expect
      .poll(async () => Math.abs(((await diag(page))?.pose?.lat ?? 0) + 17.54), { timeout: 10_000 })
      .toBeLessThan(0.1);
    await page.getByRole('button', { name: 'Ver em 3D' }).click();
    await expect.poll(async () => (await diag(page))?.modo, { timeout: 10_000 }).toBe('3d');
    await expect
      .poll(async () => Math.abs(((await diag(page))?.pose?.lat ?? 0) + 17.54), { timeout: 10_000 })
      .toBeLessThan(0.1);
  });

  test('tour da cidade (diretor do God’s Eye View): passa pelas empresas e para quando pedido', async ({
    page,
  }) => {
    await abrir(page);
    await page.getByRole('button', { name: 'Tour da cidade' }).click();
    await expect.poll(async () => (await diag(page))?.reproduzindo).toBe(true);
    await expect
      .poll(async () => (await diag(page))?.selecionado ?? null, { timeout: 15_000 })
      .not.toBeNull();
    await page.getByRole('button', { name: 'Parar tour' }).click();
    await expect.poll(async () => (await diag(page))?.reproduzindo).toBe(false);
  });

  test('versão leve (?leve=1): caminho para o guia e lista, sem baixar o Cesium', async ({
    page,
  }) => {
    const pedidos: string[] = [];
    page.on('request', (r) => pedidos.push(new URL(r.url()).pathname));
    await page.goto(`${DEMO}?leve=1`);
    await expect(page.getByRole('status')).toContainText('versão leve');
    await expect(
      page.getByRole('link', { name: 'Abrir o mapa e a lista no guia' }),
    ).toHaveAttribute('href', '/explorer-demo/mapa');
    await expect(page.getByRole('list').getByRole('link')).toHaveCount(40);
    expect(
      pedidos.filter((p) => /\/cesium\/|\/assets\/cena-/.test(p)),
      'o modo leve não baixa o 3D',
    ).toEqual([]);
    expect(await axeViolations(page)).toEqual([]);
  });

  test('acessibilidade da interface do Explorer (WCAG A/AA) e lista alcançável pelo teclado', async ({
    page,
  }) => {
    await abrir(page);
    await page.keyboard.press('Tab');
    await expect(page.getByRole('link', { name: 'Pular para a lista de empresas' })).toBeFocused();
    expect(await axeViolations(page)).toEqual([]);
    await page.getByRole('button', { name: 'Créditos e licenças' }).click();
    const dialogo = page.getByRole('dialog', { name: 'Créditos e licenças' });
    await expect(dialogo).toContainText("God's Eye View");
    await expect(dialogo).toContainText('OpenStreetMap');
    await dialogo.getByText("Texto da licença MIT do God's Eye View").click();
    await expect(dialogo).toContainText('Copyright (c) 2026 Bilawal Sidhu');
    expect(await axeViolations(page)).toEqual([]);
  });

  test('o mapa do guia leva ao Explorer só na cidade ligada por configuração', async ({ page }) => {
    await page.goto('/explorer-demo/mapa');
    await expect(page.getByRole('link', { name: 'Ver no Explorer 3D' })).toHaveAttribute(
      'href',
      '/explorar/explorer-demo',
    );
    await page.goto('/cidade-demo/mapa');
    await expect(page.getByRole('link', { name: 'Ver no Explorer 3D' })).toHaveCount(0);
    // Página inicial da cidade (F1C-02): o mesmo atalho, com a mesma regra.
    await page.goto('/explorer-demo');
    await expect(page.getByRole('link', { name: 'Ver a cidade em 3D' })).toHaveAttribute(
      'href',
      '/explorar/explorer-demo',
    );
    await page.goto('/cidade-demo');
    await expect(page.getByRole('link', { name: 'Ver a cidade em 3D' })).toHaveCount(0);
  });

  test('cache no aparelho guarda só arquivos estáticos (nunca API, dados de empresas ou recorte)', async ({
    page,
  }) => {
    await abrir(page);
    await expect
      .poll(
        () =>
          page.evaluate(
            async () => (await navigator.serviceWorker.getRegistration())?.active?.state ?? null,
          ),
        {
          timeout: 20_000,
        },
      )
      .toBe('activated');
    await abrir(page, page.url()); // 2ª visita: agora o service worker já controla a página
    const guardados = await page.evaluate(async () => {
      const urls: string[] = [];
      for (const nome of await caches.keys()) {
        const c = await caches.open(nome);
        for (const r of await c.keys()) urls.push(nome + ' ' + new URL(r.url).pathname);
      }
      return urls;
    });
    expect(guardados.length).toBeGreaterThan(5);
    for (const u of guardados)
      expect(u, u).toMatch(/^mc360-explorer-\S+ \/explorar\/(assets|cesium)\//);
  });

  test('sem cidade no endereço, abre a primeira cidade aberta ao público', async ({ page }) => {
    await page.goto(EXPLORER + '/explorar/');
    await expect
      .poll(() => new URL(page.url()).pathname, { timeout: 20_000 })
      .toMatch(/^\/explorar\/[a-z0-9-]+$/);
    await expect(page.getByRole('heading', { level: 1 })).not.toHaveText('Carregando…');
  });
});
