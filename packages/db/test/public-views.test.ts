/**
 * SUPERFÍCIE PÚBLICA (migração 0012): as views `mc.v_public_*` precisam expor EXATAMENTE o que a política
 * pública de RLS expõe a um visitante — nem uma linha a mais, nem colunas privadas — e dar o MESMO resultado
 * para qualquer ator (a visão pública não muda porque quem pergunta é admin ou moderador).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runInSession, type Session, type SqlExecutor } from '../src';
import { createTestDb, type TestDb } from '../src/testing';
import { buildWorld, type World } from './fixtures';

let t: TestDb;
let w: World;

beforeAll(async () => {
  t = await createTestDb();
  w = await buildWorld(t.db);
  // Torna a cidade "tdf" pública para haver o que ver (o mundo de teste a deixa em preparação).
  await t.db.query(`UPDATE mc.cities SET status = 'publica' WHERE id = $1`, [w.cities.tdf]);
  // Variedade de estados e de visibilidade (como dono do esquema, só para montar o cenário).
  const city = w.cities.tdf;
  const mk = async (slug: string) =>
    (
      await t.db.query<{ id: string }>(
        `INSERT INTO mc.businesses (city_id, name, slug, status, source)
         VALUES ($1, $2, $3, 'importado', 'sintetico') RETURNING id`,
        [city, `Empresa ${slug}`, slug],
      )
    ).rows[0]!.id;
  const ids = {
    pub: await mk('pv-publicada'),
    rev: await mk('pv-revisao'),
    imp: await mk('pv-importada'),
    sus: await mk('pv-suspensa'),
  };
  for (const id of Object.values(ids)) {
    await t.db.query(
      `INSERT INTO mc.business_categories (business_id, city_id, category_id, is_primary) VALUES ($1, $2, $3, true)`,
      [id, city, w.categories.alimentacao],
    );
    await t.db.query(
      `INSERT INTO mc.business_hours (business_id, city_id, weekday, opens, closes, source) VALUES ($1, $2, 1, '08:00', '18:00', 'sintetico')`,
      [id, city],
    );
    for (const vis of ['publica', 'privada'] as const) {
      await t.db.query(
        `INSERT INTO mc.business_contacts (business_id, city_id, channel, value, visibility, source)
         VALUES ($1, $2, 'telefone', $3, $4::mc.visibility, 'sintetico')`,
        [id, city, `(73) 3000-${vis === 'publica' ? '1111' : '2222'}`, vis],
      );
    }
    await t.db.query(
      `INSERT INTO mc.business_locations (business_id, city_id, street, neighborhood, precision, source, visibility)
       VALUES ($1, $2, 'Rua X', 'Centro', 'desconhecida', 'sintetico', $3::mc.visibility)`,
      [id, city, id === ids.pub ? 'publica' : 'privada'],
    );
  }
  await t.db.query(`UPDATE mc.businesses SET status = 'em_revisao' WHERE id = ANY($1)`, [
    [ids.pub, ids.rev, ids.sus],
  ]);
  await t.db.query(`UPDATE mc.businesses SET status = 'publicado' WHERE id = ANY($1)`, [
    [ids.pub, ids.sus],
  ]);
  await t.db.query(`UPDATE mc.businesses SET status = 'suspenso' WHERE id = $1`, [ids.sus]);
}, 180_000);
afterAll(async () => t.close());

const as = <T>(session: Session, fn: (tx: SqlExecutor) => Promise<T>) =>
  runInSession(t.db, session, fn);
const keys = async (tx: SqlExecutor, sql: string): Promise<string[]> =>
  (await tx.query<Record<string, unknown>>(sql)).rows.map((r) => Object.values(r).join('|')).sort();

const PAIRS: [name: string, view: string, table: string][] = [
  ['empresas', 'SELECT id FROM mc.v_public_businesses', 'SELECT id FROM mc.businesses'],
  [
    'endereços',
    'SELECT business_id, street FROM mc.v_public_locations',
    'SELECT business_id, street FROM mc.business_locations',
  ],
  [
    'contatos',
    'SELECT business_id, channel, value FROM mc.v_public_contacts',
    'SELECT business_id, channel, value FROM mc.business_contacts',
  ],
  [
    'horários',
    'SELECT business_id, weekday, opens FROM mc.v_public_hours',
    'SELECT business_id, weekday, opens FROM mc.business_hours',
  ],
  [
    'categorias das empresas',
    'SELECT business_id, category_id FROM mc.v_public_business_categories',
    'SELECT business_id, category_id FROM mc.business_categories',
  ],
  ['cidades', 'SELECT id FROM mc.v_public_cities', 'SELECT id FROM mc.cities'],
];

describe('as views públicas = a política pública do RLS (visitante anônimo)', () => {
  for (const [name, view, table] of PAIRS) {
    it(`${name}: mesmas linhas pela view e pela tabela com RLS`, async () => {
      const [viaView, viaTable] = await as({}, async (tx) => [
        await keys(tx, view),
        await keys(tx, table),
      ]);
      expect(viaView).toEqual(viaTable);
    });
  }

  it('o cenário é não-trivial: aparece o que é público e some o que não é', async () => {
    const seen = await as({}, async (tx) => ({
      slugs: await keys(tx, 'SELECT slug FROM mc.v_public_businesses'),
      phones: await keys(tx, 'SELECT value FROM mc.v_public_contacts'),
      streets: await keys(
        tx,
        'SELECT b.slug FROM mc.v_public_locations l JOIN mc.v_public_businesses b ON b.id = l.business_id',
      ),
    }));
    expect(seen.slugs).toContain('pv-publicada');
    for (const hidden of ['pv-revisao', 'pv-importada', 'pv-suspensa']) {
      expect(seen.slugs).not.toContain(hidden); // revisão, importada e suspensa não são públicas
    }
    expect(seen.phones).toContain('(73) 3000-1111'); // contato público
    expect(seen.phones).not.toContain('(73) 3000-2222'); // contato privado nunca
    expect(seen.streets).toEqual(expect.arrayContaining(['pv-publicada'])); // endereço público
    expect(seen.streets).not.toContain('pv-revisao');
    const total = await t.db.query<{ n: string }>('SELECT count(*) n FROM mc.businesses');
    expect(Number(total.rows[0]!.n)).toBeGreaterThan(seen.slugs.length); // há o que esconder
  });
});

describe('a visão pública não depende de quem pergunta', () => {
  const viewsSql = PAIRS.map(([, view]) => view);
  // um cliente `pg` não aceita consultas concorrentes dentro da mesma transação
  const sequential = async (tx: SqlExecutor) => {
    const out: string[][] = [];
    for (const q of viewsSql) out.push(await keys(tx, q));
    return out;
  };
  it('admin, moderador da cidade e consumidor veem as MESMAS linhas que o anônimo', async () => {
    const anon = await as({}, async (tx) => sequential(tx));
    for (const user of [w.users.admin, w.users.modTdf, w.users.consumer, w.users.ownerA1]) {
      const mfa = user === w.users.admin;
      const seen = await as({ userId: user, mfa }, async (tx) => sequential(tx));
      expect(seen).toEqual(anon);
    }
  });
});

describe('colunas: nada de dado privado na superfície pública', () => {
  it('nenhuma view expõe cnpj, status, visibilidade, notas, configuração ou marca de teste', async () => {
    const cols = await t.db.query<{ table_name: string; column_name: string }>(
      `SELECT table_name, column_name FROM information_schema.columns
        WHERE table_schema = 'mc' AND table_name LIKE 'v\\_public\\_%'`,
    );
    expect(cols.rows.length).toBeGreaterThan(20);
    const forbidden =
      /^(cnpj|status|visibility|is_test|config|notes|payload|created_by|verified_at)$/;
    expect(cols.rows.filter((c) => forbidden.test(c.column_name))).toEqual([]);
  });

  it('o visitante NÃO consegue escrever nas views nem ler as tabelas além do que o RLS permite', async () => {
    await expect(
      as({}, (tx) => tx.query(`UPDATE mc.v_public_businesses SET name = 'x'`)),
    ).rejects.toThrow();
    await expect(
      as({}, (tx) =>
        tx.query(`INSERT INTO mc.v_public_cities (slug, name, uf) VALUES ('a', 'b', 'XX')`),
      ),
    ).rejects.toThrow();
    // o worker não ganhou acesso às views (são da superfície pública do app)
    await expect(
      as({ role: 'mc_worker' }, (tx) => tx.query('SELECT 1 FROM mc.v_public_businesses LIMIT 1')),
    ).rejects.toThrow(/permission denied/);
  });
});
