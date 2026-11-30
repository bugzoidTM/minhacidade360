/*
 * Service worker do MinhaCidade360 (F1-07b). Regra do PRD: "cache de interface, não de estoque ou preço como se
 * fossem atuais". Então:
 *  - guarda SÓ a interface: arquivos estáticos com nome versionado do Next (/_next/static), ícones, fontes e o
 *    worker do mapa (/vendor), e a página "Sem internet";
 *  - NUNCA guarda página de empresa, busca, conta, moderação nem nada de /api (dado que muda e dado de conta);
 *  - navegação vai sempre à rede; sem rede, mostra a página "Sem internet" (nunca uma cópia velha de perfil).
 * Mudou a lógica ou a página offline? Suba a VERSAO: o caches antigos são apagados na ativação.
 */
const VERSAO = 'mc360-v1';
const OFFLINE = '/offline';
const LIMITE = 150; // itens no cache de estáticos (os mais antigos saem)

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(VERSAO)
      .then((cache) => cache.add(new Request(OFFLINE, { cache: 'reload' })))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((nomes) => Promise.all(nomes.filter((n) => n !== VERSAO).map((n) => caches.delete(n))))
      .then(() => self.clients.claim()),
  );
});

const estatico = (url) =>
  url.origin === self.location.origin &&
  (url.pathname.startsWith('/_next/static/') ||
    url.pathname.startsWith('/icons/') ||
    url.pathname.startsWith('/vendor/'));

async function aparar(cache) {
  const chaves = await cache.keys();
  for (const k of chaves.slice(0, Math.max(0, chaves.length - LIMITE))) {
    if (new URL(k.url).pathname !== OFFLINE) await cache.delete(k);
  }
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  if (req.mode === 'navigate') {
    // Sempre a rede; sem rede, a página "Sem internet" (nunca uma cópia antiga da página pedida).
    event.respondWith(
      fetch(req).catch(() =>
        caches.match(OFFLINE).then((r) => r || new Response('Sem internet.', { status: 503 })),
      ),
    );
    return;
  }

  if (estatico(url)) {
    // Arquivo com nome versionado: o cache vale para sempre; o que não estiver vai à rede e fica guardado.
    event.respondWith(
      caches.open(VERSAO).then(async (cache) => {
        const hit = await cache.match(req);
        if (hit) return hit;
        const res = await fetch(req);
        if (res.ok && res.type === 'basic') {
          await cache.put(req, res.clone());
          void aparar(cache);
        }
        return res;
      }),
    );
  }
  // Todo o resto (API, mapa-base em /tiles, imagens de terceiros) segue direto para a rede.
});
