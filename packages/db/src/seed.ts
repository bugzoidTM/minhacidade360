/** Seeds idempotentes: taxonomia do piloto e cidades (Teixeira de Freitas + cidade fictícia de teste). */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PILOT_CATEGORIES } from '@mc360/domain';
import type { SqlExecutor } from './types';

export type AppEnv = 'local' | 'test' | 'staging' | 'production';

export const TEIXEIRA_DE_FREITAS = {
  ibgeCode: '2931350',
  uf: 'BA',
  slug: 'teixeira-de-freitas',
  name: 'Teixeira de Freitas',
  timezone: 'America/Bahia',
} as const;

export const TEST_CITY = {
  ibgeCode: '9999996',
  uf: 'ZZ',
  slug: 'cidade-teste',
  name: 'Cidade Teste (fictícia)',
  timezone: 'America/Sao_Paulo',
  // Quadradinho em 0°,0° (golfo da Guiné): nenhuma cidade real, impossível confundir com dado real.
  boundary: {
    type: 'Polygon',
    coordinates: [
      [
        [-0.05, -0.05],
        [0.05, -0.05],
        [0.05, 0.05],
        [-0.05, 0.05],
        [-0.05, -0.05],
      ],
    ],
  },
} as const;

interface IbgeFeatureCollection {
  features: {
    geometry: { type: 'Polygon' | 'MultiPolygon'; coordinates: unknown };
    properties: { codarea: string };
  }[];
}

/** Limite oficial do IBGE (malha municipal, qualidade máxima) versionado em data/ibge/. */
export function loadTeixeiraBoundary(): { type: string; coordinates: unknown } {
  // MC_DATA_DIR: pasta que contém ibge/ (imagem Docker); sem ela, usa data/ do repositório.
  const path = process.env.MC_DATA_DIR
    ? join(process.env.MC_DATA_DIR, 'ibge', 'malha-2931350-maxima.geojson')
    : fileURLToPath(new URL('../../../data/ibge/malha-2931350-maxima.geojson', import.meta.url));
  const collection = JSON.parse(readFileSync(path, 'utf8')) as IbgeFeatureCollection;
  const feature = collection.features[0];
  if (!feature || feature.properties.codarea !== TEIXEIRA_DE_FREITAS.ibgeCode) {
    throw new Error('Malha do IBGE inesperada: esperado o município 2931350.');
  }
  return feature.geometry;
}

export async function seedCategories(db: SqlExecutor): Promise<void> {
  await db.transaction(async (tx) => {
    let order = 0;
    for (const category of PILOT_CATEGORIES) {
      order += 10;
      const { rows } = await tx.query<{ id: string }>(
        `INSERT INTO mc.categories (slug, name, search_terms, sort_order)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (slug) DO UPDATE
           SET name = EXCLUDED.name, search_terms = EXCLUDED.search_terms, sort_order = EXCLUDED.sort_order
         RETURNING id`,
        [category.slug, category.name, category.searchTerms, order],
      );
      const id = (rows[0] as { id: string }).id;
      await tx.query('DELETE FROM mc.category_cnae WHERE category_id = $1', [id]);
      for (const prefix of category.cnaePrefixes) {
        await tx.query('INSERT INTO mc.category_cnae (category_id, cnae_prefix) VALUES ($1, $2)', [
          id,
          prefix,
        ]);
      }
    }
  });
}

export interface SeedCitiesOptions {
  env: AppEnv;
  includeTestCity?: boolean;
}

export async function seedCities(db: SqlExecutor, options: SeedCitiesOptions): Promise<void> {
  if (options.includeTestCity && options.env === 'production') {
    throw new Error('A cidade fictícia de teste nunca é criada em produção.');
  }
  const boundary = JSON.stringify(loadTeixeiraBoundary());
  await db.query(
    `INSERT INTO mc.cities (ibge_code, uf, slug, name, timezone, boundary, status, is_test, config)
     VALUES ($1, $2, $3, $4, $5, ST_Multi(ST_SetSRID(ST_GeomFromGeoJSON($6), 4326)), 'preparacao', false, $7::jsonb)
     ON CONFLICT (ibge_code) DO UPDATE
       SET name = EXCLUDED.name, timezone = EXCLUDED.timezone, boundary = EXCLUDED.boundary,
           config = mc.cities.config || EXCLUDED.config`,
    [
      TEIXEIRA_DE_FREITAS.ibgeCode,
      TEIXEIRA_DE_FREITAS.uf,
      TEIXEIRA_DE_FREITAS.slug,
      TEIXEIRA_DE_FREITAS.name,
      TEIXEIRA_DE_FREITAS.timezone,
      boundary,
      JSON.stringify({
        ibge: {
          microrregiao: 'Porto Seguro',
          mesorregiao: 'Sul Baiano',
          regiao_imediata: 'Teixeira de Freitas',
        },
        boundary_source:
          'IBGE API de malhas v3, qualidade=maxima (data/ibge, coletado em 2026-11-28)',
        // Código do município na tabela da Receita Federal (≠ IBGE). Preencher na 1ª carga real.
        rfb_municipality_code: null,
      }),
    ],
  );

  if (options.includeTestCity) {
    await db.query(
      `INSERT INTO mc.cities (ibge_code, uf, slug, name, timezone, boundary, status, is_test, config)
       VALUES ($1, $2, $3, $4, $5, ST_Multi(ST_SetSRID(ST_GeomFromGeoJSON($6), 4326)), 'teste', true,
               '{"aviso":"cidade fictícia de teste: nunca publicar"}'::jsonb)
       ON CONFLICT (ibge_code) DO NOTHING`,
      [
        TEST_CITY.ibgeCode,
        TEST_CITY.uf,
        TEST_CITY.slug,
        TEST_CITY.name,
        TEST_CITY.timezone,
        JSON.stringify(TEST_CITY.boundary),
      ],
    );
  }
}

export async function seedAll(db: SqlExecutor, options: SeedCitiesOptions): Promise<void> {
  await seedCategories(db);
  await seedCities(db, options);
}
