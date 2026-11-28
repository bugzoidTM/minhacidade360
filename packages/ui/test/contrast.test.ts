// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { WCAG_PAIRS, contrastRatio } from '../src/contrast';

const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');

/** Lê as variáveis do primeiro bloco :root e resolve referências var(--x). */
function tokens(): Record<string, string> {
  const root = /:root\s*{([\s\S]*?)\n}/.exec(css)?.[1] ?? '';
  const raw: Record<string, string> = {};
  for (const m of root.matchAll(/(--mc-[a-z0-9-]+)\s*:\s*([^;]+);/g)) {
    raw[m[1] as string] = (m[2] as string).trim();
  }
  const resolve = (value: string, depth = 0): string => {
    const ref = /^var\((--mc-[a-z0-9-]+)\)$/.exec(value);
    if (!ref || depth > 5) return value;
    return resolve(raw[ref[1] as string] ?? value, depth + 1);
  };
  return Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, resolve(v)]));
}

describe('tokens de cor (WCAG 2.2 AA)', () => {
  const t = tokens();

  it('todas as cores prometidas existem como hex', () => {
    for (const { fg, bg } of WCAG_PAIRS) {
      expect(t[fg], fg).toMatch(/^#[0-9a-f]{6}$/i);
      expect(t[bg], bg).toMatch(/^#[0-9a-f]{6}$/i);
    }
  });

  it.each(WCAG_PAIRS.map((p) => [p.use, p] as const))('contraste: %s', (_use, p) => {
    const ratio = contrastRatio(t[p.fg] as string, t[p.bg] as string);
    expect(ratio, `${p.fg} sobre ${p.bg} = ${ratio.toFixed(2)}`).toBeGreaterThanOrEqual(p.min);
  });

  it('calcula razões conhecidas (preto/branco = 21)', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrastRatio('#777777', '#ffffff')).toBeLessThan(4.5);
  });
});
