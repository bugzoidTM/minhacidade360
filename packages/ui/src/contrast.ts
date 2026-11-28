/** Contraste WCAG 2.x entre duas cores hex (#rrggbb). Usado pelos testes dos tokens. */
function channel(value: number): number {
  const v = value / 255;
  return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
}

export function luminance(hex: string): number {
  const m = /^#([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) throw new Error(`cor inválida: ${hex}`);
  const n = parseInt(m[1] as string, 16);
  return (
    0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255)
  );
}

export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** Pares (frente, fundo, mínimo) que o design system promete. 4,5 = texto; 3 = componente/ícone. */
export const WCAG_PAIRS: readonly { fg: string; bg: string; min: number; use: string }[] = [
  { fg: '--mc-text', bg: '--mc-bg', min: 4.5, use: 'texto sobre o fundo da página' },
  { fg: '--mc-text', bg: '--mc-surface', min: 4.5, use: 'texto sobre cartões' },
  { fg: '--mc-text-soft', bg: '--mc-surface', min: 4.5, use: 'texto secundário sobre cartões' },
  { fg: '--mc-text-soft', bg: '--mc-bg', min: 4.5, use: 'texto secundário sobre o fundo' },
  { fg: '--mc-primary', bg: '--mc-surface', min: 4.5, use: 'links e botão secundário' },
  { fg: '--mc-primary', bg: '--mc-bg', min: 4.5, use: 'links sobre o fundo' },
  { fg: '--mc-primary-strong', bg: '--mc-info-soft', min: 4.5, use: 'selo informativo' },
  { fg: '--mc-on-primary', bg: '--mc-primary', min: 4.5, use: 'botão primário e chip ativo' },
  { fg: '--mc-on-primary', bg: '--mc-primary-strong', min: 4.5, use: 'botão primário em hover' },
  { fg: '--mc-on-accent', bg: '--mc-accent', min: 4.5, use: 'faixa de protótipo' },
  { fg: '--mc-plate-meta', bg: '--mc-primary', min: 4.5, use: 'meta da placa de endereço' },
  { fg: '--mc-success', bg: '--mc-success-soft', min: 4.5, use: 'selo verificado' },
  { fg: '--mc-danger', bg: '--mc-danger-soft', min: 4.5, use: 'mensagem de erro' },
  { fg: '--mc-danger', bg: '--mc-surface', min: 4.5, use: 'erro em campo' },
  { fg: '--mc-on-warning', bg: '--mc-warning-soft', min: 4.5, use: 'selo Fictício (aviso)' },
  { fg: '--mc-text-soft', bg: '--mc-neutral-soft', min: 4.5, use: 'selo neutro (categoria)' },
  {
    fg: '--mc-input-border',
    bg: '--mc-surface',
    min: 3,
    use: 'borda de campo (componente de interface)',
  },
  { fg: '--mc-focus', bg: '--mc-surface', min: 3, use: 'anel de foco sobre superfície clara' },
  { fg: '--mc-focus', bg: '--mc-bg', min: 3, use: 'anel de foco sobre o fundo' },
  { fg: '--mc-faixa', bg: '--mc-primary', min: 3, use: 'anel de foco em contexto escuro' },
];
