import {
  BusinessListResponse,
  BusinessProfile,
  CityBoundaryResponse,
  CategoryListResponse,
  MapPinsResponse,
  CityListResponse,
  PublicCity,
  SitemapResponse,
} from '@mc360/contracts';
import { seedAll } from '@mc360/db';
import { createTestDb, type TestDb } from '@mc360/db/testing';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app';

let t: TestDb;
let app: FastifyInstance;
let cityId: string;
let otherCityId: string;

const BOX = (half: number) =>
  `MULTIPOLYGON(((${-half} ${-half}, ${half} ${-half}, ${half} ${half}, ${-half} ${half}, ${-half} ${-half})))`;

async function addCity(ibge: string, slug: string, status: string, half = 0.5) {
  const r = await t.db.query<{ id: string }>(
    `INSERT INTO mc.cities (ibge_code, uf, slug, name, boundary, status, is_test)
     VALUES ($1, 'XX', $2, $3, ST_GeomFromText($4, 4326), $5::mc.city_status, false) RETURNING id`,
    [ibge, slug, `Cidade ${slug}`, BOX(half), status],
  );
  return r.rows[0]!.id;
}

interface Fixture {
  name: string;
  slug: string;
  category: string;
  status?: string;
  claim?: string;
  city?: string;
  cnpj?: string;
  location?: {
    lng: number;
    lat: number;
    precision: string;
    visibility: string;
    neighborhood: string;
  };
  contacts?: [string, string, string][];
  hours?: [number, string, string][];
}

async function addBusiness(f: Fixture): Promise<string> {
  const city = f.city ?? cityId;
  const target = f.status ?? 'publicado';
  // nasce "importado" (a guarda de publicação exige categoria) e é promovida pelas transições válidas
  const b = await t.db.query<{ id: string }>(
    `INSERT INTO mc.businesses (city_id, cnpj, name, slug, description, status, claim_status, source)
     VALUES ($1, $2, $3, $4, 'Descrição pública.', 'importado', $5::mc.claim_status, 'sintetico') RETURNING id`,
    [city, f.cnpj ?? null, f.name, f.slug, f.claim ?? 'nao_reivindicado'],
  );
  const id = b.rows[0]!.id;
  await t.db.query(
    `INSERT INTO mc.business_categories (business_id, city_id, category_id, is_primary)
     SELECT $1, $2, id, true FROM mc.categories WHERE slug = $3`,
    [id, city, f.category],
  );
  if (f.location) {
    await t.db.query(
      `INSERT INTO mc.business_locations (business_id, city_id, street, number, neighborhood, postal_code, geog, precision, source, visibility)
       VALUES ($1, $2, 'Rua das Flores', '10', $3, '45990000',
               ST_SetSRID(ST_MakePoint($4, $5), 4326)::geography, $6::mc.location_precision, 'sintetico', $7::mc.visibility)`,
      [
        id,
        city,
        f.location.neighborhood,
        f.location.lng,
        f.location.lat,
        f.location.precision,
        f.location.visibility,
      ],
    );
  }
  for (const [channel, value, visibility] of f.contacts ?? []) {
    await t.db.query(
      `INSERT INTO mc.business_contacts (business_id, city_id, channel, value, visibility, source)
       VALUES ($1, $2, $3::mc.contact_channel, $4, $5::mc.visibility, 'sintetico')`,
      [id, city, channel, value, visibility],
    );
  }
  for (const [weekday, opens, closes] of f.hours ?? []) {
    await t.db.query(
      `INSERT INTO mc.business_hours (business_id, city_id, weekday, opens, closes, source)
       VALUES ($1, $2, $3, $4::time, $5::time, 'sintetico')`,
      [id, city, weekday, opens, closes],
    );
  }
  const path: Record<string, string[]> = {
    importado: [],
    publicado: ['em_revisao', 'publicado'],
    suspenso: ['em_revisao', 'publicado', 'suspenso'],
  };
  for (const step of path[target] ?? []) {
    await t.db.query(`UPDATE mc.businesses SET status = $2::mc.business_status WHERE id = $1`, [
      id,
      step,
    ]);
  }
  return id;
}

const get = async (url: string) => {
  const res = await app.inject(url);
  return {
    status: res.statusCode,
    body: res.json() as unknown,
    headers: res.headers,
    text: res.body,
  };
};
const names = (body: unknown) => (body as { items: { name: string }[] }).items.map((i) => i.name);

beforeAll(async () => {
  t = await createTestDb();
  await seedAll(t.db, { env: 'test', includeTestCity: true });
  cityId = await addCity('8800001', 'cidade-publica', 'publica');
  otherCityId = await addCity('8800002', 'outra-cidade', 'publica');
  await addCity('8800003', 'cidade-em-preparo', 'preparacao');

  await addBusiness({
    name: 'Padaria Estrela do Sul',
    slug: 'padaria-estrela-do-sul',
    category: 'alimentacao',
    claim: 'verificado',
    cnpj: 'ZZ0000010001AA'.slice(0, 14),
    location: {
      lng: 0.01,
      lat: 0.01,
      precision: 'exata',
      visibility: 'publica',
      neighborhood: 'Centro',
    },
    contacts: [
      ['telefone', '(73) 3000-0001', 'publica'],
      ['whatsapp', '73 99999-0000', 'privada'],
    ],
    hours: [
      [1, '07:00', '19:00'],
      [2, '07:00', '19:00'],
    ],
  });
  await addBusiness({
    name: 'Padaria Pão Quente',
    slug: 'padaria-pao-quente',
    category: 'alimentacao',
    claim: 'reivindicacao_pendente',
    location: {
      lng: 0.02,
      lat: 0.02,
      precision: 'aproximada',
      visibility: 'publica',
      neighborhood: 'Jardim',
    },
  });
  await addBusiness({
    name: 'Auto Mecânica do Zé',
    slug: 'auto-mecanica-do-ze',
    category: 'oficinas-e-autopecas',
    location: {
      lng: 0.03,
      lat: 0.03,
      precision: 'bairro',
      visibility: 'publica',
      neighborhood: 'Centro',
    },
  });
  await addBusiness({
    name: 'Farmácia Saúde Total',
    slug: 'farmacia-saude-total',
    category: 'farmacias-e-saude',
    location: {
      lng: 0.04,
      lat: 0.04,
      precision: 'exata',
      visibility: 'privada',
      neighborhood: 'Centro',
    },
    contacts: [['telefone', '(73) 3000-0004', 'privada']],
  });
  await addBusiness({
    name: 'Mercado Central',
    slug: 'mercado-central',
    category: 'supermercados',
  });
  // nunca podem aparecer:
  await addBusiness({
    name: 'Padaria Fantasma',
    slug: 'padaria-fantasma',
    category: 'alimentacao',
    status: 'importado',
    location: {
      lng: 0.05,
      lat: 0.05,
      precision: 'exata',
      visibility: 'publica',
      neighborhood: 'Centro',
    },
  });
  await addBusiness({
    name: 'Padaria Suspensa',
    slug: 'padaria-suspensa',
    category: 'alimentacao',
    status: 'suspenso',
  });
  await addBusiness({
    name: 'Padaria da Outra Cidade',
    slug: 'padaria-da-outra-cidade',
    category: 'alimentacao',
    city: otherCityId,
  });

  app = await buildApp({ db: t.db, version: 'teste', logLevel: 'silent' });
}, 180_000);
afterAll(async () => {
  await app.close();
  await t.close();
});

describe('cidade e categorias', () => {
  it('cidade pública: devolve nome e limite; cidade em preparação e cidade de teste NÃO existem para o visitante', async () => {
    const ok = await get('/v1/cities/cidade-publica');
    expect(ok.status).toBe(200);
    const city = PublicCity.parse(ok.body);
    expect(city.bbox).toEqual([-0.5, -0.5, 0.5, 0.5]);
    expect((await get('/v1/cities/cidade-em-preparo')).status).toBe(404);
    expect((await get('/v1/cities/cidade-teste')).status).toBe(404);
    expect((await get('/v1/cities/inexistente')).status).toBe(404);
    expect((await get('/v1/cities/Ab..%2f')).status).toBe(404);
  });

  it('categorias: só com empresas publicadas da cidade, com contagem', async () => {
    const res = await get('/v1/cities/cidade-publica/categories');
    const list = CategoryListResponse.parse(res.body);
    const bySlug = Object.fromEntries(list.items.map((i) => [i.slug, i.count]));
    expect(bySlug).toEqual({
      alimentacao: 2,
      'farmacias-e-saude': 1,
      'oficinas-e-autopecas': 1,
      supermercados: 1,
    });
  });
});

describe('lista e busca (F1-02)', () => {
  it('sem consulta: só publicadas da cidade, em ordem alfabética, e o contrato é respeitado', async () => {
    const res = await get('/v1/cities/cidade-publica/businesses');
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toMatch(/max-age=\d+/);
    const list = BusinessListResponse.parse(res.body);
    expect(list.items.map((i) => i.name)).toEqual([
      'Auto Mecânica do Zé',
      'Farmácia Saúde Total',
      'Mercado Central',
      'Padaria Estrela do Sul',
      'Padaria Pão Quente',
    ]);
    expect(list.nextCursor).toBeNull();
  });

  it('busca por texto ignora acento e caixa, e tolera erro de digitação', async () => {
    for (const q of ['padaria', 'PADARIA', 'padária', 'padria', 'padaira']) {
      const res = await get(`/v1/cities/cidade-publica/businesses?q=${encodeURIComponent(q)}`);
      expect(names(res.body).slice(0, 2).sort(), q).toEqual([
        'Padaria Estrela do Sul',
        'Padaria Pão Quente',
      ]);
      expect(names(res.body)).not.toContain('Padaria Fantasma');
      expect(names(res.body)).not.toContain('Padaria Suspensa');
      expect(names(res.body)).not.toContain('Padaria da Outra Cidade');
    }
    const mec = await get(
      `/v1/cities/cidade-publica/businesses?q=${encodeURIComponent('mecanico')}`,
    );
    expect(names(mec.body)[0]).toBe('Auto Mecânica do Zé');
  });

  it('busca por categoria (termo do cadastro de categorias) e filtro por categoria', async () => {
    const byTerm = await get(
      `/v1/cities/cidade-publica/businesses?q=${encodeURIComponent('drogaria')}`,
    );
    expect(names(byTerm.body)[0]).toBe('Farmácia Saúde Total');
    const byFilter = await get('/v1/cities/cidade-publica/businesses?category=alimentacao');
    expect(names(byFilter.body)).toEqual(['Padaria Estrela do Sul', 'Padaria Pão Quente']);
  });

  it('filtro por bairro só enxerga endereços PÚBLICOS', async () => {
    const res = await get('/v1/cities/cidade-publica/businesses?neighborhood=centro');
    // Farmácia está no Centro mas o endereço é privado; Fantasma não é publicada
    expect(names(res.body).sort()).toEqual(['Auto Mecânica do Zé', 'Padaria Estrela do Sul']);
  });

  it('termos de atividade do CNAE (0024) acham o tipo de negócio dentro da categoria; só de publicada', async () => {
    await t.db.query(
      `UPDATE mc.businesses SET activity_terms = 'padaria confeitaria pães bolos' WHERE name IN ('Padaria Pão Quente', 'Padaria Fantasma')`,
    );
    // Mesma categoria, sem termos: "confeitaria" só acha a padaria que declara a atividade.
    const res = await get(
      `/v1/cities/cidade-publica/businesses?q=${encodeURIComponent('confeitaria')}`,
    );
    expect(names(res.body)).toEqual(['Padaria Pão Quente']);
    const bolos = await get(`/v1/cities/cidade-publica/businesses?q=bolos`);
    expect(names(bolos.body)).toEqual(['Padaria Pão Quente']);
    // Palavra só parecida não casa pelos termos ("banco" x "banho"): medição das 50 consultas, 01/12/2026.
    await t.db.query(
      `UPDATE mc.businesses SET activity_terms = 'cama mesa e banho' WHERE name = 'Mercado Central'`,
    );
    expect(names((await get(`/v1/cities/cidade-publica/businesses?q=banco`)).body)).toEqual([]);
    await t.db.query(`UPDATE mc.businesses SET activity_terms = NULL`);
  });

  it('consulta sem resultado: lista vazia (não erro)', async () => {
    const res = await get('/v1/cities/cidade-publica/businesses?q=xyzxyzxyz');
    expect(res.status).toBe(200);
    expect(names(res.body)).toEqual([]);
  });

  it('paginação por cursor: sem repetir nem perder resultados', async () => {
    const seen: string[] = [];
    let cursor: string | null = null;
    for (let guard = 0; guard < 10; guard++) {
      const url: string = `/v1/cities/cidade-publica/businesses?limit=2${cursor ? `&cursor=${cursor}` : ''}`;
      const page = BusinessListResponse.parse((await get(url)).body);
      seen.push(...page.items.map((i) => i.name));
      cursor = page.nextCursor;
      if (!cursor) break;
    }
    expect(seen).toHaveLength(5);
    expect(new Set(seen).size).toBe(5);
    // também com consulta (ordem por relevância)
    const first = BusinessListResponse.parse(
      (await get('/v1/cities/cidade-publica/businesses?q=padaria&limit=1')).body,
    );
    expect(first.items).toHaveLength(1);
    expect(first.nextCursor).not.toBeNull();
    const second = BusinessListResponse.parse(
      (
        await get(
          `/v1/cities/cidade-publica/businesses?q=padaria&limit=1&cursor=${first.nextCursor}`,
        )
      ).body,
    );
    expect(second.items[0]!.name).not.toBe(first.items[0]!.name);
  });

  it('o resumo público mostra bairro/pin só quando o endereço é público e a precisão permite', async () => {
    const list = BusinessListResponse.parse(
      (await get('/v1/cities/cidade-publica/businesses')).body,
    );
    const by = Object.fromEntries(list.items.map((i) => [i.slug, i]));
    expect(by['padaria-estrela-do-sul']).toMatchObject({
      neighborhood: 'Centro',
      location: { precision: 'exata' },
      claim: 'verificado',
    });
    expect(by['padaria-pao-quente']).toMatchObject({
      location: { precision: 'aproximada' },
      claim: 'nao_reivindicado', // "pendente" não vira selo
    });
    expect(by['auto-mecanica-do-ze']!.location).toBeNull(); // precisão "bairro": só lista
    expect(by['auto-mecanica-do-ze']!.neighborhood).toBe('Centro');
    expect(by['farmacia-saude-total']).toMatchObject({ neighborhood: null, location: null }); // privado
    expect(by['mercado-central']).toMatchObject({ neighborhood: null, location: null });
  });

  it('parâmetros inválidos => 400 sem detalhe interno; tentativa de SQL injection é inofensiva', async () => {
    for (const bad of [
      'limit=0',
      'limit=500',
      'limit=abc',
      'cursor=lixo',
      'category=Inválida!',
      `q=${'a'.repeat(200)}`,
    ]) {
      const res = await get(`/v1/cities/cidade-publica/businesses?${bad}`);
      expect(res.status, bad).toBe(400);
      expect(res.text).not.toMatch(/select|mc\.|pg_|stack/i);
    }
    const inj = await get(
      `/v1/cities/cidade-publica/businesses?q=${encodeURIComponent("' OR 1=1; DROP TABLE mc.businesses; --")}`,
    );
    expect(inj.status).toBe(200);
    expect(names(inj.body)).toEqual([]);
    expect(
      Number((await t.db.query<{ n: string }>('SELECT count(*) n FROM mc.businesses')).rows[0]!.n),
    ).toBe(8);
  });
});

describe('perfil público (F1-04)', () => {
  it('mostra só o que é público e identifica origem e atualização', async () => {
    const res = await get('/v1/cities/cidade-publica/businesses/padaria-estrela-do-sul');
    expect(res.status).toBe(200);
    const p = BusinessProfile.parse(res.body);
    expect(p.contacts).toEqual([{ channel: 'telefone', value: '(73) 3000-0001' }]); // WhatsApp privado fora
    expect(p.hours).toEqual([
      { weekday: 1, opens: '07:00', closes: '19:00' },
      { weekday: 2, opens: '07:00', closes: '19:00' },
    ]);
    expect(p.address).toMatchObject({
      street: 'Rua das Flores',
      neighborhood: 'Centro',
      postalCode: '45990000',
    });
    expect(p.source).toBe('sintetico');
    expect(Number.isNaN(Date.parse(p.updatedAt))).toBe(false);
    expect(p.categories).toEqual([{ slug: 'alimentacao', name: 'Alimentação' }]);
    expect(p.city).toMatchObject({ slug: 'cidade-publica' });
    // nada de CNPJ nem de contato privado em lugar nenhum da resposta
    expect(res.text).not.toMatch(/cnpj|99999-0000|ZZ000001/i);
  });

  it('endereço e contatos privados => ausentes; perfil de empresa sem nada público continua válido', async () => {
    const res = await get('/v1/cities/cidade-publica/businesses/farmacia-saude-total');
    const p = BusinessProfile.parse(res.body);
    expect(p.address).toBeNull();
    expect(p.contacts).toEqual([]);
    expect(p.location).toBeNull();
  });

  it('empresa não publicada, suspensa, de outra cidade ou inexistente => 404 idêntico', async () => {
    const bodies = new Set<string>();
    for (const slug of [
      'padaria-fantasma',
      'padaria-suspensa',
      'padaria-da-outra-cidade',
      'nao-existe',
    ]) {
      const res = await get(`/v1/cities/cidade-publica/businesses/${slug}`);
      expect(res.status, slug).toBe(404);
      bodies.add((res.body as { error: { code: string } }).error.code);
    }
    expect([...bodies]).toEqual(['not_found']); // não revela qual existe
  });
});

describe('pins do mapa (F1-03)', () => {
  const all = 'bbox=-0.5,-0.5,0.5,0.5';

  it('só empresas com endereço PÚBLICO e precisão exata/aproximada viram pin', async () => {
    const res = await get(`/v1/cities/cidade-publica/map/pins?${all}`);
    const pins = MapPinsResponse.parse(res.body);
    expect(pins.pins.map((p) => p.name).sort()).toEqual([
      'Padaria Estrela do Sul',
      'Padaria Pão Quente',
    ]);
    expect(pins.truncated).toBe(false);
    expect(res.text).not.toMatch(/Fantasma|Mecânica|Farmácia/);
  });

  it('carregamento por viewport: janela sem empresas => vazio; janela parcial => só as de dentro', async () => {
    const empty = MapPinsResponse.parse(
      (await get('/v1/cities/cidade-publica/map/pins?bbox=0.3,0.3,0.4,0.4')).body,
    );
    expect(empty.pins).toEqual([]);
    const partial = MapPinsResponse.parse(
      (await get('/v1/cities/cidade-publica/map/pins?bbox=0,0,0.015,0.015')).body,
    );
    expect(partial.pins.map((p) => p.slug)).toEqual(['padaria-estrela-do-sul']);
  });

  it('filtros do mapa acompanham a lista (categoria e texto) e o limite sinaliza truncamento', async () => {
    const cat = MapPinsResponse.parse(
      (await get(`/v1/cities/cidade-publica/map/pins?${all}&category=alimentacao`)).body,
    );
    expect(cat.pins).toHaveLength(2);
    const none = MapPinsResponse.parse(
      (await get(`/v1/cities/cidade-publica/map/pins?${all}&category=supermercados`)).body,
    );
    expect(none.pins).toHaveLength(0);
    const text = MapPinsResponse.parse(
      (await get(`/v1/cities/cidade-publica/map/pins?${all}&q=estrela`)).body,
    );
    expect(text.pins.map((p) => p.slug)).toEqual(['padaria-estrela-do-sul']);
    const limited = MapPinsResponse.parse(
      (await get(`/v1/cities/cidade-publica/map/pins?${all}&limit=1`)).body,
    );
    expect(limited.pins).toHaveLength(1);
    expect(limited.truncated).toBe(true);
  });

  it('área do tamanho do planeta ou fora da cidade: nunca 500 (recorte pelos limites da cidade)', async () => {
    // Antes: -180..180 devolvia vazio e ±90 dava erro 500 do PostGIS (envelope geography degenerado/inválido).
    for (const bbox of ['-180,-90,180,90', '-180,-85,180,85', '-179.9,-89.9,179.9,89.9']) {
      const res = await get(`/v1/cities/cidade-publica/map/pins?bbox=${bbox}`);
      expect(res.status, bbox).toBe(200);
      expect(MapPinsResponse.parse(res.body).pins, bbox).toHaveLength(2);
    }
    const fora = await get('/v1/cities/cidade-publica/map/pins?bbox=40,40,41,41');
    expect(fora.status).toBe(200);
    expect(MapPinsResponse.parse(fora.body).pins).toEqual([]);
  });

  it('bbox inválida => 400', async () => {
    for (const bbox of ['', '1,2,3', 'a,b,c,d', '0.5,0.5,-0.5,-0.5', '-200,0,0,1', '0,0,0,0']) {
      const res = await get(`/v1/cities/cidade-publica/map/pins?bbox=${bbox}`);
      expect(res.status, bbox).toBe(400);
    }
  });

  it('contorno do município (F1-03a): GeoJSON do limite oficial com atribuição; só cidade pública', async () => {
    const res = await get('/v1/cities/cidade-publica/boundary');
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('public, max-age=3600');
    const body = CityBoundaryResponse.parse(res.body);
    expect(body.attribution).toBe('Limite municipal: IBGE');
    expect(['Polygon', 'MultiPolygon']).toContain(body.geometry.type);
    expect(JSON.stringify(body.geometry.coordinates)).toContain('0.5');
    expect((await get('/v1/cities/cidade-em-preparo/boundary')).status).toBe(404);
    expect((await get('/v1/cities/cidade-teste/boundary')).status).toBe(404);
  });
});

describe('cidades e sitemap (F1-07a)', () => {
  it('lista só as cidades PÚBLICAS (nem preparação, nem teste)', async () => {
    const list = CityListResponse.parse((await get('/v1/cities')).body);
    expect(list.items.map((c) => c.slug).sort()).toEqual(['cidade-publica', 'outra-cidade']);
  });

  it('sitemap: só perfis publicados COM endereço ou contato público (nada de página fraca)', async () => {
    const res = await get('/v1/cities/cidade-publica/sitemap');
    const sm = SitemapResponse.parse(res.body);
    // Farmácia (endereço e contato privados) e Mercado (nada público) ficam de fora do índice
    expect(sm.items.map((i) => i.slug)).toEqual([
      'auto-mecanica-do-ze',
      'padaria-estrela-do-sul',
      'padaria-pao-quente',
    ]);
    expect(sm.nextCursor).toBeNull();
  });

  it('sitemap pagina por slug sem repetir nem perder', async () => {
    const first = SitemapResponse.parse(
      (await get('/v1/cities/cidade-publica/sitemap?limit=2')).body,
    );
    expect(first.items).toHaveLength(2);
    expect(first.nextCursor).toBe('padaria-estrela-do-sul');
    const second = SitemapResponse.parse(
      (await get(`/v1/cities/cidade-publica/sitemap?limit=2&cursor=${first.nextCursor}`)).body,
    );
    expect(second.items.map((i) => i.slug)).toEqual(['padaria-pao-quente']);
    expect(second.nextCursor).toBeNull();
    expect((await get('/v1/cities/cidade-publica/sitemap?limit=0')).status).toBe(400);
    expect((await get('/v1/cities/cidade-em-preparo/sitemap')).status).toBe(404);
  });
});
