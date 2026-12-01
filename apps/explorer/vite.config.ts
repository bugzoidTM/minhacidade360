import { createReadStream, existsSync, statSync } from 'node:fs';
import { join, normalize, resolve } from 'node:path';
import vue from '@vitejs/plugin-vue';
import { defineConfig, type Connect, type Plugin } from 'vite';

/**
 * Explorer = arquivos estáticos em /explorar (ADR 0016). Em dev e no preview local:
 *  - /api/v1  → API local (mesma origem para o navegador, como em produção pelo proxy do site);
 *  - /tiles   → recorte de ruas em .cache/tiles (em produção: serviço mc360_tiles).
 * A CSP do preview é a MESMA que o nginx de produção manda (infra/explorer/nginx.conf): o teste E2E roda sob ela.
 */
const API = process.env.MC_API_URL ?? 'http://127.0.0.1:4360';
const raiz = import.meta.dirname;

export const CSP_EXPLORER = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "worker-src 'self' blob:",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "connect-src 'self' data: blob:",
  "font-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

function servirRecorte(): Plugin {
  const pasta = join(raiz, '.cache', 'tiles');
  const middleware: Connect.NextHandleFunction = (req, res, next) => {
    const url = new URL(req.url ?? '/', 'http://x');
    if (!url.pathname.startsWith('/tiles/')) return next();
    const alvo = normalize(join(pasta, url.pathname.slice('/tiles/'.length)));
    if (!alvo.startsWith(pasta) || !existsSync(alvo)) {
      res.statusCode = 404;
      return res.end();
    }
    const tamanho = statSync(alvo).size;
    const faixa = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? '');
    res.setHeader('Accept-Ranges', 'bytes');
    // Igual ao serviço mc360_tiles de produção (o recorte muda raramente).
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.setHeader('Content-Type', 'application/octet-stream');
    if (faixa) {
      const inicio = Number(faixa[1]);
      const fim = faixa[2] ? Math.min(Number(faixa[2]), tamanho - 1) : tamanho - 1;
      res.statusCode = 206;
      res.setHeader('Content-Range', `bytes ${inicio}-${fim}/${tamanho}`);
      res.setHeader('Content-Length', String(fim - inicio + 1));
      return createReadStream(alvo, { start: inicio, end: fim }).pipe(res);
    }
    res.setHeader('Content-Length', String(tamanho));
    return createReadStream(alvo).pipe(res);
  };
  return {
    name: 'mc360-recorte-local',
    configureServer: (server) => void server.middlewares.use(middleware),
    configurePreviewServer: (server) => void server.middlewares.use(middleware),
  };
}

/**
 * O Knockout que vem nos widgets do Cesium (usado pelo `Viewer`) acha o objeto global com `this || (0,eval)("this")`.
 * Como módulo ES, `this` é undefined e cai no `eval`, que a CSP (sem 'unsafe-eval') bloqueia. Troca SÓ essa expressão
 * por `globalThis` naquele arquivo — o resto do Cesium e o código do God's Eye View ficam intactos.
 */
function knockoutSemEval(): Plugin {
  return {
    name: 'mc360-knockout-sem-eval',
    enforce: 'pre',
    transform(code, id) {
      if (
        !/[\\/]@cesium[\\/]widgets[\\/]Source[\\/]ThirdParty[\\/]knockout-3\.5\.1\.js$/.test(
          id.split('?')[0]!,
        )
      )
        return null;
      const novo = code.replace(/\(0,\s*eval\)\((["'])this\1\)/g, 'globalThis');
      if (novo === code)
        this.error(
          'knockout-sem-eval: a expressão (0,eval)("this") não foi encontrada (versão mudou?)',
        );
      return { code: novo, map: null };
    },
  };
}

const proxy = {
  '/api/v1': { target: API, changeOrigin: true, rewrite: (p: string) => p.replace(/^\/api/, '') },
};

export default defineConfig({
  base: '/explorar/',
  plugins: [vue(), knockoutSemEval(), servirRecorte()],
  resolve: { alias: { '@gev': resolve(raiz, 'vendor/gods-eye-view/src') } },
  server: { host: '127.0.0.1', port: Number(process.env.PORT ?? 5360), strictPort: true, proxy },
  preview: {
    host: '127.0.0.1',
    port: Number(process.env.PORT ?? 4364),
    strictPort: true,
    proxy,
    headers: { 'Content-Security-Policy': CSP_EXPLORER, 'X-Content-Type-Options': 'nosniff' },
  },
  build: { outDir: 'dist', chunkSizeWarningLimit: 6000, sourcemap: false },
  // Worker do mapa-base como módulo ES (importa pmtiles, earcut…).
  worker: { format: 'es' },
  // Versão do build: renova o cache do service worker a cada publicação.
  define: {
    __VERSAO_DO_BUILD__: JSON.stringify(process.env.MC_EXPLORER_VERSAO ?? Date.now().toString(36)),
  },
});
