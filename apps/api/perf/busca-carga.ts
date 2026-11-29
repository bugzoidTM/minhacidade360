/**
 * Medição da busca (F1-02a/b) contra o PRD:
 *   - 50 consultas locais: ≥ 85% devolvem resultado relevante entre os 5 primeiros;
 *   - p95 ≤ 700 ms com 10 mil perfis a 20 requisições/s.
 *
 * Os dados são SINTÉTICOS (nunca dados reais): o ETL gera ~12 mil candidatos, todos viram perfis
 * publicados numa cidade fictícia pública criada só para a medição, num banco TEMPORÁRIO que é
 * apagado ao final. A relevância "de verdade" (nomes e categorias reais da cidade) só pode ser
 * medida depois da carga real autorizada — este script prova o mecanismo e o desempenho.
 *
 *   TEST_DATABASE_URL=postgres://... tsx perf/busca-carga.ts [--count 20000] [--rps 20] [--segundos 30]
 *   (sem TEST_DATABASE_URL usa o PostgreSQL embutido: serve só para conferir o script, não os tempos)
 */
import { randomBytes } from 'node:crypto';
import { createPgExecutor, runInSession, seedAll, type SqlExecutor } from '@mc360/db';
import { createTestDb } from '@mc360/db/testing';
import { bufferSource, generateSynthetic, persistPipelineResult, runPipeline } from '@mc360/etl';
import { foldText } from '@mc360/domain';
import pg from 'pg';
import { buildApp } from '../src/app';

const arg = (name: string, fallback: string) => {
  const i = process.argv.indexOf(name);
  return i >= 0 ? (process.argv[i + 1] ?? fallback) : fallback;
};
const COUNT = Number(arg('--count', '20000'));
const RPS = Number(arg('--rps', '20'));
const SECONDS = Number(arg('--segundos', '30'));
/** `sql` (padrão): carga em massa rápida; `etl`: passa pelo importador de verdade (lento). */
const ORIGEM = arg('--origem', 'sql') === 'etl' ? 'etl' : 'sql';
const log = (m: string) => console.error(`[perf ${new Date().toISOString().slice(11, 19)}] ${m}`);

/** [consulta, categorias relevantes] — vocabulário do cadastro de categorias, com erros de digitação. */
const QUERIES: [string, string[]][] = [
  ['restaurante', ['alimentacao']],
  ['restaurnte', ['alimentacao']],
  ['padaria', ['alimentacao']],
  ['padária', ['alimentacao']],
  ['padria', ['alimentacao']],
  ['lanchonete', ['alimentacao']],
  ['marmita', ['alimentacao']],
  ['açaí', ['alimentacao']],
  ['pizzaria', ['alimentacao']],
  ['padaria centro', ['alimentacao']],
  ['supermercado', ['supermercados']],
  ['supermercdo', ['supermercados']],
  ['mercado', ['supermercados']],
  ['mercearia', ['supermercados']],
  ['atacado', ['supermercados']],
  ['farmácia', ['farmacias-e-saude']],
  ['farmacia', ['farmacias-e-saude']],
  ['farmcia', ['farmacias-e-saude']],
  ['drogaria', ['farmacias-e-saude']],
  ['clínica', ['farmacias-e-saude']],
  ['dentista', ['farmacias-e-saude']],
  ['oficina', ['oficinas-e-autopecas']],
  ['oficina mecânica', ['oficinas-e-autopecas']],
  ['mecânico', ['oficinas-e-autopecas']],
  ['mecanico', ['oficinas-e-autopecas']],
  ['oficna', ['oficinas-e-autopecas']],
  ['material de construção', ['construcao']],
  ['materiais de construcao', ['construcao']],
  ['ferragens', ['construcao']],
  ['tintas', ['construcao']],
  ['pedreiro', ['construcao']],
  ['eletricista', ['servicos-domesticos-e-tecnicos']],
  ['eletricsta', ['servicos-domesticos-e-tecnicos']],
  ['encanador', ['servicos-domesticos-e-tecnicos']],
  ['assistência técnica', ['servicos-domesticos-e-tecnicos']],
  ['ar condicionado', ['servicos-domesticos-e-tecnicos']],
  ['roupa', ['vestuario']],
  ['moda e confecção', ['vestuario']],
  ['calçado', ['vestuario']],
  ['boutique', ['vestuario']],
  ['salão de beleza', ['beleza']],
  ['salao', ['beleza']],
  ['cabeleireiro', ['beleza']],
  ['barbearia', ['beleza']],
  ['manicure', ['beleza']],
  ['pousada', ['hospedagem']],
  ['pousda', ['hospedagem']],
  ['hotel', ['hospedagem']],
  ['hospedagem', ['hospedagem']],
  ['variedades', ['comercio-geral']],
];

const pct = (sorted: number[], p: number) =>
  sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)] ?? 0;

async function main(): Promise<void> {
  const adminUrl = process.env.TEST_DATABASE_URL;
  let db: SqlExecutor;
  let cleanup: () => Promise<void>;
  let kind: string;
  if (adminUrl) {
    const dbName = `mc_perf_${randomBytes(5).toString('hex')}`;
    const admin = new pg.Client({ connectionString: adminUrl });
    await admin.connect();
    await admin.query(`CREATE DATABASE ${dbName}`);
    await admin.end();
    const url = new URL(adminUrl);
    url.pathname = `/${dbName}`;
    const pool = new pg.Pool({ connectionString: url.toString(), max: 8 });
    db = createPgExecutor(pool);
    const { migrateUp, loadMigrations } = await import('@mc360/db');
    await migrateUp(db, loadMigrations());
    kind = 'postgres';
    cleanup = async () => {
      await pool.end();
      // --manter: deixa o banco temporário para inspeção (EXPLAIN como mc_app); apague depois.
      if (process.argv.includes('--manter')) {
        log(`banco mantido: ${dbName}`);
        return;
      }
      const c = new pg.Client({ connectionString: adminUrl });
      await c.connect();
      await c.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
      await c.end();
    };
  } else {
    const t = await createTestDb();
    db = t.db;
    kind = 'pglite (tempos NÃO valem)';
    cleanup = () => t.close();
  }

  try {
    await seedAll(db, { env: 'test' });
    const city = await db.query<{ id: string }>(
      `INSERT INTO mc.cities (ibge_code, uf, slug, name, boundary, status, is_test)
       VALUES ('8800099', 'XX', 'cidade-sintetica', 'Cidade Sintética', ST_GeomFromText(
         'MULTIPOLYGON(((-0.5 -0.5, 0.5 -0.5, 0.5 0.5, -0.5 0.5, -0.5 -0.5)))', 4326), 'publica', false)
       RETURNING id`,
    );
    const cityId = city.rows[0]!.id;

    const t0 = performance.now();
    let report: { inserted: number; quarantined: number; duplicateSuspects?: number };
    if (ORIGEM === 'etl') {
      // Caminho completo do ETL (lento: uma transação de ~12 consultas por empresa).
      const set = generateSynthetic({
        seed: 5,
        count: COUNT,
        rfbMunicipalityCode: '4321',
        uf: 'BA',
      });
      const result = await runPipeline(
        {
          estabelecimentos: set.estabelecimentos.map(bufferSource),
          empresas: set.empresas.map(bufferSource),
          simples: set.simples.map(bufferSource),
        },
        {
          rfbMunicipalityCode: '4321',
          uf: 'BA',
          sourceVersion: 'sintetico-perf',
          collectedAt: new Date().toISOString(),
          license: 'sintético',
          suppressedCnpjs: set.suppressed,
        },
      );
      report = await persistPipelineResult(db, result, {
        cityId,
        source: 'sintetico',
        batchSize: 500,
      });
      log(`ETL: ${report.inserted} empresas gravadas`);
      // Duplicidade (F1-06c): a carga já rodou a varredura; mede uma varredura completa de novo (nada novo a gravar,
      // mas compara todos os blocos da cidade) como o worker faz ao fim de cada importação.
      const dupStart = performance.now();
      const dup = await runInSession(
        db,
        { role: 'mc_worker' },
        (tx) => tx.query<{ n: number }>('SELECT mc.duplicates_detect($1) AS n', [cityId]),
        { commit: true },
      );
      log(
        `duplicidade: ${report.duplicateSuspects ?? 0} suspeita(s) na carga; nova varredura em ${Math.round(performance.now() - dupStart)} ms (${dup.rows[0]?.n ?? 0} nova(s))`,
      );
      await db.query(`UPDATE mc.businesses SET status = 'em_revisao' WHERE city_id = $1`, [cityId]);
      await db.query(`UPDATE mc.businesses SET status = 'publicado' WHERE city_id = $1`, [cityId]);
      await db.query(
        `UPDATE mc.business_locations
            SET geog = ST_SetSRID(ST_MakePoint((random() - 0.5) * 0.9, (random() - 0.5) * 0.9), 4326)::geography,
                precision = 'aproximada'
          WHERE city_id = $1 AND random() < 0.6`,
        [cityId],
      );
      await db.query(`UPDATE mc.business_locations SET visibility = 'publica' WHERE city_id = $1`, [
        cityId,
      ]);
    } else {
      // Carga em massa por SQL (segundos): nomes no estilo do comércio local, 11 tipos de negócio nas
      // categorias do piloto, 6 bairros, ~60% com pin aproximado. Só serve para medir a BUSCA.
      await db.query(
        `CREATE TEMP TABLE perf_seed AS
           SELECT g, g % 11 AS ti, g % 12 AS si, g % 6 AS ni FROM generate_series(1, $1::int) g`,
        [COUNT],
      );
      await db.query(
        `INSERT INTO mc.businesses (city_id, name, slug, status, source)
         SELECT $1::uuid,
                (ARRAY['Restaurante','Padaria','Supermercado','Farmácia','Oficina Mecânica','Materiais de Construção',
                       'Eletricista','Moda e Confecção','Salão de Beleza','Pousada','Variedades'])[ti + 1]
                  || ' ' || (ARRAY['Silva','Souza','Oliveira','Santos','Pereira','Lima','Carvalho','Almeida',
                                   'Estrela','Central','Popular','Bom Jesus'])[si + 1] || ' ' || g,
                'perf-' || g, 'importado', 'sintetico'
           FROM perf_seed`,
        [cityId],
      );
      await db.query(
        `INSERT INTO mc.business_categories (business_id, city_id, category_id, is_primary)
         SELECT b.id, b.city_id, c.id, true
           FROM perf_seed s
           JOIN mc.businesses b ON b.city_id = $1::uuid AND b.slug = 'perf-' || s.g
           JOIN mc.categories c ON c.slug = (ARRAY['alimentacao','alimentacao','supermercados','farmacias-e-saude',
                'oficinas-e-autopecas','construcao','servicos-domesticos-e-tecnicos','vestuario','beleza',
                'hospedagem','comercio-geral'])[s.ti + 1]`,
        [cityId],
      );
      await db.query(
        `INSERT INTO mc.business_locations
           (business_id, city_id, street, number, neighborhood, postal_code, geog, precision, source, visibility)
         SELECT b.id, b.city_id, 'Rua de Teste', (s.g % 900 + 1)::text,
                (ARRAY['Centro','Liberdade','São Lourenço','Boa Vista','Monte Castelo','Ipê'])[s.ni + 1],
                '45990000',
                CASE WHEN s.g % 5 < 3 THEN ST_SetSRID(ST_MakePoint((random() - 0.5) * 0.9, (random() - 0.5) * 0.9), 4326)::geography END,
                CASE WHEN s.g % 5 < 3 THEN 'aproximada'::mc.location_precision ELSE 'desconhecida'::mc.location_precision END,
                'sintetico', 'publica'
           FROM perf_seed s JOIN mc.businesses b ON b.city_id = $1::uuid AND b.slug = 'perf-' || s.g`,
        [cityId],
      );
      await db.query(`UPDATE mc.businesses SET status = 'em_revisao' WHERE city_id = $1`, [cityId]);
      await db.query(`UPDATE mc.businesses SET status = 'publicado' WHERE city_id = $1`, [cityId]);
      report = { inserted: COUNT, quarantined: 0 };
    }
    const loadSeconds = (performance.now() - t0) / 1000;
    log(`carga pronta em ${Math.round(loadSeconds)} s (${ORIGEM})`);

    log('analisando tabelas');
    await db.query('ANALYZE mc.businesses');
    await db.query('ANALYZE mc.business_locations');
    await db.query('ANALYZE mc.business_categories');
    const published = Number(
      (
        await db.query<{ n: string }>(
          `SELECT count(*) n FROM mc.businesses WHERE status = 'publicado'`,
        )
      ).rows[0]!.n,
    );

    const app = await buildApp({
      db,
      version: 'perf',
      logLevel: 'silent',
      rateLimitMax: 1_000_000,
    });
    const base = await app.listen({ port: 0, host: '127.0.0.1' });
    const api = `${base}/v1/cities/cidade-sintetica`;
    interface ListBody {
      items: { name: string; slug: string; category: { slug: string } | null }[];
    }
    const getJson = async <T>(path: string): Promise<T> => {
      const res = await fetch(`${api}${path}`);
      return (await res.json()) as T;
    };

    // ---------- relevância ----------
    log('relevância: 50 consultas');
    let withRelevant = 0;
    let top5Relevant = 0;
    let top5Total = 0;
    const failures: string[] = [];
    for (const [q, categories] of QUERIES) {
      const started = performance.now();
      const { items } = await getJson<ListBody>(`/businesses?limit=5&q=${encodeURIComponent(q)}`);
      const took = Math.round(performance.now() - started);
      if (took > 300) log(`consulta lenta: "${q}" levou ${took} ms`);
      const words = foldText(q).split(' ');
      const relevant = items.filter(
        (i) =>
          (i.category && categories.includes(i.category.slug)) ||
          words.some((w) => w.length > 3 && foldText(i.name).includes(w)),
      );
      top5Total += items.length;
      top5Relevant += relevant.length;
      if (relevant.length > 0) withRelevant += 1;
      else failures.push(q);
    }
    const relevanceRate = withRelevant / QUERIES.length;

    // ---------- carga ----------
    const slugs = (await getJson<ListBody>('/businesses?limit=50')).items.map((i) => i.slug);
    const kinds: Record<string, number[]> = { busca: [], categoria: [], pins: [], perfil: [] };
    let errors = 0;
    const fire = async (n: number) => {
      const r = Math.random();
      const q = QUERIES[n % QUERIES.length]![0];
      let kindName = 'busca';
      let path = `/businesses?limit=20&q=${encodeURIComponent(q)}`;
      if (r > 0.9) {
        kindName = 'perfil';
        path = `/businesses/${slugs[n % slugs.length]}`;
      } else if (r > 0.8) {
        kindName = 'pins';
        const x = (Math.random() - 0.5) * 0.6;
        const y = (Math.random() - 0.5) * 0.6;
        path = `/map/pins?bbox=${x},${y},${x + 0.2},${y + 0.2}`;
      } else if (r > 0.7) {
        kindName = 'categoria';
        path = `/businesses?limit=20&category=${['alimentacao', 'beleza', 'construcao'][n % 3]}`;
      }
      const started = performance.now();
      try {
        const res = await fetch(`${api}${path}`);
        await res.arrayBuffer();
        if (!res.ok) errors += 1;
      } catch {
        errors += 1;
      }
      kinds[kindName]!.push(performance.now() - started);
    };
    const total = RPS * SECONDS;
    await new Promise<void>((resolve) => {
      let sent = 0;
      let inflight = 0;
      const timer = setInterval(() => {
        if (sent >= total) {
          clearInterval(timer);
          const wait = setInterval(() => {
            if (inflight === 0) {
              clearInterval(wait);
              resolve();
            }
          }, 20);
          return;
        }
        sent += 1;
        inflight += 1;
        void fire(sent).finally(() => (inflight -= 1));
      }, 1000 / RPS);
    });
    const all = Object.values(kinds)
      .flat()
      .sort((a, b) => a - b);
    const stats = (xs: number[]) => {
      const s = [...xs].sort((a, b) => a - b);
      return {
        n: s.length,
        p50: Math.round(pct(s, 50)),
        p95: Math.round(pct(s, 95)),
        p99: Math.round(pct(s, 99)),
      };
    };

    const summary = {
      banco: kind,
      perfisPublicados: published,
      cargaSegundos: Math.round(loadSeconds),
      importacao: { inseridos: report.inserted, quarentena: report.quarantined },
      relevancia: {
        consultas: QUERIES.length,
        comResultadoRelevanteNoTop5: withRelevant,
        taxa: Number(relevanceRate.toFixed(3)),
        precisaoNoTop5: Number((top5Relevant / Math.max(1, top5Total)).toFixed(3)),
        semResultadoRelevante: failures,
      },
      carga: {
        rps: RPS,
        segundos: SECONDS,
        erros: errors,
        geral: stats(all),
        porTipo: Object.fromEntries(Object.entries(kinds).map(([k, v]) => [k, stats(v)])),
      },
    };
    console.log(JSON.stringify(summary, null, 2));
    await app.close();
    const ok = relevanceRate >= 0.85 && errors === 0 && stats(all).p95 <= 700;
    console.log(
      ok
        ? 'RESULTADO: dentro das metas do PRD (neste conjunto sintético)'
        : 'RESULTADO: FORA das metas',
    );
    process.exitCode = ok ? 0 : 1;
  } finally {
    await cleanup();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
