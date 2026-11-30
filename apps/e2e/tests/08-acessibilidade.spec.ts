/**
 * Acessibilidade WCAG 2.2 AA (F1-07d) — a parte que dá para provar por máquina:
 *  - axe-core (WCAG 2.0/2.1/2.2, A e AA) em TODAS as telas: visitante, conta, empresa e moderação (cada aba);
 *  - teclado: "Pular para o conteúdo" é o 1º Tab e leva o foco ao conteúdo; foco sempre visível; perguntas
 *    frequentes abrem pelo teclado; busca funciona só com teclado; o mapa não prende o foco;
 *  - cada página com título próprio (2.4.2);
 *  - reflow (1.4.10): a 320 px de largura (= 400% de zoom num computador) nenhuma página rola de lado.
 * O que só uma pessoa avalia (leitor de tela de verdade, celular real, ordem de leitura com sentido) está no roteiro
 * `docs/qa/wcag-roteiro-manual.md`.
 */
import type { Page } from '@playwright/test';
import { MODERATOR } from '../../api/dev/contas-locais';
import { axeViolations, horizontalOverflow } from '../support/a11y';
import { expect, signIn, signUp, test, uniqueEmail } from '../support/fixtures';

const PUBLIC = [
  '/',
  '/para-empresas',
  '/cidade-demo',
  '/cidade-demo?q=padaria',
  '/cidade-demo?q=nada-existe-assim',
  '/cidade-demo/empresas/oficina-do-ze',
  '/cidade-demo/mapa',
  '/offline',
  '/nao-existe',
  '/entrar',
  '/cadastrar',
  '/esqueci-a-senha',
];
const ACCOUNT = [
  '/conta',
  '/conta/pedidos',
  '/conta/seguranca',
  '/para-empresas/cadastrar',
  '/cidade-demo/empresas/padaria-estrela/reivindicar',
  '/cidade-demo/empresas/padaria-estrela/corrigir',
  '/cidade-demo/empresas/padaria-estrela/denunciar',
];

async function expectAccessible(page: Page, where: string) {
  await page.waitForLoadState('networkidle');
  expect(await axeViolations(page), `violações de WCAG em ${where}`).toEqual([]);
}

test.describe('axe-core em todas as telas', () => {
  test('visitante', async ({ page }) => {
    for (const path of PUBLIC) {
      await page.goto(path);
      await expectAccessible(page, path);
    }
  });

  test('pessoa com conta', async ({ page }) => {
    await signUp(page, 'Pessoa Acessível', uniqueEmail('a11y'), 'girassol mesa caneta longe');
    await expect(page).toHaveURL(/\/conta/);
    for (const path of ACCOUNT) {
      await page.goto(path);
      await expectAccessible(page, path);
    }
  });

  test('moderação: cada aba da cidade aberta e da cidade em preparação, e o editor do perfil', async ({
    page,
  }) => {
    await signIn(page, MODERATOR.email, MODERATOR.password, '/moderacao/cidade-demo');
    await expect(page).toHaveURL(/\/moderacao\/cidade-demo/);
    for (const [city, tabs] of [
      [
        'cidade-demo',
        [
          'Pedidos de posse',
          'Correções',
          'Denúncias',
          'Candidatos',
          'Duplicidades',
          'Perfis fora do ar',
          'Números',
        ],
      ],
      ['cidade-preparo', ['Pedidos de posse', 'Candidatos', 'Duplicidades']],
    ] as const) {
      await page.goto(`/moderacao/${city}`);
      for (const tab of tabs) {
        await page.getByRole('button', { name: tab, exact: true }).click();
        await expectAccessible(page, `/moderacao/${city} → ${tab}`);
      }
    }
    // Formulários abertos dentro dos cartões (aprovar, arquivar, decidir duplicidade) também.
    await page.goto('/moderacao/cidade-preparo');
    const card = page.getByRole('article').first();
    await card.getByRole('button', { name: 'Aprovar…' }).click();
    await expectAccessible(page, 'cartão de candidato → Aprovar…');
    await page.goto('/conta/empresas/cidade-demo/farmacia-central');
    await expect(page.getByLabel('Descrição')).toBeVisible();
    await expectAccessible(page, 'editor do perfil (moderação, com dados cadastrais)');
  });
});

test.describe('teclado e foco', () => {
  test.skip(
    ({ isMobile }) => isMobile,
    'medido no computador (a varredura do axe roda também no celular)',
  );
  test('"Pular para o conteúdo" é o 1º Tab, aparece ao receber foco e leva o foco ao conteúdo', async ({
    page,
  }) => {
    await page.goto('/cidade-demo');
    await page.keyboard.press('Tab');
    const skip = page.getByRole('link', { name: 'Pular para o conteúdo' });
    await expect(skip).toBeFocused();
    await expect(skip).toBeInViewport();
    await page.keyboard.press('Enter');
    await expect(page.locator('#conteudo')).toBeFocused();
  });

  test('o foco é sempre visível (contorno) nos primeiros 25 elementos da página', async ({
    page,
  }) => {
    for (const path of ['/cidade-demo', '/para-empresas', '/entrar']) {
      await page.goto(path);
      for (let i = 0; i < 25; i++) {
        await page.keyboard.press('Tab');
        const info = await page.evaluate(() => {
          const el = document.activeElement as HTMLElement | null;
          if (!el || el === document.body) return null;
          const s = getComputedStyle(el);
          const visible =
            (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) >= 2) ||
            (s.boxShadow !== 'none' && s.boxShadow !== '');
          return {
            visible,
            what: `${el.tagName.toLowerCase()} "${(el.textContent ?? '').trim().slice(0, 40)}"`,
          };
        });
        if (!info) break;
        expect(info.visible, `foco invisível em ${info.what} (${path})`).toBe(true);
      }
    }
  });

  test('busca e perguntas frequentes funcionam só com teclado', async ({ page }) => {
    await page.goto('/cidade-demo');
    await page.getByLabel('O que você procura?').focus();
    await page.keyboard.type('farmácia');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { name: /Resultados para “farmácia”/ })).toBeVisible();

    await page.goto('/para-empresas');
    const summary = page.getByText('Quanto custa?');
    await summary.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByText(/O perfil no guia é gratuito/)).toBeVisible();
  });

  test('alto contraste do Windows (cores forçadas): o foco continua visível', async ({ page }) => {
    await page.emulateMedia({ forcedColors: 'active' });
    await page.goto('/para-empresas');
    for (let i = 0; i < 6; i++) {
      await page.keyboard.press('Tab');
      const outline = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement;
        const s = getComputedStyle(el);
        return { style: s.outlineStyle, width: parseFloat(s.outlineWidth) };
      });
      // Em cores forçadas a sombra some; o contorno (outline) é o que resta.
      expect(outline.style).not.toBe('none');
      expect(outline.width).toBeGreaterThanOrEqual(2);
    }
  });

  test('o mapa não prende o foco: Tab segue até o rodapé', async ({ page }) => {
    await page.goto('/cidade-demo/mapa');
    await page.waitForLoadState('networkidle');
    let reached = false;
    for (let i = 0; i < 80 && !reached; i++) {
      await page.keyboard.press('Tab');
      reached = await page.evaluate(
        () => (document.activeElement as HTMLElement | null)?.closest('footer') !== null,
      );
    }
    expect(reached, 'o Tab não chegou ao rodapé (armadilha de foco)').toBe(true);
  });
});

test.describe('títulos e reflow', () => {
  test.skip(
    ({ isMobile }) => isMobile,
    'medido no computador (a varredura do axe roda também no celular)',
  );
  test('cada página tem título próprio', async ({ page }) => {
    const titles = new Map<string, string>();
    for (const path of PUBLIC.filter((p) => !p.includes('?') && p !== '/nao-existe')) {
      await page.goto(path);
      titles.set(path, await page.title());
    }
    const seen = new Map<string, string>();
    for (const [path, title] of titles) {
      expect(title.length, `título vazio em ${path}`).toBeGreaterThan(3);
      expect(seen.get(title), `título repetido: "${title}" em ${path}`).toBeUndefined();
      seen.set(title, path);
    }
  });

  test('a 320 px de largura nenhuma página rola de lado (WCAG 1.4.10)', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    for (const path of PUBLIC) {
      await page.goto(path);
      await page.waitForLoadState('networkidle');
      expect(await horizontalOverflow(page), `rolagem lateral em ${path}`).toBeLessThanOrEqual(0);
    }
    await signIn(page, MODERATOR.email, MODERATOR.password, '/moderacao/cidade-demo');
    for (const tab of ['Pedidos de posse', 'Candidatos', 'Números']) {
      await page.getByRole('button', { name: tab, exact: true }).click();
      await page.waitForLoadState('networkidle');
      expect(
        await horizontalOverflow(page),
        `rolagem lateral na moderação → ${tab}`,
      ).toBeLessThanOrEqual(0);
    }
  });
});

test('o detector funciona: imagem sem texto alternativo e texto de baixo contraste são apontados', async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, 'basta no computador');
  await page.goto('/para-empresas');
  await page.evaluate(() => {
    const main = document.querySelector('main')!;
    const img = document.createElement('img');
    img.src = '/icons/icone-192.png';
    main.append(img);
    const p = document.createElement('p');
    p.textContent = 'texto quase invisível';
    p.style.color = '#d8dde3';
    main.append(p);
  });
  const found = (await axeViolations(page)).join('\n');
  expect(found).toContain('image-alt');
  expect(found).toContain('color-contrast');
});

test.describe('o que o axe não mede', () => {
  test.skip(
    ({ isMobile }) => isMobile,
    'medido no computador (a varredura do axe roda também no celular)',
  );
  test('contraste de componentes (1.4.11): borda de campo/botão e contorno do foco ≥ 3:1 contra o fundo', async ({
    page,
  }) => {
    for (const path of ['/entrar', '/cidade-demo', '/para-empresas']) {
      await page.goto(path);
      const problems = await page.evaluate(() => {
        const rgb = (c: string) => (c.match(/\d+(\.\d+)?/g) ?? []).map(Number);
        const lum = ([r, g, b]: number[]) => {
          const ch = (v: number) => {
            const s = v / 255;
            return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
          };
          return 0.2126 * ch(r!) + 0.7152 * ch(g!) + 0.0722 * ch(b!);
        };
        const ratio = (a: string, b: string) => {
          const [x, y] = [lum(rgb(a)), lum(rgb(b))].sort((m, n) => n - m);
          return (x! + 0.05) / (y! + 0.05);
        };
        const bgOf = (el: Element | null): string => {
          for (let e = el; e; e = e.parentElement) {
            const c = getComputedStyle(e).backgroundColor;
            if (c && !/rgba\(.*,\s*0\)$/.test(c) && c !== 'transparent') return c;
          }
          return 'rgb(255, 255, 255)';
        };
        const out: string[] = [];
        for (const el of Array.from(
          document.querySelectorAll(
            'input:not([type=hidden]):not([type=checkbox]), select, textarea, .mc-chip, .mc-btn--secondary',
          ),
        )) {
          const s = getComputedStyle(el);
          if (s.display === 'none' || s.visibility === 'hidden') continue;
          const r = ratio(s.borderTopColor, bgOf(el.parentElement));
          if (parseFloat(s.borderTopWidth) > 0 && r < 3)
            out.push(`${el.tagName.toLowerCase()}.${el.className}: borda ${r.toFixed(2)}:1`);
        }
        // O contorno de foco do tema (--mc-focus) contra o fundo da página.
        const probe = document.querySelector('a[href], button') as HTMLElement | null;
        if (probe) {
          probe.focus();
          const s = getComputedStyle(probe);
          const r = ratio(s.outlineColor, bgOf(probe.parentElement));
          if (r < 3) out.push(`contorno de foco ${r.toFixed(2)}:1`);
        }
        return out;
      });
      expect(problems, `contraste de componentes em ${path}`).toEqual([]);
    }
  });

  const clipped = (page: Page) =>
    page.evaluate(() => {
      const out: string[] = [];
      for (const el of Array.from(document.querySelectorAll('main *, header *, footer *'))) {
        const h = el as HTMLElement;
        if (h.closest('.mc-sr-only, .maplibregl-map, svg') || !h.textContent?.trim()) continue;
        const s = getComputedStyle(h);
        const hides =
          /(hidden|clip)/.test(s.overflowX + s.overflowY) || s.textOverflow === 'ellipsis';
        if (hides && (h.scrollHeight > h.clientHeight + 1 || h.scrollWidth > h.clientWidth + 1))
          out.push(
            `${h.tagName.toLowerCase()}.${h.className} "${h.textContent.trim().slice(0, 30)}"`,
          );
      }
      return out;
    });

  test('espaçamento de texto (1.4.12): com os espaçamentos do critério, nada corta texto', async ({
    page,
  }) => {
    for (const path of [
      '/cidade-demo',
      '/cidade-demo/empresas/oficina-do-ze',
      '/para-empresas',
      '/entrar',
    ]) {
      await page.goto(path);
      await page.addStyleTag({
        content:
          '* { line-height: 1.5 !important; letter-spacing: 0.12em !important; word-spacing: 0.16em !important; } p { margin-bottom: 2em !important; }',
      });
      expect(await clipped(page), `texto cortado em ${path}`).toEqual([]);
      expect(await horizontalOverflow(page), `rolagem lateral em ${path}`).toBeLessThanOrEqual(0);
    }
  });

  test('texto a 200% (1.4.4): sem rolagem lateral nem texto cortado', async ({ page }) => {
    for (const path of ['/cidade-demo', '/cidade-demo/empresas/oficina-do-ze', '/para-empresas']) {
      await page.goto(path);
      await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
      expect(await clipped(page), `texto cortado em ${path}`).toEqual([]);
      expect(await horizontalOverflow(page), `rolagem lateral em ${path}`).toBeLessThanOrEqual(0);
    }
  });

  test('erro é anunciado (3.3.1 e 4.1.3): login errado vira alerta; campo inválido fica marcado e explicado', async ({
    page,
  }) => {
    await page.goto('/entrar');
    await page.getByLabel('E-mail').fill('ninguem@exemplo.test');
    await page.getByLabel('Senha', { exact: true }).fill('senha errada de propósito');
    await page.getByRole('button', { name: /^Entrar/ }).click();
    // (o Next também tem um "alert" vazio: o anunciador de troca de página)
    await expect(page.getByRole('alert').filter({ hasText: /incorretos/ })).toBeVisible();

    await page.goto('/cadastrar');
    await page.getByLabel('Seu nome').fill('Pessoa Teste');
    await page.getByLabel('E-mail').fill(uniqueEmail('fraca'));
    await page.getByLabel('Senha', { exact: true }).fill('1234567890'); // comprida, mas fraca: o servidor recusa
    await page.getByRole('button', { name: 'Criar conta' }).click();
    const senha = page.getByLabel('Senha', { exact: true });
    await expect(senha).toHaveAttribute('aria-invalid', 'true');
    await expect(senha).toHaveAccessibleDescription(/senha/i);
  });

  test('propósito dos campos (1.3.5): login, cadastro e empresa preenchem sozinhos', async ({
    page,
  }) => {
    await page.goto('/entrar');
    await expect(page.getByLabel('Senha', { exact: true })).toHaveAttribute(
      'autocomplete',
      'current-password',
    );
    await page.goto('/cadastrar');
    await expect(page.getByLabel('Seu nome')).toHaveAttribute('autocomplete', 'name');
    await expect(page.getByLabel('Senha', { exact: true })).toHaveAttribute(
      'autocomplete',
      'new-password',
    );
  });
});
