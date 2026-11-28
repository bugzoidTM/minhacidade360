import { describe, expect, it } from 'vitest';
import { editDistance, foldText, typoTolerance } from '../src';

describe('texto de busca', () => {
  it('remove acentos, caixa e espaços extras', () => {
    expect(foldText('  Açaí   do ZÉ  ')).toBe('acai do ze');
    expect(foldText('FARMÁCIA')).toBe('farmacia');
    expect(foldText('')).toBe('');
  });

  it('mede distância de edição, com transposição valendo 1', () => {
    expect(editDistance('farmacia', 'farmacia')).toBe(0);
    expect(editDistance('farmacia', 'farmcia')).toBe(1);
    expect(editDistance('farmacia', 'framacia')).toBe(1); // transposição
    expect(editDistance('padaria', 'padria')).toBe(1);
    expect(editDistance('pizza', 'pasta')).toBeGreaterThan(1);
    expect(editDistance('a', 'abcdefgh')).toBe(8); // diferença grande: curto-circuito
  });

  it('termos curtos não toleram erro; longos toleram', () => {
    expect(typoTolerance('bar')).toBe(0);
    expect(typoTolerance('padaria')).toBe(1);
    expect(typoTolerance('supermercado')).toBe(2);
  });
});
