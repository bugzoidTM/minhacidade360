/**
 * Executa as consultas públicas da API (como `mc_app`, igual à produção) num banco que o benchmark
 * deixou (`--manter`), para o `auto_explain` do PostgreSQL registrar o PLANO real de cada uma.
 *   TEST_DATABASE_URL=postgres://... PERF_DB=mc_perf_xxxx tsx perf/planos.ts
 */
import { createPgExecutor } from '@mc360/db';
import pg from 'pg';
import { findCity, mapPins, searchBusinesses } from '../src/directory/repository';

const admin = process.env.TEST_DATABASE_URL;
const dbName = process.env.PERF_DB;
if (!admin || !dbName) throw new Error('Defina TEST_DATABASE_URL e PERF_DB.');
const url = new URL(admin);
url.pathname = `/${dbName}`;
const pool = new pg.Pool({ connectionString: url.toString(), max: 2 });
const db = createPgExecutor(pool);

const city = await findCity(db, 'cidade-sintetica');
if (!city) throw new Error('cidade-sintetica não encontrada');

const time = async (label: string, fn: () => Promise<unknown>) => {
  const started = performance.now();
  await fn();
  console.log(`${label}: ${Math.round(performance.now() - started)} ms`);
};

const base = { cityId: city.id, category: null, neighborhood: null, limit: 20, cursor: null };
for (const q of ['padaria', 'padaria centro', 'farmacia', 'restaurante']) {
  await time(`busca "${q}"`, () => searchBusinesses(db, { ...base, q }));
}
await time('navegação sem texto', () => searchBusinesses(db, { ...base, q: '' }));
await time('navegação por categoria', () =>
  searchBusinesses(db, { ...base, q: '', category: 'alimentacao' }),
);
await time('pins (janela 0,2°)', () =>
  mapPins(db, { cityId: city.id, bbox: [-0.1, -0.1, 0.1, 0.1], q: '', category: null, limit: 500 }),
);
await pool.end();
