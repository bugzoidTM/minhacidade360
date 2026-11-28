#!/usr/bin/env node
/**
 * Verificação ponta a ponta do que o VISITANTE enxerga (web + API), sem dependências.
 *   WEB=http://mc360_web:3000 API=http://mc360_api:4000 CITY=cidade-sintetica \
 *   CITY_HIDDEN=teixeira-de-freitas node verifica-publico.mjs
 * Roda de dentro da rede do stack (staging) ou contra uma URL pública. Sai com 1 se algo falhar.
 * Não grava nada e não envia dado pessoal: só lê páginas públicas.
 */
const web = (process.env.WEB ?? 'http://127.0.0.1:3000').replace(/\/+$/, '');
const api = (process.env.API ?? 'http://127.0.0.1:4000').replace(/\/+$/, '');
const city = process.env.CITY ?? 'cidade-sintetica';
const hidden = process.env.CITY_HIDDEN ?? 'teixeira-de-freitas';
const expectIndexable = process.env.EXPECT_INDEXABLE === 'true';

let failures = 0;
const check = (ok, what, detail = '') => {
  console.log(`${ok ? '✔' : '✖'} ${what}${detail ? ` — ${detail}` : ''}`);
  if (!ok) failures += 1;
};
const get = async (url) => {
  const started = performance.now();
  const res = await fetch(url, { redirect: 'manual' });
  const text = await res.text();
  return {
    status: res.status,
    headers: res.headers,
    text,
    ms: Math.round(performance.now() - started),
  };
};

const ready = await get(`${api}/readyz`);
check(ready.status === 200, 'API /readyz pronto', ready.text.slice(0, 120));

const home = await get(`${web}/${city}`);
check(
  home.status === 200 && /Empresas em/.test(home.text),
  `página da cidade /${city}`,
  `${home.ms} ms`,
);
const links = [...home.text.matchAll(new RegExp(`href="(/${city}/empresas/[a-z0-9-]+)"`, 'g'))].map(
  (m) => m[1],
);
check(links.length > 0, 'lista de empresas com links para os perfis', `${links.length} links`);
const robotsHeader = home.headers.get('x-robots-tag') ?? '';
const robotsMeta = /<meta name="robots" content="([^"]*)"/.exec(home.text)?.[1] ?? '';
if (expectIndexable) {
  check(
    !/noindex/i.test(robotsHeader) && !/noindex/i.test(robotsMeta),
    'página da cidade indexável (produção autorizada)',
  );
} else {
  check(/noindex/i.test(robotsHeader), 'cabeçalho X-Robots-Tag: noindex', robotsHeader);
  check(/noindex/i.test(robotsMeta), 'meta robots: noindex', robotsMeta);
}
check(
  (home.headers.get('content-security-policy') ?? '').includes("default-src 'self'") &&
    home.headers.get('x-content-type-options') === 'nosniff',
  'cabeçalhos de segurança (CSP, nosniff)',
);

const profileLinks = (html) =>
  [...html.matchAll(new RegExp(`href="(/${city}/empresas/[a-z0-9-]+)"`, 'g'))].map((m) => m[1]);
const search = await get(`${web}/${city}?q=padaria`);
check(
  search.status === 200 && profileLinks(search.text).length > 0,
  'busca por "padaria" devolve perfis',
  `${profileLinks(search.text).length} perfis, ${search.ms} ms`,
);
check(
  search.ms <= 700,
  'busca renderizada em até 700 ms (uma requisição, servidor frio)',
  `${search.ms} ms`,
);
const typo = await get(`${web}/${city}?q=padria`);
check(
  typo.status === 200 && profileLinks(typo.text).length > 0,
  'busca tolera erro de digitação ("padria")',
  `${profileLinks(typo.text).length} perfis`,
);
const none = await get(`${web}/${city}?q=xyzxyzxyz`);
check(
  none.status === 200 && /Nada encontrado/.test(none.text),
  'busca sem resultado mostra estado vazio explicado',
);

if (links[0]) {
  const profile = await get(`${web}${links[0]}`);
  check(
    profile.status === 200 && /Origem dos dados/.test(profile.text),
    'perfil público com origem dos dados',
    `${profile.ms} ms`,
  );
  check(!/cnpj/i.test(profile.text), 'perfil não expõe CNPJ');
  check(!/aggregateRating|ratingValue/i.test(profile.text), 'perfil sem avaliação/estrelas');
  check(
    !/Sugerir correção|Denunciar|Sou o dono/.test(profile.text),
    'perfil sem botões de funções que ainda não existem',
  );
}
check(
  (await get(`${web}${links[0] ?? `/${city}`}x-nao-existe`)).status === 404,
  'perfil inexistente => 404',
);

check(
  (await get(`${web}/${hidden}`)).status === 404,
  `cidade ainda não pública (/${hidden}) => 404`,
);
check((await get(`${web}/cidade-que-nao-existe`)).status === 404, 'cidade inexistente => 404');

const robots = await get(`${web}/robots.txt`);
const sitemap = await get(`${web}/sitemap.xml`);
if (expectIndexable) {
  check(
    /Sitemap:/i.test(robots.text) && /<loc>/.test(sitemap.text),
    'robots.txt com sitemap e sitemap com URLs',
  );
} else {
  check(
    /Disallow: \//.test(robots.text) && !/Allow: \//.test(robots.text),
    'robots.txt bloqueia tudo fora de produção autorizada',
  );
  check(!/<loc>/.test(sitemap.text), 'sitemap vazio fora de produção autorizada');
}

const pins = await get(`${api}/v1/cities/${city}/map/pins?bbox=-0.5,-0.5,0.5,0.5&limit=50`);
const pinBody = pins.status === 200 ? JSON.parse(pins.text) : { pins: [] };
check(
  pins.status === 200 && Array.isArray(pinBody.pins),
  'API de pins do mapa',
  `${pinBody.pins.length} pins, ${pins.ms} ms`,
);

console.log(
  failures === 0 ? '\nVerificação pública: OK' : `\n${failures} verificação(ões) falharam.`,
);
process.exit(failures === 0 ? 0 : 1);
