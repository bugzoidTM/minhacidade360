import { readFileSync } from 'node:fs';
import { canShowPin, isValidSlug, pointInArea, routes } from '@mc360/domain';
import { describe, expect, it } from 'vitest';
import { CITY, DEMO_BUSINESSES, boundary } from '../src/prototype/data';
import { isPrototypeEnabled } from '../src/prototype/flags';
import { neighborhoodsOf, parseScreenState, searchDemo } from '../src/prototype/search';

describe('dados fictícios do protótipo', () => {
  it('são claramente fictícios, determinísticos e únicos', () => {
    expect(DEMO_BUSINESSES.length).toBe(40);
    expect(DEMO_BUSINESSES.every((b) => b.fictitious === true && /Modelo/.test(b.name))).toBe(true);
    expect(new Set(DEMO_BUSINESSES.map((b) => b.slug)).size).toBe(DEMO_BUSINESSES.length);
    expect(DEMO_BUSINESSES.every((b) => isValidSlug(b.slug))).toBe(true);
  });

  it('todo pin está dentro do limite oficial do município', () => {
    const pins = DEMO_BUSINESSES.filter((b) => b.position);
    expect(pins.length).toBeGreaterThan(25);
    for (const b of pins)
      expect(pointInArea(b.position as [number, number], boundary), b.slug).toBe(true);
  });

  it('só precisão exata/aproximada tem pin; sem endereço não há pin nem endereço', () => {
    for (const b of DEMO_BUSINESSES) {
      expect(b.position !== null, b.slug).toBe(canShowPin(b.precision));
      if (b.address === null) expect(b.position).toBeNull();
    }
    expect(DEMO_BUSINESSES.some((b) => b.precision === 'bairro')).toBe(true);
    expect(DEMO_BUSINESSES.some((b) => b.address === null)).toBe(true);
  });

  it('cobre as 10 categorias do piloto', () => {
    expect(new Set(DEMO_BUSINESSES.map((b) => b.categorySlug)).size).toBe(10);
  });

  it('a cópia do limite no web é idêntica à fonte oficial versionada em data/ibge', () => {
    const official = JSON.parse(
      readFileSync(
        new URL('../../../data/ibge/malha-2931350-maxima.geojson', import.meta.url),
        'utf8',
      ),
    ) as { features: { geometry: unknown }[] };
    expect(boundary).toEqual(official.features[0]!.geometry);
  });

  it('rotas públicas do PRD apontam para a cidade piloto', () => {
    expect(routes.city(CITY)).toBe('/ba/teixeira-de-freitas');
  });
});

describe('busca do protótipo', () => {
  it('sem consulta devolve tudo, em ordem estável', () => {
    expect(searchDemo(DEMO_BUSINESSES, {})).toHaveLength(DEMO_BUSINESSES.length);
  });

  it('ignora acentos e caixa', () => {
    const a = searchDemo(DEMO_BUSINESSES, { q: 'FARMÁCIA' });
    const b = searchDemo(DEMO_BUSINESSES, { q: 'farmacia' });
    expect(a.length).toBeGreaterThan(0);
    expect(a.map((x) => x.slug)).toEqual(b.map((x) => x.slug));
  });

  it('tolera erro de digitação em termos longos', () => {
    const certo = searchDemo(DEMO_BUSINESSES, { q: 'farmacia' }).map((x) => x.slug);
    expect(searchDemo(DEMO_BUSINESSES, { q: 'farmcia' }).map((x) => x.slug)).toEqual(certo);
    expect(searchDemo(DEMO_BUSINESSES, { q: 'framacia' }).map((x) => x.slug)).toEqual(certo);
  });

  it('usa sinônimos da categoria ("remédio" não existe, "drogaria" sim)', () => {
    expect(searchDemo(DEMO_BUSINESSES, { q: 'drogaria' }).length).toBeGreaterThan(0);
    expect(
      searchDemo(DEMO_BUSINESSES, { q: 'dentista' }).every(
        (b) => b.categorySlug === 'farmacias-e-saude',
      ),
    ).toBe(true);
  });

  it('todas as palavras precisam casar (E) e consulta sem sentido não devolve nada', () => {
    expect(searchDemo(DEMO_BUSINESSES, { q: 'padaria hotel' })).toHaveLength(0);
    expect(searchDemo(DEMO_BUSINESSES, { q: 'xyzqwk' })).toHaveLength(0);
  });

  it('filtra por categoria e bairro, combinados', () => {
    const cat = searchDemo(DEMO_BUSINESSES, { categoria: 'beleza' });
    expect(cat.length).toBeGreaterThan(0);
    expect(cat.every((b) => b.categorySlug === 'beleza')).toBe(true);
    const bairro = neighborhoodsOf(DEMO_BUSINESSES)[0]!;
    const both = searchDemo(DEMO_BUSINESSES, { categoria: 'beleza', bairro });
    expect(both.every((b) => b.address?.neighborhood === bairro)).toBe(true);
  });

  it('nome com prefixo vem antes de casamento só por categoria', () => {
    const r = searchDemo(DEMO_BUSINESSES, { q: 'pousada' });
    expect(r[0]?.name.toLowerCase()).toContain('pousada');
  });
});

describe('flags e estados', () => {
  it('protótipo só liga fora de produção', () => {
    expect(isPrototypeEnabled({ MC_PROTOTYPE: '1' })).toBe(true);
    expect(isPrototypeEnabled({ MC_PROTOTYPE: '1', MC_ENV: 'staging' })).toBe(true);
    expect(isPrototypeEnabled({ MC_PROTOTYPE: '1', MC_ENV: 'production' })).toBe(false);
    expect(isPrototypeEnabled({})).toBe(false);
    expect(isPrototypeEnabled({ MC_PROTOTYPE: '0' })).toBe(false);
  });

  it('interpreta o estado da tela', () => {
    expect(parseScreenState('erro')).toBe('erro');
    expect(parseScreenState(['vazio', 'x'])).toBe('vazio');
    expect(parseScreenState('qualquer')).toBe('ok');
    expect(parseScreenState(undefined)).toBe('ok');
  });
});
