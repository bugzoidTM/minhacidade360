/* global self, caches */
/*
 * Service worker do MinhaCidade360 Explorer (F1B-09): guarda no aparelho SÓ arquivos estáticos versionados — o código
 * do Explorer (nomes com hash em /explorar/assets/) e os arquivos do CesiumJS (/explorar/cesium/). Da 2ª visita em
 * diante o 3D abre sem baixar de novo o ~1,3 MB do Cesium.
 *
 * NUNCA guarda: a página (sempre da rede), a API (/api/v1 — dados de empresas mudam e podem ser despublicados na
 * hora), o recorte de ruas (/tiles, já tem cache HTTP próprio), nada de outra origem, nada com Range.
 * A versão vem no endereço de registro (?v=…): build novo ⇒ cache novo e os antigos são apagados.
 */
const VERSAO = new URL(self.location.href).searchParams.get('v') || '0';
const PREFIXO = 'mc360-explorer-';
const CACHE = PREFIXO + VERSAO;
const GUARDAVEL = /^\/explorar\/(assets|cesium)\//;

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (evento) => {
  evento.waitUntil(
    caches
      .keys()
      .then((nomes) =>
        Promise.all(
          nomes.filter((n) => n.startsWith(PREFIXO) && n !== CACHE).map((n) => caches.delete(n)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (evento) => {
  const pedido = evento.request;
  if (pedido.method !== 'GET' || pedido.headers.has('range')) return;
  const url = new URL(pedido.url);
  if (url.origin !== self.location.origin || !GUARDAVEL.test(url.pathname)) return;
  evento.respondWith(
    caches.open(CACHE).then(async (cache) => {
      const guardado = await cache.match(pedido);
      if (guardado) return guardado;
      const resposta = await fetch(pedido);
      if (resposta.ok && resposta.type === 'basic') await cache.put(pedido, resposta.clone());
      return resposta;
    }),
  );
});
