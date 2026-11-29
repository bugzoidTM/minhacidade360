import { describe, expect, it } from 'vitest';
import { WINDING_UP_CASES, nameIndicatesWindingUp } from '../src';

describe('nome que indica falência ou liquidação (decisão do dono, 29/11/2026)', () => {
  it.each(WINDING_UP_CASES)('%s → exibição %s, razão social %s', (name, display, legal) => {
    expect(nameIndicatesWindingUp(name, 'exibicao')).toBe(display);
    expect(nameIndicatesWindingUp(name, 'razao_social')).toBe(legal);
  });

  it('vazio ou ausente não indica nada', () => {
    expect(nameIndicatesWindingUp(null)).toBe(false);
    expect(nameIndicatesWindingUp(undefined)).toBe(false);
    expect(nameIndicatesWindingUp('')).toBe(false);
  });
});
