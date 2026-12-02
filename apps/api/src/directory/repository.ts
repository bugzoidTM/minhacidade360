/**
 * Leitura pública do diretório. TODA consulta roda como o papel `mc_app` SEM usuário (visitante
 * anônimo) e SÓ lê as views `mc.v_public_*` (migração 0012), que carregam no próprio corpo a regra de
 * visibilidade pública (empresa `publicado` de cidade pública; endereço/contato marcado como público) e
 * não têm colunas privadas (CNPJ, proveniência, notas). Ler pelas tabelas, com RLS por linha, era ~50×
 * mais lento e impedia o índice de trigramas. O RLS segue valendo para todo acesso às tabelas.
 */
import type {
  BusinessProfile,
  BusinessSummary,
  CategoryListResponse,
  ClaimBadge,
  MapPinsResponse,
  CityBoundaryResponse,
  PublicCity,
  SourceLabel,
} from '@mc360/contracts';
import { runInSession, type SqlExecutor } from '@mc360/db';

/** Relevância mínima (0–1) para uma busca por texto devolver o resultado. Calibrada em F1-02b. */
export const MIN_SCORE = 0.45;

const anonymous = { role: 'mc_app' as const };
const read = <T>(db: SqlExecutor, fn: (tx: SqlExecutor) => Promise<T>) =>
  runInSession(db, anonymous, fn);

export const claimBadge = (status: string): ClaimBadge =>
  status === 'reivindicado' || status === 'verificado' ? status : 'nao_reivindicado';

/**
 * Busca por texto em DUAS fases, para escalar (PRD: p95 ≤ 700 ms com 10 mil perfis a 20 RPS):
 *  1. CANDIDATOS pelos índices de trigramas (nome e bairro, colunas já normalizadas) e pela tabela
 *     pequena de categorias;
 *  2. PONTUA e ordena só os candidatos e busca os detalhes só das linhas da página.
 * Pontuar a cidade inteira linha a linha (e chamar `unaccent` por linha) não escalava: uma busca
 * chegou a 53 s sob carga no PostgreSQL real. Exige `pg_trgm.word_similarity_threshold` = MIN_SCORE
 * na transação (ver `useThreshold`). `cat_hit` é MATERIALIZED de propósito: inlinado, o planejador
 * reavaliava as categorias (`unnest` + similaridade) uma vez por empresa candidata (~110 ms).
 */
const HITS = `
  p AS (SELECT mc.fold($2::text) AS q),
  cat_hit AS MATERIALIZED (
    SELECT id, s FROM (
      SELECT c.id, (GREATEST(word_similarity(p.q, mc.fold(c.name)),
               COALESCE((SELECT max(word_similarity(p.q, mc.fold(t))) FROM unnest(c.search_terms) t), 0)) * 0.85)::real AS s
        FROM mc.categories c, p WHERE c.status = 'ativa'
    ) x WHERE s >= ${MIN_SCORE}
  ),
  name_hit AS (
    SELECT b.id, GREATEST(word_similarity(p.q, b.name_fold), similarity(p.q, b.name_fold))::real AS s
      FROM p, mc.v_public_businesses b
     WHERE b.city_id = $1 AND p.q <% b.name_fold
  ),
  -- Termos da atividade (0024, derivados do CNAE): acima da categoria inteira (0,85), abaixo do nome (1,0).
  terms_hit AS (
    SELECT b.id, (word_similarity(p.q, b.activity_terms_fold) * 0.92)::real AS s
      FROM p, mc.v_public_businesses b
     WHERE b.city_id = $1 AND b.activity_terms_fold IS NOT NULL AND p.q <% b.activity_terms_fold
       -- Palavra parecida não basta aqui ("banco" x "cama mesa e banho"): erro de digitação já casa pelo nome e pela categoria.
       AND word_similarity(p.q, b.activity_terms_fold) >= 0.6
  ),
  hood_hit AS (
    SELECT l.business_id AS id, (word_similarity(p.q, l.neighborhood_fold) * 0.5)::real AS s
      FROM p, mc.v_public_locations l
     WHERE l.city_id = $1 AND l.neighborhood IS NOT NULL
       AND p.q <% l.neighborhood_fold
  ),
  hits AS (
    SELECT id, max(s)::real AS s FROM (
      SELECT id, s FROM name_hit
      UNION ALL SELECT id, s FROM terms_hit
      UNION ALL SELECT id, s FROM hood_hit
      UNION ALL SELECT bc.business_id, ch.s FROM mc.v_public_business_categories bc
                  JOIN cat_hit ch ON ch.id = bc.category_id
                 WHERE bc.is_primary AND bc.city_id = $1
    ) u GROUP BY id
  )`;

/** O operador `<%` (índice GIN) compara com o limiar da sessão: fixa em MIN_SCORE só nesta transação. */
const useThreshold = (tx: SqlExecutor) =>
  tx.query(`SELECT set_config('pg_trgm.word_similarity_threshold', $1, true)`, [String(MIN_SCORE)]);

const neighborhoodFilter = (b: string, param: string) =>
  `(${param}::text IS NULL OR EXISTS (
     SELECT 1 FROM mc.v_public_locations lf
      WHERE lf.business_id = ${b}.id
        AND lf.neighborhood_fold = mc.fold(${param}::text)))`;

const categoryFilter = (b: string, param: string) =>
  `(${param}::text IS NULL OR EXISTS (
     SELECT 1 FROM mc.v_public_business_categories bcf JOIN mc.categories cf ON cf.id = bcf.category_id
      WHERE bcf.business_id = ${b}.id AND cf.slug = ${param}::text))`;

export async function findCity(
  db: SqlExecutor,
  slug: string,
): Promise<(PublicCity & { id: string }) | null> {
  return read(db, async (tx) => {
    const found = await tx.query<{
      id: string;
      slug: string;
      name: string;
      uf: string;
      w: number;
      s: number;
      e: number;
      n: number;
    }>(
      `SELECT id, slug, name, uf, ST_XMin(boundary::geometry) AS w, ST_YMin(boundary::geometry) AS s,
              ST_XMax(boundary::geometry) AS e, ST_YMax(boundary::geometry) AS n
         FROM mc.v_public_cities WHERE slug = $1`,
      [slug],
    );
    const c = found.rows[0];
    return c
      ? { id: c.id, slug: c.slug, name: c.name, uf: c.uf, bbox: [c.w, c.s, c.e, c.n] }
      : null;
  });
}

export async function listCategories(
  db: SqlExecutor,
  cityId: string,
): Promise<CategoryListResponse> {
  return read(db, async (tx) => {
    const found = await tx.query<{ slug: string; name: string; n: string }>(
      `SELECT c.slug, c.name, count(DISTINCT b.id) AS n
         FROM mc.categories c
         JOIN mc.v_public_business_categories bc ON bc.category_id = c.id
         JOIN mc.v_public_businesses b ON b.id = bc.business_id AND b.city_id = $1
        WHERE c.status = 'ativa'
        GROUP BY c.id, c.slug, c.name, c.sort_order
        ORDER BY c.sort_order, c.name`,
      [cityId],
    );
    return { items: found.rows.map((r) => ({ slug: r.slug, name: r.name, count: Number(r.n) })) };
  });
}

export interface Cursor {
  score: number;
  sortName: string;
  id: string;
}
export const encodeCursor = (c: Cursor): string =>
  Buffer.from(JSON.stringify([c.score, c.sortName, c.id])).toString('base64url');
export function decodeCursor(raw: string): Cursor | null {
  try {
    const parsed: unknown = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
    if (!Array.isArray(parsed) || parsed.length !== 3) return null;
    const [score, sortName, id] = parsed as unknown[];
    if (
      typeof score !== 'number' ||
      !Number.isFinite(score) ||
      typeof sortName !== 'string' ||
      typeof id !== 'string' ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)
    )
      return null;
    return { score, sortName, id };
  } catch {
    return null;
  }
}

export interface SearchParams {
  cityId: string;
  q: string;
  category: string | null;
  neighborhood: string | null;
  limit: number;
  cursor: Cursor | null;
}

interface SummaryRow {
  id: string;
  slug: string;
  name: string;
  claim_status: string;
  source: string;
  updated_at: string;
  sort_name: string;
  score: number;
  neighborhood: string | null;
  lat: number | null;
  lng: number | null;
  precision: string | null;
  cat_slug: string | null;
  cat_name: string | null;
}

const toSummary = (r: SummaryRow): BusinessSummary => ({
  id: r.id,
  slug: r.slug,
  name: r.name,
  category: r.cat_slug && r.cat_name ? { slug: r.cat_slug, name: r.cat_name } : null,
  neighborhood: r.neighborhood,
  location:
    r.lat !== null && r.lng !== null && (r.precision === 'exata' || r.precision === 'aproximada')
      ? { lat: r.lat, lng: r.lng, precision: r.precision }
      : null,
  claim: claimBadge(r.claim_status),
  source: r.source as SourceLabel,
  updatedAt: new Date(r.updated_at).toISOString(),
});

const SUMMARY_COLUMNS = `
  b.id, b.slug, b.name, b.claim_status::text AS claim_status, b.source,
  b.updated_at::text AS updated_at, b.name_fold AS sort_name,
  l.neighborhood,
  CASE WHEN l.precision IN ('exata', 'aproximada') THEN ST_Y(l.geog::geometry) END AS lat,
  CASE WHEN l.precision IN ('exata', 'aproximada') THEN ST_X(l.geog::geometry) END AS lng,
  l.precision::text AS precision, pc.slug AS cat_slug, pc.name AS cat_name`;

const SUMMARY_JOINS = `
  LEFT JOIN mc.v_public_locations l ON l.business_id = b.id
  LEFT JOIN LATERAL (
    SELECT c.id, c.slug, c.name FROM mc.v_public_business_categories bc JOIN mc.categories c ON c.id = bc.category_id
     WHERE bc.business_id = b.id AND bc.is_primary LIMIT 1
  ) pc ON true`;

export async function searchBusinesses(
  db: SqlExecutor,
  p: SearchParams,
): Promise<{ items: BusinessSummary[]; nextCursor: string | null }> {
  return read(db, async (tx) => {
    let found: { rows: SummaryRow[] };
    if (p.q === '') {
      // Navegação sem texto: ordem alfabética por índice (cidade, nome normalizado, id) — sem pontuação.
      const params: unknown[] = [p.cityId, p.category, p.neighborhood, p.limit + 1];
      let after = 'true';
      if (p.cursor) {
        params.push(p.cursor.sortName, p.cursor.id);
        after = '(b.name_fold, b.id) > ($5::text, $6::uuid)';
      }
      found = await tx.query<SummaryRow>(
        `SELECT ${SUMMARY_COLUMNS}, 0::real AS score
           FROM mc.v_public_businesses b ${SUMMARY_JOINS}
          WHERE b.city_id = $1
            AND ${categoryFilter('b', '$2')}
            AND ${neighborhoodFilter('b', '$3')}
            AND ${after}
          ORDER BY b.name_fold, b.id
          LIMIT $4`,
        params,
      );
    } else {
      await useThreshold(tx);
      const params: unknown[] = [p.cityId, p.q, p.category, p.neighborhood, p.limit + 1];
      let after = 'true';
      if (p.cursor) {
        params.push(p.cursor.score, p.cursor.sortName, p.cursor.id);
        after = `(score < $6::real OR (score = $6::real AND (sort_name > $7::text OR (sort_name = $7::text AND id > $8::uuid))))`;
      }
      found = await tx.query<SummaryRow>(
        `WITH ${HITS},
         scored AS (
           SELECT b.id, b.name_fold AS sort_name, hits.s AS score
             FROM hits
             JOIN mc.v_public_businesses b ON b.id = hits.id AND b.city_id = $1
            WHERE ${categoryFilter('b', '$3')} AND ${neighborhoodFilter('b', '$4')}
         ),
         top AS (
           SELECT * FROM scored WHERE ${after}
            ORDER BY score DESC, sort_name, id
            LIMIT $5
         )
         SELECT ${SUMMARY_COLUMNS}, top.score AS score
           FROM top JOIN mc.v_public_businesses b ON b.id = top.id ${SUMMARY_JOINS}
          ORDER BY top.score DESC, top.sort_name, top.id`,
        params,
      );
    }
    const rows = found.rows;
    const page = rows.slice(0, p.limit);
    const last = page.at(-1);
    return {
      items: page.map(toSummary),
      nextCursor:
        rows.length > p.limit && last
          ? encodeCursor({ score: Number(last.score), sortName: last.sort_name, id: last.id })
          : null,
    };
  });
}

export async function getProfile(
  db: SqlExecutor,
  city: { id: string; slug: string; name: string; uf: string },
  slug: string,
): Promise<BusinessProfile | null> {
  return read(db, async (tx) => {
    const found = await tx.query<
      SummaryRow & {
        description: string | null;
        source_updated_at: string | null;
        official_source: string | null;
        official_checked_at: string | null;
      }
    >(
      `SELECT ${SUMMARY_COLUMNS}, 0::real AS score, b.description, b.source_updated_at::text AS source_updated_at,
              b.official_source, b.official_checked_at::text AS official_checked_at
         FROM mc.v_public_businesses b ${SUMMARY_JOINS}
        WHERE b.city_id = $1 AND b.slug = $2`,
      [city.id, slug],
    );
    const row = found.rows[0];
    if (!row) return null;
    const categories = await tx.query<{ slug: string; name: string }>(
      `SELECT c.slug, c.name FROM mc.v_public_business_categories bc JOIN mc.categories c ON c.id = bc.category_id
          WHERE bc.business_id = $1 ORDER BY bc.is_primary DESC, c.name`,
      [row.id],
    );
    const address = await tx.query<{
      street: string | null;
      number: string | null;
      complement: string | null;
      neighborhood: string | null;
      postal_code: string | null;
    }>(
      `SELECT street, number, complement, neighborhood, postal_code FROM mc.business_locations
          WHERE business_id = $1`,
      [row.id],
    );
    const contacts = await tx.query<{
      channel: BusinessProfile['contacts'][number]['channel'];
      value: string;
    }>(
      `SELECT channel::text AS channel, value FROM mc.v_public_contacts
          WHERE business_id = $1 ORDER BY channel, value`,
      [row.id],
    );
    const hours = await tx.query<{ weekday: number; opens: string; closes: string }>(
      `SELECT weekday, to_char(opens, 'HH24:MI') AS opens, to_char(closes, 'HH24:MI') AS closes
           FROM mc.v_public_hours WHERE business_id = $1 ORDER BY weekday, opens`,
      [row.id],
    );
    const a = address.rows[0];
    return {
      ...toSummary(row),
      description: row.description,
      categories: categories.rows,
      address: a
        ? {
            street: a.street,
            number: a.number,
            complement: a.complement,
            neighborhood: a.neighborhood,
            postalCode: a.postal_code,
          }
        : null,
      contacts: contacts.rows,
      hours: hours.rows.map((h) => ({
        weekday: Number(h.weekday),
        opens: h.opens,
        closes: h.closes,
      })),
      city: { slug: city.slug, name: city.name, uf: city.uf },
      sourceUpdatedAt: row.source_updated_at ? new Date(row.source_updated_at).toISOString() : null,
      officialCheck:
        row.official_source === 'cnes' && row.official_checked_at
          ? { source: 'cnes', checkedAt: new Date(row.official_checked_at).toISOString() }
          : null,
    };
  });
}

export interface PinsParams {
  cityId: string;
  bbox: readonly [number, number, number, number];
  q: string;
  category: string | null;
  limit: number;
}

export async function mapPins(db: SqlExecutor, p: PinsParams): Promise<MapPinsResponse> {
  return read(db, async (tx) => {
    const text = p.q !== '';
    if (text) await useThreshold(tx);
    const found = await tx.query<{
      id: string;
      slug: string;
      name: string;
      lat: number;
      lng: number;
      precision: 'exata' | 'aproximada';
      category: string | null;
    }>(
      `${text ? `WITH ${HITS}` : ''}
       SELECT b.id, b.slug, b.name, ST_Y(l.geog::geometry) AS lat, ST_X(l.geog::geometry) AS lng,
              l.precision::text AS precision, pc.name AS category
         FROM mc.v_public_businesses b
         JOIN mc.v_public_locations l
           ON l.business_id = b.id
          AND l.precision IN ('exata', 'aproximada')
          AND l.geog && ST_MakeEnvelope($4::float8, $5::float8, $6::float8, $7::float8, 4326)::geography
         LEFT JOIN LATERAL (
           SELECT c.name FROM mc.v_public_business_categories bc JOIN mc.categories c ON c.id = bc.category_id
            WHERE bc.business_id = b.id AND bc.is_primary LIMIT 1
         ) pc ON true
        WHERE b.city_id = $1 AND ${categoryFilter('b', '$3')}
          ${text ? 'AND b.id IN (SELECT id FROM hits)' : 'AND $2::text IS NOT NULL'}
        ORDER BY b.id
        LIMIT $8`,
      [p.cityId, p.q, p.category, p.bbox[0], p.bbox[1], p.bbox[2], p.bbox[3], p.limit + 1],
    );
    const rows = found.rows;
    return {
      pins: rows.slice(0, p.limit).map((r) => ({
        id: r.id,
        slug: r.slug,
        name: r.name,
        lat: Number(r.lat),
        lng: Number(r.lng),
        precision: r.precision,
        category: r.category,
      })),
      truncated: rows.length > p.limit,
    };
  });
}

/**
 * Contorno oficial (IBGE) de uma cidade PÚBLICA, simplificado (~10 m) para o mapa. Só pela view pública:
 * cidade em preparação não tem contorno publicado.
 */
export async function cityBoundary(
  db: SqlExecutor,
  cityId: string,
): Promise<CityBoundaryResponse | null> {
  return read(db, async (tx) => {
    const r = await tx.query<{ g: string | null }>(
      `SELECT ST_AsGeoJSON(ST_SimplifyPreserveTopology(boundary, 0.0001), 6) AS g
         FROM mc.v_public_cities WHERE id = $1 AND boundary IS NOT NULL`,
      [cityId],
    );
    const g = r.rows[0]?.g;
    if (!g) return null;
    const geometry = JSON.parse(g) as CityBoundaryResponse['geometry'];
    return { geometry, attribution: 'Limite municipal: IBGE' };
  });
}

export async function listPublicCities(db: SqlExecutor): Promise<PublicCity[]> {
  return read(db, async (tx) => {
    const found = await tx.query<{
      slug: string;
      name: string;
      uf: string;
      w: number;
      s: number;
      e: number;
      n: number;
    }>(
      `SELECT slug, name, uf, ST_XMin(boundary::geometry) AS w, ST_YMin(boundary::geometry) AS s,
              ST_XMax(boundary::geometry) AS e, ST_YMax(boundary::geometry) AS n
         FROM mc.v_public_cities ORDER BY name`,
    );
    return found.rows.map((c) => ({
      slug: c.slug,
      name: c.name,
      uf: c.uf,
      bbox: [c.w, c.s, c.e, c.n],
    }));
  });
}

/**
 * Perfis indexáveis (PRD 2.2): publicados E com endereço ou contato PÚBLICO. Paginação por slug.
 * "Página fraca" (só nome e categoria) fica fora do sitemap.
 */
export async function sitemapEntries(
  db: SqlExecutor,
  p: { cityId: string; after: string | null; limit: number },
): Promise<{ items: { slug: string; updatedAt: string }[]; nextCursor: string | null }> {
  return read(db, async (tx) => {
    const found = await tx.query<{ slug: string; updated_at: string }>(
      `SELECT b.slug, b.updated_at::text AS updated_at
         FROM mc.v_public_businesses b
        WHERE b.city_id = $1
          AND (EXISTS (SELECT 1 FROM mc.v_public_locations l WHERE l.business_id = b.id)
            OR EXISTS (SELECT 1 FROM mc.v_public_contacts k WHERE k.business_id = b.id))
          AND ($2::text IS NULL OR b.slug > $2::text)
        ORDER BY b.slug
        LIMIT $3`,
      [p.cityId, p.after, p.limit + 1],
    );
    const page = found.rows.slice(0, p.limit);
    return {
      items: page.map((r) => ({ slug: r.slug, updatedAt: new Date(r.updated_at).toISOString() })),
      nextCursor: found.rows.length > p.limit ? (page.at(-1)?.slug ?? null) : null,
    };
  });
}
