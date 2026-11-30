/**
 * Acessibilidade (F1-07d): varredura do axe-core na página real (com CSS, fontes e o JavaScript do site rodando),
 * nas regras de WCAG 2.0/2.1/2.2 níveis A e AA. O axe entra pela avaliação da ferramenta de teste (isenta da CSP do
 * site, como qualquer DevTools) — o site não carrega nada de terceiros.
 */
import { createRequire } from 'node:module';
import type { Page } from '@playwright/test';

const require = createRequire(import.meta.url);
const AXE_SOURCE: string = (require('axe-core') as { source: string }).source;

export const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'];

interface Violation {
  id: string;
  impact: string | null;
  help: string;
  nodes: { target: string[]; failureSummary?: string }[];
}

/** Violações de WCAG A/AA na página (ou só no seletor dado). Texto legível para a mensagem do teste. */
export async function axeViolations(page: Page, include?: string): Promise<string[]> {
  if (!(await page.evaluate(() => 'axe' in window))) await page.evaluate(AXE_SOURCE);
  const violations = await page.evaluate(
    async ({ tags, include }) => {
      const axe = (
        window as unknown as {
          axe: { run: (c: unknown, o: unknown) => Promise<{ violations: Violation[] }> };
        }
      ).axe;
      const r = await axe.run(include ? { include: [include] } : document, {
        runOnly: { type: 'tag', values: tags },
        resultTypes: ['violations'],
      });
      return r.violations.map((v) => ({
        id: v.id,
        impact: v.impact,
        help: v.help,
        nodes: v.nodes
          .slice(0, 5)
          .map((n) => ({ target: n.target, failureSummary: n.failureSummary })),
      }));
    },
    { tags: WCAG_TAGS, include },
  );
  return violations.map(
    (v) =>
      `[${v.impact ?? '?'}] ${v.id}: ${v.help}\n` +
      v.nodes
        .map(
          (n) =>
            `    em ${n.target.join(' ')} — ${(n.failureSummary ?? '').replace(/\s+/g, ' ').slice(0, 200)}`,
        )
        .join('\n'),
  );
}

/** A página rola de lado? (WCAG 1.4.10: a 320 px de largura, o conteúdo se reorganiza sem rolagem horizontal.) */
export const horizontalOverflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
