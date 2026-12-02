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
// CITY vazio = produção sem cidade aberta (modo reduzido abaixo).
const city = process.env.CITY ?? 'cidade-sintetica';
const hidden = process.env.CITY_HIDDEN ?? 'teixeira-de-freitas';
const expectIndexable = process.env.EXPECT_INDEXABLE === 'true';
// staging (padrão) ou production: o aviso "empresas fictícias" tem de bater com o ambiente (missão F1C — dado real
// nunca rotulado como fictício, e dado fictício nunca sem o rótulo).
const expectEnv = process.env.EXPECT_ENV === 'production' ? 'production' : 'staging';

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

// Produção ANTES da 1ª cidade real (entre a promoção e a abertura): CITY vazio. Confere só o que o visitante vê sem
// cidade aberta — home "em construção", nada fictício, nada de teste, nada indexável — e sai.
if (city === '') {
  const casca = await get(`${web}/`);
  const metaCasca = /<meta name="robots" content="([^"]*)"/.exec(casca.text)?.[1] ?? '';
  check(
    casca.status === 200 &&
      /ainda está em construção/.test(casca.text) &&
      !/Abrir o guia de/.test(casca.text),
    'sem cidade aberta: página inicial "em construção", sem link de cidade',
  );
  check(
    /noindex/i.test(casca.headers.get('x-robots-tag') ?? '') && /noindex/i.test(metaCasca),
    'página inicial noindex (cabeçalho e meta)',
  );
  check(
    /Ambiente de teste do MinhaCidade360/.test(casca.text) === (expectEnv === 'staging'),
    `aviso de "empresas fictícias" ${expectEnv === 'staging' ? 'presente (staging)' : 'ausente (produção)'}`,
  );
  check(
    (casca.headers.get('content-security-policy') ?? '').includes("default-src 'self'") &&
      casca.headers.get('x-content-type-options') === 'nosniff',
    'cabeçalhos de segurança (CSP, nosniff)',
  );
  const lista = await get(`${api}/v1/cities`);
  const itens = (() => {
    try {
      return JSON.parse(lista.text).items ?? null;
    } catch {
      return null;
    }
  })();
  check(
    lista.status === 200 && Array.isArray(itens) && itens.length === 0,
    'API: nenhuma cidade listada',
    lista.text.slice(0, 120),
  );
  for (const slug of new Set(['cidade-sintetica', 'cidade-teste', hidden])) {
    check((await get(`${web}/${slug}`)).status === 404, `/${slug} => 404 (fora do ar)`);
    check(
      (await get(`${api}/v1/cities/${slug}/boundary`)).status === 404,
      `API /v1/cities/${slug}/boundary => 404`,
    );
  }
  const robotsCasca = await get(`${web}/robots.txt`);
  check(/Disallow: \//.test(robotsCasca.text), 'robots.txt bloqueia tudo');
  check(!/<loc>/.test((await get(`${web}/sitemap.xml`)).text), 'sitemap vazio');
  for (const path of ['/entrar', '/para-empresas', `/moderacao/${hidden}`]) {
    const page = await get(`${web}${path}`);
    check(
      page.status === 200 &&
        /noindex/i.test(/<meta name="robots" content="([^"]*)"/.exec(page.text)?.[1] ?? ''),
      `tela ${path} abre e é noindex`,
      `${page.status}`,
    );
  }
  const meCasca = await get(`${web}/api/v1/auth/me`);
  check(meCasca.status === 401, '/api/v1/auth/me sem sessão => 401', String(meCasca.status));
  console.log(
    failures === 0
      ? '\nVerificação pública (sem cidade aberta): OK'
      : `\n${failures} verificação(ões) falharam.`,
  );
  process.exit(failures === 0 ? 0 : 1);
}

const home = await get(`${web}/${city}`);
check(
  home.status === 200 && /Empresas em/.test(home.text),
  `página da cidade /${city}`,
  `${home.ms} ms`,
);
// Missão F1C: a página inicial leva às cidades abertas (e nunca à cidade em preparação).
const inicio = await get(`${web}/`);
check(
  inicio.status === 200 && inicio.text.includes(`href="/${city}"`),
  `página inicial leva à cidade aberta /${city}`,
);
if (process.env.CITY_HIDDEN)
  check(
    !inicio.text.includes(`href="/${process.env.CITY_HIDDEN}"`),
    `página inicial não leva à cidade em preparação /${process.env.CITY_HIDDEN}`,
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
const aviso = /Ambiente de teste do MinhaCidade360: as empresas mostradas aqui são fictícias/.test(
  home.text,
);
if (expectEnv === 'production') {
  check(!aviso, 'produção: sem o aviso de "empresas fictícias"');
  const cidades = await get(`${api}/v1/cities`);
  const nomes = (() => {
    try {
      return JSON.parse(cidades.text).items.map((c) => `${c.slug} ${c.name}`);
    } catch {
      return [];
    }
  })();
  check(
    cidades.status === 200 && !nomes.some((n) => /sintetic|demo|teste|fictíc/i.test(n)),
    'produção: nenhuma cidade de teste ou sintética listada ao público',
    nomes.join(', '),
  );
} else {
  check(aviso, 'staging: aviso de "empresas fictícias" em toda página');
}
check(
  (home.headers.get('content-security-policy') ?? '').includes("default-src 'self'") &&
    home.headers.get('x-content-type-options') === 'nosniff',
  'cabeçalhos de segurança (CSP, nosniff)',
);

// F1-07e: CSP com nonce por requisição — scripts SÓ com o nonce (sem 'unsafe-inline') e todo <script> da página com ele.
const cspOf = (r) => r.headers.get('content-security-policy') ?? '';
const scriptSrc = /script-src ([^;]*)/.exec(cspOf(home))?.[1] ?? '';
const nonce = /'nonce-([A-Za-z0-9+/=]+)'/.exec(scriptSrc)?.[1] ?? '';
check(
  nonce !== '' &&
    /'strict-dynamic'/.test(scriptSrc) &&
    !/unsafe-inline|unsafe-eval/.test(scriptSrc),
  "CSP: scripts só com nonce + 'strict-dynamic' (sem unsafe-inline/eval)",
  scriptSrc.replace(nonce, '…'),
);
const tags = [...home.text.matchAll(/<script\b[^>]*>/g)].map((m) => m[0]);
const executable = tags.filter((t) => !/type="application\/ld\+json"/.test(t));
check(
  executable.length > 0 && executable.every((t) => t.includes(`nonce="${nonce}"`)),
  'todo <script> da página leva o nonce do cabeçalho',
  `${executable.length} scripts`,
);
const again = await get(`${web}/${city}`);
check(
  (/'nonce-([^']+)'/.exec(cspOf(again))?.[1] ?? nonce) !== nonce,
  'nonce muda a cada requisição',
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
  // "Sugerir uma correção" e "Denunciar" existem de verdade desde a F1-06: os links levam às telas, que abrem e são noindex.
  for (const [rotulo, caminho] of [
    ['Sugerir uma correção', 'corrigir'],
    ['Denunciar', 'denunciar'],
  ]) {
    const href = new RegExp(`href="(${links[0]}/${caminho})"`).exec(profile.text)?.[1];
    check(
      Boolean(href) && profile.text.includes(rotulo),
      `perfil tem o link "${rotulo}" para a tela`,
      href ?? 'sem link',
    );
    if (href) {
      const tela = await get(`${web}${href}`);
      const meta = /<meta name="robots" content="([^"]*)"/.exec(tela.text)?.[1] ?? '';
      check(
        tela.status === 200 && /noindex/i.test(meta),
        `tela ${caminho} abre e é noindex (mesmo com a indexação liberada)`,
        `${tela.status}, ${tela.ms} ms`,
      );
    }
  }
  check(
    !/Reputação|avalie|nota de/i.test(profile.text),
    'perfil sem avaliação de usuários (não existe)',
  );
  // "Sou o dono" existe de verdade desde a F1-05b: o link tem que levar à tela do pedido, e ela tem que abrir.
  const claimHref = new RegExp(`href="(${links[0]}/reivindicar)"`).exec(profile.text)?.[1];
  check(
    /Sou o dono desta empresa/.test(profile.text) === Boolean(claimHref),
    'link "Sou o dono desta empresa" aponta para a tela do pedido (perfil não verificado)',
    claimHref ?? 'perfil já verificado: sem link',
  );
  if (claimHref) {
    const claimPage = await get(`${web}${claimHref}`);
    check(
      claimPage.status === 200 && /Sou o dono desta empresa/.test(claimPage.text),
      'tela do pedido de posse abre',
      `${claimPage.ms} ms`,
    );
    check(
      /noindex/i.test(/<meta name="robots" content="([^"]*)"/.exec(claimPage.text)?.[1] ?? ''),
      'tela do pedido de posse é noindex, mesmo com a indexação liberada',
    );
  }
}

// Telas de conta e moderação: a casca abre (os dados vêm pela API, com sessão) e NUNCA indexa.
for (const path of [
  '/entrar',
  '/cadastrar',
  '/esqueci-a-senha',
  '/redefinir-senha',
  '/confirmar-email',
  '/conta',
  '/conta/pedidos',
  '/conta/seguranca',
  `/conta/empresas/${city}/${(links[0] ?? '/x/empresas/x').split('/').pop()}`,
  `/moderacao/${city}`,
]) {
  const page = await get(`${web}${path}`);
  const meta = /<meta name="robots" content="([^"]*)"/.exec(page.text)?.[1] ?? '';
  check(
    page.status === 200 && /noindex/i.test(meta),
    `tela ${path} abre e é noindex`,
    `${page.status}, ${page.ms} ms`,
  );
}

// /api/v1 pelo domínio do site (Traefik em produção; proxy do Next no teste interno): sem sessão = 401, sem cache.
const me = await get(`${web}/api/v1/auth/me`);
check(
  me.status === 401 &&
    /nao_autenticado/.test(me.text) &&
    /no-store/.test(me.headers.get('cache-control') ?? ''),
  '/api/v1/auth/me sem sessão => 401 sem cache',
  String(me.status),
);
// E-mail do sistema (0019): a rota existe (corpo vazio => 400, sem criar link nem mandar e-mail).
const forgot = await fetch(`${web}/api/v1/auth/password/forgot`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: '{}',
});
const forgotText = await forgot.text();
check(
  forgot.status === 400 && /dados_invalidos/.test(forgotText),
  'esqueci a senha: rota ligada (corpo vazio => 400, nada enviado)',
  String(forgot.status),
);
const outsideV1 = await get(`${web}/api/healthz`);
check(
  outsideV1.status === 404,
  'o proxy não leva a nada fora de /v1 (/api/healthz => 404)',
  String(outsideV1.status),
);
check(
  (await get(`${web}${links[0] ?? `/${city}`}x-nao-existe`)).status === 404,
  'perfil inexistente => 404',
);

check(
  (await get(`${web}/${hidden}`)).status === 404,
  `cidade ainda não pública (/${hidden}) => 404`,
);
check((await get(`${web}/cidade-que-nao-existe`)).status === 404, 'cidade inexistente => 404');

// F1-06c: redirecionamento só existe para perfil arquivado como duplicata; a moderação de cidade em preparação abre
// (o acesso é decidido pela API depois do login) sem revelar o nome da cidade a quem não entrou.
check(
  (await get(`${api}/v1/cities/${city}/redirects/endereco-que-nunca-existiu`)).status === 404,
  'endereço antigo inexistente => 404 (sem redirecionamento inventado)',
);
const prepMod = await get(`${web}/moderacao/${hidden}`);
check(
  prepMod.status === 200 &&
    /noindex/i.test(/<meta name="robots" content="([^"]*)"/.exec(prepMod.text)?.[1] ?? '') &&
    /<h1[^>]*>Moderação(?:<!-- -->)?<\/h1>/.test(prepMod.text),
  `moderação de cidade em preparação (/moderacao/${hidden}) abre, noindex, sem o nome da cidade`,
  String(prepMod.status),
);
if (links[0]) {
  const p = await get(`${api}/v1/cities/${city}/businesses/${links[0].split('/').pop()}`);
  check(
    p.status === 200 && !/import_flags|importFlags|approved_by|approvedBy/.test(p.text),
    'perfil público não expõe sinais do importador nem quem aprovou',
  );
}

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

// F1-03a: página do mapa (ferramenta, fora do índice) e contorno oficial do município.
const mapPage = await get(`${web}/${city}/mapa`);
check(
  mapPage.status === 200 &&
    /noindex/i.test(/<meta name="robots" content="([^"]*)"/.exec(mapPage.text)?.[1] ?? ''),
  `página do mapa (/${city}/mapa) abre e é noindex`,
  `${mapPage.status}, ${mapPage.ms} ms`,
);
const boundary = await get(`${api}/v1/cities/${city}/boundary`);
check(
  boundary.status === 200 && /"(Multi)?Polygon"/.test(boundary.text) && /IBGE/.test(boundary.text),
  'contorno do município para o mapa (GeoJSON, atribuição IBGE)',
  `${boundary.status}, ${boundary.text.length} bytes`,
);
check(
  (await get(`${api}/v1/cities/${hidden}/boundary`)).status === 404,
  `cidade em preparação não publica o contorno (/${hidden}/boundary => 404)`,
);

const pins = await get(`${api}/v1/cities/${city}/map/pins?bbox=-0.5,-0.5,0.5,0.5&limit=50`);
const pinBody = pins.status === 200 ? JSON.parse(pins.text) : { pins: [] };
check(
  pins.status === 200 && Array.isArray(pinBody.pins),
  'API de pins do mapa',
  `${pinBody.pins.length} pins, ${pins.ms} ms`,
);

// PWA (F1-07b): manifesto, service worker com CSP própria e sem cache longo, página offline sem dado de empresa.
const manifest = await get(`${web}/manifest.webmanifest`);
check(
  manifest.status === 200 &&
    /"display":"standalone"/.test(manifest.text) &&
    /icone-512\.png/.test(manifest.text),
  'PWA: manifesto instalável (/manifest.webmanifest)',
  `${manifest.status}`,
);
const sw = await get(`${web}/sw.js`);
check(
  sw.status === 200 &&
    /javascript/.test(sw.headers.get('content-type') ?? '') &&
    /no-cache/.test(sw.headers.get('cache-control') ?? '') &&
    /script-src 'self'/.test(sw.headers.get('content-security-policy') ?? ''),
  'PWA: service worker servido com CSP própria e sempre revalidado',
  `${sw.status}, ${sw.headers.get('cache-control')}`,
);
const offline = await get(`${web}/offline`);
check(
  offline.status === 200 && /Sem internet no momento/.test(offline.text),
  'PWA: página "Sem internet" (/offline)',
  `${offline.status}`,
);

// Métricas sem dado pessoal (F1-07c): evento fora do contrato é 400; o válido vindo daqui (não é navegador) é 204 e
// NÃO conta; o resumo da cidade é só da moderação.
const event = (body) =>
  fetch(`${api}/v1/eventos`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
check((await event({ tipo: 'clique' })).status === 400, 'métricas: evento fora do contrato => 400');
check(
  (await event({ tipo: 'visita', cidade: city, pagina: 'cidade' })).status === 204,
  'métricas: evento válido => 204 (deste verificador não conta: não é navegador)',
);
check(
  (await get(`${api}/v1/cities/${city}/numeros`)).status === 401,
  'métricas: o resumo da cidade exige sessão da moderação (401 anônimo)',
);

// Onboarding de empresas (F1-08): página Para empresas, cidades que aceitam cadastro (a em preparação entra; a de
// teste nunca) e o cadastro exige sessão.
const landing = await get(`${web}/para-empresas`);
check(
  landing.status === 200 &&
    /Como funciona/.test(landing.text) &&
    /Cadastrar minha empresa/.test(landing.text),
  'onboarding: página Para empresas (/para-empresas)',
  `${landing.status}`,
);
const onboarding = await get(`${api}/v1/empresas/cidades`);
const onboardingBody = onboarding.status === 200 ? JSON.parse(onboarding.text) : { cities: [] };
check(
  onboarding.status === 200 &&
    onboardingBody.cities.some((c) => c.slug === hidden) &&
    onboardingBody.cities.every((c) => !/teste/i.test(c.slug)) &&
    Array.isArray(onboardingBody.categories) &&
    onboardingBody.categories.length > 0,
  'onboarding: cidades que aceitam cadastro (inclui a em preparação, nunca a de teste) e categorias',
  `${onboardingBody.cities.length} cidades`,
);
check(
  (
    await fetch(`${api}/v1/empresas/cadastro`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    })
  ).status === 401,
  'onboarding: cadastrar empresa exige conta (401 anônimo)',
);

// Pins com área do tamanho do planeta: recortada pelos limites da cidade (antes: vazio ou erro 500).
const planeta = await get(`${api}/v1/cities/${city}/map/pins?bbox=-180,-90,180,90&limit=5`);
check(
  planeta.status === 200 && JSON.parse(planeta.text).pins.length > 0,
  'pins: área do tamanho do planeta => 200 com as empresas da cidade',
);

// Explorer 3D (F1C-02, ADR 0016) — só quando EXPLORER aponta para ele (ex.: https://<host> ou http://mc360x_explorer:8080).
const explorer = process.env.EXPLORER?.replace(/\/+$/, '');
if (explorer) {
  const pagina = await get(`${explorer}/explorar/${city}`);
  const csp = pagina.headers.get('content-security-policy') ?? '';
  check(
    pagina.status === 200 &&
      pagina.text.includes('<div id="app">') &&
      /text\/html/.test(pagina.headers.get('content-type') ?? ''),
    `Explorer: /explorar/${city} serve a página`,
    `${pagina.ms} ms`,
  );
  const scriptSrc = /script-src ([^;]*)/.exec(csp)?.[1] ?? '';
  check(
    scriptSrc.trim() === "'self' 'wasm-unsafe-eval'",
    "Explorer: CSP de script só da própria origem (sem 'unsafe-eval' nem inline)",
    scriptSrc,
  );
  check(
    /noindex/i.test(pagina.headers.get('x-robots-tag') ?? ''),
    'Explorer: X-Robots-Tag noindex',
  );
  const swx = await get(`${explorer}/explorar/sw.js`);
  check(
    swx.status === 200 &&
      /javascript/.test(swx.headers.get('content-type') ?? '') &&
      /no-cache/.test(swx.headers.get('cache-control') ?? '') &&
      swx.text.includes('/^\\/explorar\\/(assets|cesium)\\//'),
    'Explorer: service worker revalidado e guardando só /explorar/assets e /explorar/cesium',
  );
  const js = /src="(\/explorar\/assets\/[^"]+\.js)"/.exec(pagina.text)?.[1];
  if (js) {
    const res = await fetch(`${explorer}${js}`, { headers: { 'accept-encoding': 'gzip' } });
    await res.arrayBuffer();
    check(
      res.status === 200 &&
        /immutable/.test(res.headers.get('cache-control') ?? '') &&
        res.headers.get('content-encoding') === 'gzip' &&
        /javascript/.test(res.headers.get('content-type') ?? ''),
      'Explorer: código com cache imutável e comprimido',
      js,
    );
  } else check(false, 'Explorer: a página referencia o código em /explorar/assets/');
  const cesium = await get(`${explorer}/explorar/cesium/Assets/approximateTerrainHeights.json`);
  check(cesium.status === 200, 'Explorer: arquivos do Cesium na própria origem');
}

// Pela BORDA (Traefik), com PUBLICO=https://<host> (auditoria da Etapa 3): HTTPS obrigatório no navegador (HSTS) no
// guia, no Explorer, nos mapas e no /api/v1 — que agora só existe pelo site (a API não tem roteador próprio).
const publico = process.env.PUBLICO?.replace(/\/+$/, '');
if (publico) {
  for (const path of ['/', '/explorar/', '/tiles/LEIAME.txt', '/api/v1/cities']) {
    const res = await fetch(`${publico}${path}`, { redirect: 'manual' });
    const sts = res.headers.get('strict-transport-security') ?? '';
    check(
      res.status === 200 && /max-age=\d{7,}/.test(sts),
      `borda: ${path} com HSTS`,
      `${res.status} ${sts || 'sem HSTS'}`,
    );
  }
  const healthz = await fetch(`${publico}/api/healthz`, { redirect: 'manual' });
  check(
    healthz.status === 404,
    'borda: sondas internas da API não são públicas',
    `${healthz.status}`,
  );
}

console.log(
  failures === 0 ? '\nVerificação pública: OK' : `\n${failures} verificação(ões) falharam.`,
);
process.exit(failures === 0 ? 0 : 1);
