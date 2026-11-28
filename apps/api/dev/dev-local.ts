/**
 * API local de DESENVOLVIMENTO: banco PostgreSQL+PostGIS embutido (PGlite, em memória — some ao encerrar),
 * migrações aplicadas e uma cidade FICTÍCIA com empresas sintéticas e uma conta de moderação. Serve para ver as
 * telas funcionando sem Docker, sem VPS e sem nenhum dado real.
 *
 *   pnpm --filter @mc360/api run dev:local        (API em 127.0.0.1:4360)
 *
 * NÃO é caminho de produção: o limite de tentativas de login é frouxo de propósito e a chave de autenticação é
 * sorteada a cada execução (as sessões não sobrevivem a um reinício).
 */
import { seedAll } from '@mc360/db';
import { createTestDb } from '@mc360/db/testing';
import { buildApp } from '../src/app';
import { AuthKey } from '../src/auth/keys';

// Conta de moderação só desta API local (valores de teste; a base some ao encerrar).
const MODERATOR = {
  email: 'moderador@exemplo.test',
  name: 'Moda Moderadora',
  password: 'cavalo bateria grampo certo',
};
const PORT = Number(process.env.DEV_API_PORT ?? 4360);

delete process.env.TEST_DATABASE_URL; // sempre o banco embutido: este script nunca toca um PostgreSQL de verdade

const t = await createTestDb();
const sql = async (q: string, p: unknown[] = []) => (await t.db.query<{ id: string }>(q, p)).rows;

await seedAll(t.db, { env: 'test', includeTestCity: true });
// Quadradinho no golfo da Guiné (0°,0°): nenhuma cidade real. Pública para as visões públicas a enxergarem.
const box = 'MULTIPOLYGON(((-0.1 -0.1, 0.1 -0.1, 0.1 0.1, -0.1 0.1, -0.1 -0.1)))';
const cityId = (
  await sql(
    `INSERT INTO mc.cities (ibge_code, uf, slug, name, boundary, status, is_test)
     VALUES ('8800299', 'XX', 'cidade-demo', 'Cidade Demo (fictícia)', ST_GeomFromText($1, 4326), 'publica', false) RETURNING id`,
    [box],
  )
)[0]!.id;

const BUSINESSES = ['Padaria Estrela', 'Farmácia Central', 'Oficina do Zé', 'Papelaria Aurora'];
for (const [i, name] of BUSINESSES.entries()) {
  const slug = name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
  const id = (
    await sql(
      `INSERT INTO mc.businesses (city_id, name, slug, status, source) VALUES ($1, $2, $3, 'importado', 'sintetico') RETURNING id`,
      [cityId, name, slug],
    )
  )[0]!.id;
  await sql(
    `INSERT INTO mc.business_categories (business_id, city_id, category_id, is_primary)
     SELECT $1, $2, id, true FROM mc.categories WHERE slug = 'alimentacao'`,
    [id, cityId],
  );
  await sql(`UPDATE mc.businesses SET status = 'em_revisao' WHERE id = $1`, [id]);
  await sql(`UPDATE mc.businesses SET status = 'publicado' WHERE id = $1`, [id]);
  void i;
}

const app = await buildApp({
  db: t.db,
  version: 'dev-local',
  logLevel: 'warn',
  auth: {
    key: AuthKey.random(),
    cookieSecure: false,
    allowedOrigins: [],
    sessionTtlHours: 168,
    sessionIdleHours: 24,
    registrationOpen: true,
    issuer: 'MinhaCidade360 (local)',
    entryRateMax: 10_000,
  },
});

// A conta de moderação nasce pelo mesmo caminho de qualquer pessoa (cadastro) e ganha o vínculo direto no banco,
// como o operador faria pela CLI.
const reg = await app.inject({
  method: 'POST',
  url: '/v1/auth/register',
  payload: MODERATOR,
});
if (reg.statusCode !== 201) throw new Error(`cadastro do moderador falhou: ${reg.statusCode}`);
const userId = (JSON.parse(reg.body) as { user: { id: string } }).user.id;
await sql(`INSERT INTO mc.memberships (user_id, role, city_id) VALUES ($1, 'moderador', $2)`, [
  userId,
  cityId,
]);

await app.listen({ host: '127.0.0.1', port: PORT });
console.log(
  `API local pronta em http://127.0.0.1:${PORT} — cidade-demo com ${BUSINESSES.length} empresas sintéticas.`,
);
console.log(
  `Moderação: ${MODERATOR.email} (senha no topo de apps/api/dev/dev-local.ts). Base em memória: some ao encerrar.`,
);

const stop = async () => {
  await app.close();
  await t.close();
  process.exit(0);
};
process.on('SIGINT', () => void stop());
process.on('SIGTERM', () => void stop());
