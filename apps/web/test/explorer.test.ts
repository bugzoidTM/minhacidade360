import { describe, expect, it } from 'vitest';
import { explorerFor } from '../src/lib/explorer';

describe('link para o Explorer 3D (F1B-06)', () => {
  it('desligado sem a variável: o guia fica como na Fase 1', () => {
    expect(explorerFor('teixeira-de-freitas', undefined)).toBeNull();
    expect(explorerFor('teixeira-de-freitas', '')).toBeNull();
  });
  it('só para as cidades listadas, com a empresa quando pedida', () => {
    expect(explorerFor('explorer-demo', 'explorer-demo, outra')).toBe('/explorar/explorer-demo');
    expect(explorerFor('explorer-demo', 'explorer-demo', 'padaria-sol')).toBe(
      '/explorar/explorer-demo?e=padaria-sol',
    );
    expect(explorerFor('cidade-demo', 'explorer-demo')).toBeNull();
  });
  it('slug estranho nunca vira link', () => {
    expect(explorerFor('../etc', '../etc')).toBeNull();
    expect(explorerFor('explorer-demo', 'explorer-demo', '<x>')).toBeNull();
  });
});
