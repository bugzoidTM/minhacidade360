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
import { loadTeixeiraBoundary, seedAll } from '@mc360/db';
import { createTestDb } from '@mc360/db/testing';
import { buildApp } from '../src/app';
import { AuthKey } from '../src/auth/keys';
import { ADMIN, MODERATOR } from './contas-locais';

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
  // Endereço público com pin (F1-03a): três exatos e um aproximado, espalhados no quadradinho fictício.
  await sql(
    `INSERT INTO mc.business_locations (business_id, city_id, street, number, neighborhood, geog, precision, source, visibility)
     VALUES ($1, $2, 'Rua Fictícia', $3, 'Centro', ST_SetSRID(ST_MakePoint($4, $5), 4326)::geography,
             $6::mc.location_precision, 'sintetico', 'publica')`,
    [
      id,
      cityId,
      String(10 * (i + 1)),
      -0.05 + i * 0.03,
      0.02 - i * 0.015,
      i === 3 ? 'aproximada' : 'exata',
    ],
  );
  // Um canal de contato público (F1-07c: o clique vira "contato iniciado" na aba Números).
  if (name === 'Oficina do Zé')
    await sql(
      `INSERT INTO mc.business_contacts (business_id, city_id, channel, value, visibility, source)
       VALUES ($1, $2, 'telefone', '(73) 3000-0004', 'publica', 'sintetico')`,
      [id, cityId],
    );
  await sql(`UPDATE mc.businesses SET status = 'em_revisao' WHERE id = $1`, [id]);
  await sql(`UPDATE mc.businesses SET status = 'publicado' WHERE id = $1`, [id]);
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

// Cidade FICTÍCIA em preparação (F1-06c): candidatos importados para a fila de revisão e um par repetido para a fila
// de duplicidades. Quadradinho em alto-mar (Atlântico, 20° S 31° O): dentro da faixa de coordenadas do Brasil que o
// banco aceita para o pin, longe de qualquer cidade real.
const prepBox = 'MULTIPOLYGON(((-31.1 -20.1, -30.9 -20.1, -30.9 -19.9, -31.1 -19.9, -31.1 -20.1)))';
const prepId = (
  await sql(
    `INSERT INTO mc.cities (ibge_code, uf, slug, name, boundary, status, is_test)
     VALUES ('8800298', 'XX', 'cidade-preparo', 'Cidade Preparo (fictícia)', ST_GeomFromText($1, 4326), 'preparacao', false) RETURNING id`,
    [prepBox],
  )
)[0]!.id;
const CANDIDATES: [
  name: string,
  street: string,
  number: string,
  flags: string[],
  phone: string | null,
][] = [
  ['Mercearia Boa Vista', 'Rua das Palmeiras', '120', ['sem_cep'], null],
  ['Maria Doces Caseiros', 'Rua do Sol', '45', ['possivel_pessoa_fisica'], null],
  ['Auto Peças Avenida', 'Avenida Central', '900', ['filial'], '(73) 3000-0101'],
  ['Auto Pecas Avenida Ltda', 'Avenida Central', '900', [], '73 3000-0101'],
  // Nome de empresa falida (ADR 0014): a importação de verdade nem a traria; aqui mostra a recusa na aprovação.
  ['Eletro Exemplo Ltda - Massa Falida', 'Rua do Comércio', '7', [], null],
];
for (const [i, [name, street, number, flags, phone]] of CANDIDATES.entries()) {
  const id = (
    await sql(
      `INSERT INTO mc.businesses (city_id, name, slug, status, source, import_flags)
       VALUES ($1, $2, $3, 'importado', 'sintetico', $4::text[]) RETURNING id`,
      [prepId, name, `candidato-${i + 1}`, flags],
    )
  )[0]!.id;
  await sql(
    `INSERT INTO mc.business_categories (business_id, city_id, category_id, is_primary)
     SELECT $1, $2, id, true FROM mc.categories WHERE slug = 'alimentacao'`,
    [id, prepId],
  );
  await sql(
    `INSERT INTO mc.business_locations (business_id, city_id, street, number, neighborhood, postal_code, precision, source, visibility)
     VALUES ($1, $2, $3, $4, 'Centro', '45990000', 'desconhecida', 'sintetico', 'privada')`,
    [id, prepId, street, number],
  );
  if (phone)
    await sql(
      `INSERT INTO mc.business_contacts (business_id, city_id, channel, value, visibility, source)
       VALUES ($1, $2, 'telefone', $3, 'publica', 'sintetico')`,
      [id, prepId, phone],
    );
}
// Sugestões do enriquecimento (Etapa 2, 0023) — FICTÍCIAS — para a fila "Por prioridade" e o painel do editor.
// Ponto aproximado no meio do quadradinho em alto-mar (dentro do limite da cidade fictícia).
for (const [slug, rank, priority, geo] of [
  ['candidato-2', 1, 78, true], // Maria Doces Caseiros: nenhum outro teste decide este candidato
  ['candidato-3', 2, 74, false],
] as const) {
  await sql(
    `INSERT INTO mc.business_enrichment (business_id, city_id, source_version, cnae, public_service,
       public_service_reason, priority, priority_reasons, signals, shortlist_rank, street_suggestion,
       geo, geo_level, geo_confidence, geo_radius_m, geo_method, geo_source)
     SELECT b.id, b.city_id, 'local', '1091102', 'loja', 'cnae_1091102', $3, '{atendimento:loja+40}', '{}', $2,
            CASE WHEN $4 THEN 'Rua do Sol' END,
            CASE WHEN $4 THEN ST_SetSRID(ST_MakePoint(-31.0, -20.0), 4326)::geography END,
            CASE WHEN $4 THEN 'rua_bairro' END, CASE WHEN $4 THEN 'media' END, CASE WHEN $4 THEN 300 END,
            CASE WHEN $4 THEN 'rua+bairro' END, CASE WHEN $4 THEN 'osm-recorte' END
       FROM mc.businesses b WHERE b.city_id = $1 AND b.slug = $5`,
    [prepId, rank, priority, geo, slug],
  );
}
await sql(`SELECT mc.duplicates_detect($1)`, [prepId]);
await sql(`INSERT INTO mc.memberships (user_id, role, city_id) VALUES ($1, 'moderador', $2)`, [
  userId,
  prepId,
]);

// Cidade FICTÍCIA "mapa-local" (F1-03b): só existe nesta API local, em memória, para ver o mapa-base com ruas
// (o recorte cobre a área de Teixeira de Freitas). Nunca vai para a VPS: lá a cidade real segue fechada.
const mapBox =
  'MULTIPOLYGON(((-40.06 -17.62, -39.61 -17.62, -39.61 -17.24, -40.06 -17.24, -40.06 -17.62)))';
const mapCityId = (
  await sql(
    `INSERT INTO mc.cities (ibge_code, uf, slug, name, boundary, status, is_test)
     VALUES ('8800297', 'XX', 'mapa-local', 'Mapa Local (fictícia, só no PC)', ST_GeomFromText($1, 4326), 'publica', false) RETURNING id`,
    [mapBox],
  )
)[0]!.id;
for (const [i, [name, lng, lat]] of (
  [
    ['Loja Fictícia Um', -39.7435, -17.5355],
    ['Loja Fictícia Dois', -39.7402, -17.5391],
    ['Loja Fictícia Três', -39.7468, -17.5412],
  ] as const
).entries()) {
  const id = (
    await sql(
      `INSERT INTO mc.businesses (city_id, name, slug, status, source) VALUES ($1, $2, $3, 'importado', 'sintetico') RETURNING id`,
      [mapCityId, name, `loja-ficticia-${i + 1}`],
    )
  )[0]!.id;
  await sql(
    `INSERT INTO mc.business_categories (business_id, city_id, category_id, is_primary)
     SELECT $1, $2, id, true FROM mc.categories WHERE slug = 'alimentacao'`,
    [id, mapCityId],
  );
  await sql(
    `INSERT INTO mc.business_locations (business_id, city_id, street, neighborhood, geog, precision, source, visibility)
     VALUES ($1, $2, 'Rua Fictícia', 'Centro', ST_SetSRID(ST_MakePoint($3, $4), 4326)::geography, 'exata', 'sintetico', 'publica')`,
    [id, mapCityId, lng, lat],
  );
  await sql(`UPDATE mc.businesses SET status = 'em_revisao' WHERE id = $1`, [id]);
  await sql(`UPDATE mc.businesses SET status = 'publicado' WHERE id = $1`, [id]);
}

// Cidade FICTÍCIA "explorer-demo" (F1B, ADR 0016): demonstração do Explorer 3D sobre o mapa de Teixeira de Freitas.
// Usa o limite OFICIAL do IBGE (dado público) só para a câmera e o contorno; TODAS as empresas são inventadas, com
// "Fictícia" no nome e fonte `sintetico` — o Explorer as marca como DADO DE TESTE. Só existe nesta API local.
const demoId = (
  await sql(
    `INSERT INTO mc.cities (ibge_code, uf, slug, name, boundary, status, is_test)
     VALUES ('8800296', 'XX', 'explorer-demo', 'Teixeira de Freitas — demonstração (dados de teste)',
             ST_Multi(ST_SetSRID(ST_GeomFromGeoJSON($1), 4326)), 'publica', false) RETURNING id`,
    [JSON.stringify(loadTeixeiraBoundary())],
  )
)[0]!.id;
const DEMO: [categoria: string, nomes: string[]][] = [
  [
    'alimentacao',
    [
      'Padaria Fictícia Sol',
      'Lanchonete Fictícia Ponto',
      'Restaurante Fictício Sabor',
      'Açaí Fictício Tropical',
    ],
  ],
  [
    'supermercados',
    [
      'Mercado Fictício Central',
      'Supermercado Fictício Bairro',
      'Mercearia Fictícia Esquina',
      'Hortifruti Fictício Verde',
    ],
  ],
  [
    'farmacias-e-saude',
    [
      'Farmácia Fictícia Vida',
      'Drogaria Fictícia Popular',
      'Clínica Fictícia Bem-Estar',
      'Ótica Fictícia Visão',
    ],
  ],
  [
    'oficinas-e-autopecas',
    [
      'Oficina Fictícia Motor',
      'Autopeças Fictícias Rota',
      'Borracharia Fictícia Roda',
      'Funilaria Fictícia Brilho',
    ],
  ],
  [
    'construcao',
    [
      'Material de Construção Fictício Base',
      'Madeireira Fictícia Ipê',
      'Vidraçaria Fictícia Cristal',
      'Elétrica Fictícia Luz',
    ],
  ],
  [
    'servicos-domesticos-e-tecnicos',
    [
      'Chaveiro Fictício Rápido',
      'Assistência Técnica Fictícia',
      'Lavanderia Fictícia Limpa',
      'Dedetizadora Fictícia',
    ],
  ],
  [
    'vestuario',
    [
      'Loja Fictícia Moda',
      'Calçados Fictícios Passo',
      'Boutique Fictícia Estilo',
      'Uniformes Fictícios',
    ],
  ],
  [
    'beleza',
    [
      'Salão Fictício Charme',
      'Barbearia Fictícia Navalha',
      'Estética Fictícia Pele',
      'Manicure Fictícia Cor',
    ],
  ],
  [
    'hospedagem',
    [
      'Hotel Fictício Centro',
      'Pousada Fictícia Brisa',
      'Hostel Fictício Viajante',
      'Hotel Fictício Rodoviária',
    ],
  ],
  [
    'comercio-geral',
    [
      'Papelaria Fictícia Letra',
      'Loja de Variedades Fictícia',
      'Pet Shop Fictício Amigo',
      'Floricultura Fictícia Jardim',
    ],
  ],
];
// Pontos espalhados (determinísticos) num raio de ~1,7 km do centro urbano; 1 em 5 com localização aproximada.
let n = 0;
for (const [categoria, nomes] of DEMO) {
  for (const nome of nomes) {
    const ang = n * 2.399963; // ângulo áureo: espalha sem amontoar
    const raio = 0.003 + 0.013 * Math.sqrt((n + 0.5) / 40);
    const lng = -39.7419 + raio * Math.cos(ang) * 1.05;
    const lat = -17.5395 + raio * Math.sin(ang);
    const slug = `demo-${n + 1}-${nome
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '')}`
      .slice(0, 70)
      .replace(/-$/, '');
    const id = (
      await sql(
        `INSERT INTO mc.businesses (city_id, name, slug, status, source) VALUES ($1, $2, $3, 'importado', 'sintetico') RETURNING id`,
        [demoId, nome, slug],
      )
    )[0]!.id;
    await sql(
      `INSERT INTO mc.business_categories (business_id, city_id, category_id, is_primary)
       SELECT $1, $2, id, true FROM mc.categories WHERE slug = $3`,
      [id, demoId, categoria],
    );
    await sql(
      `INSERT INTO mc.business_locations (business_id, city_id, street, neighborhood, geog, precision, source, visibility)
       VALUES ($1, $2, 'Rua Fictícia', 'Centro (fictício)', ST_SetSRID(ST_MakePoint($3, $4), 4326)::geography,
               $5::mc.location_precision, 'sintetico', 'publica')`,
      [id, demoId, lng, lat, n % 5 === 4 ? 'aproximada' : 'exata'],
    );
    await sql(`UPDATE mc.businesses SET status = 'em_revisao' WHERE id = $1`, [id]);
    await sql(`UPDATE mc.businesses SET status = 'publicado' WHERE id = $1`, [id]);
    n++;
  }
}

const adm = await app.inject({ method: 'POST', url: '/v1/auth/register', payload: ADMIN });
if (adm.statusCode !== 201) throw new Error(`cadastro do administrador falhou: ${adm.statusCode}`);
await sql(
  `INSERT INTO mc.memberships (user_id, role, city_id) VALUES ($1, 'administrador', NULL)`,
  [(JSON.parse(adm.body) as { user: { id: string } }).user.id],
);

await app.listen({ host: '127.0.0.1', port: PORT });
console.log(
  `API local pronta em http://127.0.0.1:${PORT} — cidade-demo com ${BUSINESSES.length} empresas sintéticas.`,
);
console.log(
  `Moderação: ${MODERATOR.email}; administrador: ${ADMIN.email} (senhas em apps/api/dev/contas-locais.ts). Base em memória: some ao encerrar.`,
);

const stop = async () => {
  await app.close();
  await t.close();
  process.exit(0);
};
process.on('SIGINT', () => void stop());
process.on('SIGTERM', () => void stop());
