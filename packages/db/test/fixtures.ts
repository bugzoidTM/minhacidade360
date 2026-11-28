/**
 * Mundo de teste: 3 cidades (Teixeira de Freitas em preparação, uma vizinha PÚBLICA e a fictícia de
 * teste), usuários de todos os papéis e empresas em vários estados. Tudo sintético.
 */
import { computeCnpjCheckDigits } from '@mc360/domain';
import { runInSession, seedAll, seedCategories, type SqlExecutor } from '../src';

export interface World {
  cities: { tdf: string; neighbor: string; test: string };
  categories: { alimentacao: string; farmacias: string };
  users: Record<
    | 'admin'
    | 'modTdf'
    | 'modNeighbor'
    | 'regionalTdf'
    | 'finance'
    | 'agent'
    | 'ownerA1'
    | 'ownerA2'
    | 'collabA1'
    | 'consumer'
    | 'suspendedMod',
    string
  >;
  biz: { A1: string; A2: string; N1: string; N2: string; T1: string };
}

/** CNPJ alfanumérico sintético (prefixo ZZTEST): válido no DV, impossível de confundir com real. */
export function syntheticCnpj(n: number): string {
  const base = `ZZTEST${String(n).padStart(6, '0')}`;
  return `${base}${computeCnpjCheckDigits(base)}`;
}

const NEIGHBOR_SQUARE = {
  type: 'Polygon',
  coordinates: [
    [
      [-39.6, -17.1],
      [-39.4, -17.1],
      [-39.4, -16.9],
      [-39.6, -16.9],
      [-39.6, -17.1],
    ],
  ],
};

async function one<T>(db: SqlExecutor, sql: string, params: unknown[]): Promise<T> {
  const { rows } = await db.query<{ id: T }>(sql, params);
  return (rows[0] as { id: T }).id;
}

export async function buildWorld(db: SqlExecutor): Promise<World> {
  await seedAll(db, { env: 'test', includeTestCity: true });

  const city = async (ibge: string) =>
    one<string>(db, 'SELECT id FROM mc.cities WHERE ibge_code = $1', [ibge]);
  const tdf = await city('2931350');
  const test = await city('9999996');
  const neighbor = await one<string>(
    db,
    `INSERT INTO mc.cities (ibge_code, uf, slug, name, timezone, boundary, status)
     VALUES ('2916500', 'BA', 'itamaraju', 'Itamaraju (cidade vizinha de teste)', 'America/Bahia',
             ST_Multi(ST_SetSRID(ST_GeomFromGeoJSON($1), 4326)), 'publica')
     RETURNING id`,
    [JSON.stringify(NEIGHBOR_SQUARE)],
  );

  const cat = async (slug: string) =>
    one<string>(db, 'SELECT id FROM mc.categories WHERE slug = $1', [slug]);
  const categories = {
    alimentacao: await cat('alimentacao'),
    farmacias: await cat('farmacias-e-saude'),
  };

  let seq = 0;
  const user = (key: string, kind: 'humano' | 'servico' = 'humano') =>
    one<string>(
      db,
      `INSERT INTO mc.users (email, display_name, kind) VALUES ($1, $2, $3::mc.user_kind) RETURNING id`,
      [`${key}@exemplo.invalid`, key, kind],
    );
  const users = {
    admin: await user('admin'),
    modTdf: await user('mod-tdf'),
    modNeighbor: await user('mod-neighbor'),
    regionalTdf: await user('regional-tdf'),
    finance: await user('finance'),
    agent: await user('agent', 'servico'),
    ownerA1: await user('owner-a1'),
    ownerA2: await user('owner-a2'),
    collabA1: await user('collab-a1'),
    consumer: await user('consumer'),
    suspendedMod: await user('suspended-mod'),
  };

  const business = (cityId: string, name: string, slug: string, status = 'importado') =>
    one<string>(
      db,
      `INSERT INTO mc.businesses (city_id, cnpj, name, slug, status, source)
       VALUES ($1, $2, $3, $4, $5::mc.business_status, 'sintetico') RETURNING id`,
      [cityId, syntheticCnpj(++seq), name, slug, status],
    );
  const A1 = await business(tdf, 'Padaria Modelo A1 (fictícia)', 'padaria-modelo-a1');
  const A2 = await business(
    tdf,
    'Farmácia Modelo A2 (fictícia)',
    'farmacia-modelo-a2',
    'em_revisao',
  );
  const N1 = await business(
    neighbor,
    'Mercado Modelo N1 (fictício)',
    'mercado-modelo-n1',
    'em_revisao',
  );
  const N2 = await business(neighbor, 'Oficina Modelo N2 (fictícia)', 'oficina-modelo-n2');
  const T1 = await business(test, 'Loja da Cidade Teste T1 (fictícia)', 'loja-t1');

  for (const [b, c, cityId] of [
    [A1, categories.alimentacao, tdf],
    [A2, categories.farmacias, tdf],
    [N1, categories.alimentacao, neighbor],
    [N2, categories.alimentacao, neighbor],
    [T1, categories.alimentacao, test],
  ] as const) {
    await db.query(
      'INSERT INTO mc.business_categories (business_id, city_id, category_id, is_primary) VALUES ($1, $2, $3, true)',
      [b, cityId, c],
    );
  }

  // N1 vira público (cidade pública + categoria): contato público, contato privado e localização pública.
  await db.query(`UPDATE mc.businesses SET status = 'publicado' WHERE id = $1`, [N1]);
  await db.query(
    `INSERT INTO mc.business_locations (business_id, city_id, street, geog, precision, source, visibility)
     VALUES ($1, $2, 'Rua Exemplo, 100', ST_SetSRID(ST_MakePoint(-39.5, -17.0), 4326)::geography,
             'exata', 'sintetico', 'publica')`,
    [N1, neighbor],
  );
  await db.query(
    `INSERT INTO mc.business_contacts (business_id, city_id, channel, value, visibility, source) VALUES
       ($1, $2, 'telefone', '7300000001', 'publica', 'sintetico'),
       ($1, $2, 'email', 'privado@exemplo.invalid', 'privada', 'sintetico')`,
    [N1, neighbor],
  );
  await db.query(
    `INSERT INTO mc.business_hours (business_id, city_id, weekday, opens, closes, source)
     VALUES ($1, $2, 1, '08:00', '18:00', 'sintetico')`,
    [N1, neighbor],
  );
  await db.query(
    `INSERT INTO mc.business_contacts (business_id, city_id, channel, value, visibility, source)
     VALUES ($1, $2, 'telefone', '7300000002', 'privada', 'sintetico')`,
    [A1, tdf],
  );

  const member = (
    userId: string,
    role: string,
    cityId: string | null,
    businessId: string | null = null,
    permissions: string[] = [],
    status = 'ativo',
  ) =>
    db.query(
      `INSERT INTO mc.memberships (user_id, role, city_id, business_id, permissions, status)
       VALUES ($1, $2::mc.membership_role, $3, $4, $5::text[], $6::mc.membership_status)`,
      [userId, role, cityId, businessId, permissions, status],
    );
  await member(users.admin, 'administrador', null);
  await member(users.modTdf, 'moderador', tdf);
  await member(users.modNeighbor, 'moderador', neighbor);
  await member(users.regionalTdf, 'operador_regional', tdf);
  await member(users.finance, 'financeiro', null);
  await member(users.agent, 'agente', null, null, ['import.run']);
  await member(users.ownerA1, 'proprietario', tdf, A1);
  await member(users.ownerA2, 'proprietario', tdf, A2);
  await member(users.collabA1, 'colaborador_empresa', tdf, A1, ['metrics.read_own']);
  await member(users.suspendedMod, 'moderador', tdf, null, [], 'suspenso');

  return {
    cities: { tdf, neighbor, test },
    categories,
    users,
    biz: { A1, A2, N1, N2, T1 },
  };
}

/** Executa como DONO do esquema dentro de uma transação que sempre desfaz (para cenários destrutivos). */
export function inRollback<T>(db: SqlExecutor, fn: (tx: SqlExecutor) => Promise<T>): Promise<T> {
  return runInSession(db, { role: null }, fn);
}

export { seedCategories };
