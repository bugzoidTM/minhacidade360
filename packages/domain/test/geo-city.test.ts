import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  bboxOfArea,
  canShowPin,
  cityInvariantProblems,
  createRng,
  haversineMeters,
  isPublicCity,
  isUf,
  isValidIbgeMunicipalityCode,
  isValidLonLat,
  pointInArea,
  pointInPolygon,
  routes,
  ufFromIbgeCode,
  type AreaGeometry,
} from '../src';

const geojson = JSON.parse(
  readFileSync(new URL('../../../data/ibge/malha-2931350-maxima.geojson', import.meta.url), 'utf8'),
) as { features: { geometry: AreaGeometry; properties: { codarea: string } }[] };
const feature = geojson.features[0]!;

describe('limite municipal oficial (IBGE 2931350)', () => {
  it('é o município certo e é um polígono', () => {
    expect(feature.properties.codarea).toBe('2931350');
    expect(['Polygon', 'MultiPolygon']).toContain(feature.geometry.type);
  });

  it('contém o centro de Teixeira de Freitas e exclui cidades vizinhas', () => {
    expect(pointInArea([-39.742, -17.535], feature.geometry)).toBe(true); // centro urbano (aprox.)
    expect(pointInArea([-39.268, -16.449], feature.geometry)).toBe(false); // Itabuna
    expect(pointInArea([-38.5, -12.97], feature.geometry)).toBe(false); // Salvador
  });

  it('tem bbox plausível e dentro da Bahia', () => {
    const [minLon, minLat, maxLon, maxLat] = bboxOfArea(feature.geometry);
    expect(minLon).toBeLessThan(-39.7);
    expect(maxLon).toBeGreaterThan(-39.7);
    expect(minLat).toBeLessThan(-17.5);
    expect(maxLat).toBeGreaterThan(-17.5);
    expect(maxLon - minLon).toBeLessThan(1);
  });
});

describe('geometria', () => {
  const square: [number, number][] = [
    [0, 0],
    [10, 0],
    [10, 10],
    [0, 10],
    [0, 0],
  ];
  const hole: [number, number][] = [
    [4, 4],
    [6, 4],
    [6, 6],
    [4, 6],
    [4, 4],
  ];

  it('respeita buracos no polígono', () => {
    expect(pointInPolygon([2, 2], [square, hole])).toBe(true);
    expect(pointInPolygon([5, 5], [square, hole])).toBe(false);
    expect(pointInPolygon([11, 5], [square])).toBe(false);
  });

  it('valida lon/lat e mede distância', () => {
    expect(isValidLonLat(-39.7, -17.5)).toBe(true);
    expect(isValidLonLat(-200, 0)).toBe(false);
    expect(isValidLonLat(Number.NaN, 0)).toBe(false);
    const d = haversineMeters([0, 0], [0, 1]);
    expect(d).toBeGreaterThan(111_000);
    expect(d).toBeLessThan(111_400);
  });

  it('só mostra pin para coordenada exata ou aproximada', () => {
    expect(canShowPin('exata')).toBe(true);
    expect(canShowPin('aproximada')).toBe(true);
    expect(canShowPin('bairro')).toBe(false);
    expect(canShowPin('cidade')).toBe(false);
    expect(canShowPin('desconhecida')).toBe(false);
  });

  it('gera sequência pseudoaleatória reproduzível', () => {
    const a = createRng(42);
    const b = createRng(42);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
    expect(createRng(1)()).not.toBe(createRng(2)());
  });
});

describe('cidade', () => {
  it('valida código IBGE com dígito verificador', () => {
    expect(isValidIbgeMunicipalityCode('2931350')).toBe(true); // Teixeira de Freitas
    expect(isValidIbgeMunicipalityCode('2927408')).toBe(true); // Salvador
    expect(isValidIbgeMunicipalityCode('2931351')).toBe(false);
    expect(isValidIbgeMunicipalityCode('293135')).toBe(false);
    expect(isValidIbgeMunicipalityCode('abcdefg')).toBe(false);
  });

  it('identifica a UF pelo prefixo e valida siglas', () => {
    expect(ufFromIbgeCode('2931350')).toBe('BA');
    expect(ufFromIbgeCode('9999996')).toBeNull();
    expect(isUf('BA')).toBe(true);
    expect(isUf('XX')).toBe(false);
  });

  it('cidade de teste usa prefixo 99, status "teste" e nunca é pública', () => {
    expect(
      cityInvariantProblems({ ibgeCode: '2931350', status: 'preparacao', isTest: false }),
    ).toEqual([]);
    expect(cityInvariantProblems({ ibgeCode: '9999996', status: 'teste', isTest: true })).toEqual(
      [],
    );
    expect(
      cityInvariantProblems({ ibgeCode: '9999996', status: 'publica', isTest: true }).length,
    ).toBeGreaterThan(0);
    expect(
      cityInvariantProblems({ ibgeCode: '2931350', status: 'teste', isTest: false }).length,
    ).toBeGreaterThan(0);
    expect(
      cityInvariantProblems({ ibgeCode: '2931350', status: 'publica', isTest: true }).length,
    ).toBeGreaterThan(0);
    expect(isPublicCity('publica')).toBe(true);
    expect(isPublicCity('preparacao')).toBe(false);
    expect(isPublicCity('teste')).toBe(false);
  });

  it('monta as rotas do PRD (seção 2.2)', () => {
    const c = { uf: 'BA', slug: 'teixeira-de-freitas' } as const;
    expect(routes.city(c)).toBe('/ba/teixeira-de-freitas');
    expect(routes.category(c, 'farmacias')).toBe('/ba/teixeira-de-freitas/categorias/farmacias');
    expect(routes.business(c, 'padaria-modelo')).toBe(
      '/ba/teixeira-de-freitas/empresas/padaria-modelo',
    );
    expect(routes.search(c, 'pão quente')).toBe(
      '/ba/teixeira-de-freitas/busca?q=p%C3%A3o%20quente',
    );
  });
});
