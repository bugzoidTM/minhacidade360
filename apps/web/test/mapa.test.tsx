// @vitest-environment jsdom
/* eslint-disable @typescript-eslint/no-explicit-any -- dublê do componente de desenho */
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { setCsrf } from '../src/lib/browser-api';
import {
  PIN_LIMIT,
  filtersHref,
  pinsQuery,
  pinsToCollection,
  roundBbox,
  sortForList,
  type MapPin,
} from '../src/lib/map';
import { err, json, mockApi } from './mock-api';

// O MapLibre precisa de WebGL (o jsdom não tem). O dublê guarda as props e deixa o teste "mover o mapa".
const canvas: { props: any } = { props: null };
vi.mock('next/dynamic', () => ({
  default: () => (props: any) => {
    canvas.props = props;
    return <div data-testid="canvas" data-selected={props.selected ?? ''} />;
  },
}));
const { CityMap, MapAreaList } = await import('../src/components/CityMap');

beforeEach(() => {
  setCsrf('');
  canvas.props = null;
});
afterEach(() => vi.unstubAllGlobals());

const pin = (slug: string, name: string, over: Partial<MapPin> = {}): MapPin => ({
  id: '00000000-0000-4000-8000-000000000000',
  slug,
  name,
  lat: -17.5,
  lng: -39.7,
  precision: 'exata',
  category: 'Alimentação',
  ...over,
});
const PINS = [
  { ...pin('zelia', 'Zélia Doces'), id: '11111111-1111-4111-8111-111111111111' },
  {
    ...pin('acougue', 'Açougue Bom Corte', { precision: 'aproximada', category: null }),
    id: '22222222-2222-4222-8222-222222222222',
  },
  { ...pin('bazar', 'bazar do centro'), id: '33333333-3333-4333-8333-333333333333' },
];

describe('utilitários do mapa', () => {
  it('arredonda a janela para fora (4 casas) e corta o que sai do globo', () => {
    expect(roundBbox([-39.71234, -17.55559, -39.60001, -17.40009])).toEqual([
      -39.7124, -17.5556, -39.6, -17.4,
    ]);
    expect(roundBbox([-200, -95, 200, 95])).toEqual([-180, -90, 180, 90]);
  });
  it('a consulta leva janela, limite e os mesmos filtros da lista (categoria inválida é ignorada)', () => {
    const p = new URLSearchParams(
      pinsQuery([-39.8, -17.6, -39.6, -17.4], ' padaria ', 'alimentacao'),
    );
    expect(Object.fromEntries(p)).toEqual({
      bbox: '-39.8,-17.6,-39.6,-17.4',
      limit: String(PIN_LIMIT),
      q: 'padaria',
      category: 'alimentacao',
    });
    expect(new URLSearchParams(pinsQuery([0, 0, 1, 1], '', '../x')).has('category')).toBe(false);
  });
  it('GeoJSON só com slug, nome e se é aproximado; lista em ordem alfabética sem acento/caixa', () => {
    const fc = pinsToCollection([PINS[1]!]);
    expect(fc.features[0]).toEqual({
      type: 'Feature',
      properties: { slug: 'acougue', name: 'Açougue Bom Corte', aproximada: true },
      geometry: { type: 'Point', coordinates: [-39.7, -17.5] },
    });
    expect(sortForList(PINS).map((p) => p.slug)).toEqual(['acougue', 'bazar', 'zelia']);
    expect(filtersHref('/cidade/mapa', 'pão', 'alimentacao')).toBe(
      '/cidade/mapa?q=p%C3%A3o&categoria=alimentacao',
    );
    expect(filtersHref('/cidade')).toBe('/cidade');
  });
});

describe('lista da área do mapa', () => {
  it('nomes com link para o perfil, categoria, aviso de aproximado e de excesso; acessível', async () => {
    const onShow = vi.fn();
    const { container } = render(
      <MapAreaList
        city="cidade-demo"
        pins={PINS}
        truncated
        selected="bazar"
        onShow={onShow}
        listHref="/cidade-demo"
      />,
    );
    expect(
      screen.getByRole('heading', { name: '3 empresas nesta área do mapa' }),
    ).toBeInTheDocument();
    expect(screen.getByText(/Há mais empresas nesta área/)).toBeInTheDocument();
    const items = screen.getAllByRole('listitem');
    expect(items.map((li) => within(li).getByRole('link').textContent)).toEqual([
      'Açougue Bom Corte',
      'bazar do centro',
      'Zélia Doces',
    ]);
    expect(
      within(items[0]!).getByText(/Sem categoria · localização aproximada/),
    ).toBeInTheDocument();
    expect(within(items[0]!).getByRole('link')).toHaveAttribute(
      'href',
      '/cidade-demo/empresas/acougue',
    );
    expect(items[1]).toHaveAttribute('aria-current', 'true');
    fireEvent.click(
      within(items[2]!).getByRole('button', { name: 'Mostrar no mapa: Zélia Doces' }),
    );
    expect(onShow).toHaveBeenCalledWith('zelia');
    expect(await axe(container)).toHaveNoViolations();
  });
  it('área vazia explica e aponta para a lista da cidade', () => {
    render(<MapAreaList city="c" pins={[]} truncated={false} selected={null} listHref="/c?q=x" />);
    expect(
      screen.getByRole('heading', { name: 'Nenhuma empresa nesta área do mapa' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'lista da cidade' })).toHaveAttribute('href', '/c?q=x');
  });
});

describe('mapa da cidade', () => {
  it('consulta os pins da janela visível com os filtros, liga lista e mapa e ignora resposta velha', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const calls = mockApi({
      'GET /v1/cities/cidade-demo/map/pins': (_b, url) =>
        json(200, {
          pins: url.searchParams.get('bbox')!.startsWith('-39.8') ? PINS : [PINS[0]],
          truncated: false,
        }),
    });
    render(
      <CityMap
        city="cidade-demo"
        bbox={[-39.9, -17.7, -39.5, -17.3]}
        boundary={null}
        q="doce"
        category="alimentacao"
      />,
    );
    expect(canvas.props.bbox).toEqual([-39.9, -17.7, -39.5, -17.3]);
    // O mapa se mexe duas vezes em sequência: só a última janela vira consulta.
    act(() => canvas.props.onBoundsChange([-39.0, -17.0, -38.9, -16.9]));
    act(() => canvas.props.onBoundsChange([-39.8, -17.6, -39.6, -17.4]));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    expect(
      await screen.findByRole('heading', { name: '3 empresas nesta área do mapa' }),
    ).toBeInTheDocument();
    expect(calls).toHaveLength(1);
    expect(Object.fromEntries(calls[0]!.url.searchParams)).toMatchObject({
      bbox: '-39.8,-17.6,-39.6,-17.4',
      q: 'doce',
      category: 'alimentacao',
    });
    expect(canvas.props.pins).toHaveLength(3);
    // Lista → mapa: "Mostrar no mapa" seleciona; mapa → lista: clicar no pin destaca o item.
    fireEvent.click(screen.getByRole('button', { name: 'Mostrar no mapa: Zélia Doces' }));
    expect(screen.getByTestId('canvas')).toHaveAttribute('data-selected', 'zelia');
    act(() => canvas.props.onSelect('bazar'));
    expect(screen.getByRole('link', { name: 'bazar do centro' }).closest('li')).toHaveAttribute(
      'aria-current',
      'true',
    );
    expect(screen.getByRole('link', { name: 'lista da cidade' })).toHaveAttribute(
      'href',
      '/cidade-demo?q=doce&categoria=alimentacao',
    );
    vi.useRealTimers();
  });

  it('sem WebGL: avisa e mostra a lista da cidade inteira; erro da API oferece nova tentativa', async () => {
    let fail = true;
    const calls = mockApi({
      'GET /v1/cities/cidade-demo/map/pins': () =>
        fail
          ? err(503, 'indisponivel', 'Serviço indisponível.')
          : json(200, { pins: PINS, truncated: true }),
    });
    render(<CityMap city="cidade-demo" bbox={[-39.9, -17.7, -39.5, -17.3]} boundary={null} />);
    act(() => canvas.props.onFailure());
    expect(screen.getByText('O mapa não está disponível neste aparelho')).toBeInTheDocument();
    expect(await screen.findByText('Serviço indisponível.')).toBeInTheDocument();
    expect(calls[0]!.url.searchParams.get('bbox')).toBe('-39.9,-17.7,-39.5,-17.3');
    fail = false;
    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    expect(
      await screen.findByRole('heading', { name: '3 empresas nesta área do mapa' }),
    ).toBeInTheDocument();
    // Sem mapa não há "Mostrar no mapa".
    expect(screen.queryByRole('button', { name: /Mostrar no mapa/ })).toBeNull();
    await waitFor(() =>
      expect(screen.getByText(/Há mais empresas nesta área/)).toBeInTheDocument(),
    );
  });
});
