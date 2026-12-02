// @vitest-environment jsdom
/**
 * Missão F1C: a página inicial leva às cidades abertas (guia e, quando ligado, o Explorer 3D) e o perfil mostra a
 * conferência em fonte oficial com status distinto do "Perfil verificado" (0026).
 */
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { axe } from 'vitest-axe';
import { HomeCities } from '../src/components/HomeCities';
import { OfficialCheckBadge, OfficialCheckRow } from '../src/components/OfficialCheck';

describe('página inicial', () => {
  it('sem cidade aberta: aviso de em construção e nenhum link de cidade', () => {
    render(<HomeCities cities={[]} />);
    expect(screen.getByText(/ainda está em construção/)).toBeTruthy();
    expect(screen.queryAllByRole('link')).toHaveLength(0);
  });

  it('lista as cidades abertas com o guia e o 3D só onde está ligado; passa no axe', async () => {
    const { container } = render(
      <main>
        <h1>Tudo o que você procura, na sua cidade.</h1>
        <HomeCities
          cities={[
            { slug: 'cidade-a', name: 'Cidade A', uf: 'BA', explorer: '/explorar/cidade-a' },
            { slug: 'cidade-b', name: 'Cidade B', uf: 'BA', explorer: null },
          ]}
        />
      </main>,
    );
    expect(screen.queryByText(/ainda está em construção/)).toBeNull();
    expect(screen.getByRole('list', { name: 'Cidades no guia' })).toBeTruthy();
    expect(
      screen.getByRole('link', { name: 'Abrir o guia de Cidade A' }).getAttribute('href'),
    ).toBe('/cidade-a');
    expect(screen.getByRole('link', { name: 'Ver Cidade A em 3D' }).getAttribute('href')).toBe(
      '/explorar/cidade-a',
    );
    expect(screen.getByRole('link', { name: 'Abrir o guia de Cidade B' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Ver Cidade B em 3D' })).toBeNull();
    expect(await axe(container)).toHaveNoViolations();
  });
});

describe('conferência em fonte oficial no perfil', () => {
  it('sem conferência, nada aparece', () => {
    const { container } = render(
      <>
        <OfficialCheckBadge check={null} />
        <dl>
          <OfficialCheckRow check={null} />
        </dl>
      </>,
    );
    expect(container.textContent).toBe('');
  });

  it('com conferência: selo próprio (não é "Perfil verificado") e o crédito da fonte com a data', async () => {
    const check = { source: 'cnes' as const, checkedAt: '2026-12-02T14:23:00.000Z' };
    const { container } = render(
      <main>
        <OfficialCheckBadge check={check} />
        <dl>
          <OfficialCheckRow check={check} />
        </dl>
      </main>,
    );
    expect(screen.getByText('Conferido no CNES')).toBeTruthy();
    expect(screen.queryByText(/Perfil verificado/)).toBeNull();
    expect(container.textContent).toContain(
      'Mesmo CNPJ com cadastro ativo no CNES — Cadastro Nacional de Estabelecimentos de Saúde (Ministério da Saúde), conferido em 02/12/2026',
    );
    expect(await axe(container)).toHaveNoViolations();
  });
});
