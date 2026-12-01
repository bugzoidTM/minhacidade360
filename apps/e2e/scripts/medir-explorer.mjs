#!/usr/bin/env node
/* global window, document */ // usados só dentro de page.evaluate (rodam no navegador)
/**
 * Medição de desempenho do Explorer (F1B-09) e capturas de tela para a aprovação do dono.
 *
 *   node scripts/medir-explorer.mjs <url-base-do-explorer> <pasta-de-saída>
 *   ex.: node scripts/medir-explorer.mjs http://127.0.0.1:4364 ../../docs/qa/explorer
 *
 * Precisa do Explorer construído e servido (vite preview) e da API local (dev-local) com a cidade explorer-demo.
 * Cenários: desktop (placa de vídeo do PC), desktop por software (SwiftShader, como o CI) e celular emulado
 * (Pixel 7, CPU 4× mais lenta, 4G lento). Escreve medicoes.json e as PNGs.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { chromium, devices } from '@playwright/test';

const [base = 'http://127.0.0.1:4364', saida = '.'] = process.argv.slice(2);
const pasta = resolve(saida);
mkdirSync(pasta, { recursive: true });
const URL_DEMO = `${base}/explorar/xx/explorer-demo`;

const CENARIOS = [
  {
    nome: 'desktop-gpu',
    args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'],
    contexto: { viewport: { width: 1440, height: 900 } },
  },
  {
    nome: 'desktop-software',
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
    contexto: { viewport: { width: 1440, height: 900 } },
  },
  {
    nome: 'celular-4g-tipico-cpu4x',
    args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'],
    contexto: { ...devices['Pixel 7'] },
    cpu: 4,
    // 4G típico: 9 Mbit/s de descida, 1,5 de subida, 70 ms
    rede: {
      offline: false,
      latency: 70,
      downloadThroughput: (9 * 1024 * 1024) / 8,
      uploadThroughput: (1.5 * 1024 * 1024) / 8,
    },
  },
  {
    nome: 'celular-4g-cpu4x',
    args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'],
    contexto: { ...devices['Pixel 7'] },
    cpu: 4,
    rede: {
      offline: false,
      latency: 150,
      downloadThroughput: (1.6 * 1024 * 1024) / 8,
      uploadThroughput: (750 * 1024) / 8,
    },
  },
];

const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const resultados = {};

for (const c of CENARIOS.filter((x) => !process.env.MEDIR || x.nome === process.env.MEDIR)) {
  const navegador = await chromium.launch({ args: c.args });
  const contexto = await navegador.newContext({ ...c.contexto, locale: 'pt-BR' });
  const pagina = await contexto.newPage();
  const cdp = await contexto.newCDPSession(pagina);
  await cdp.send('Network.enable');
  if (c.cpu) await cdp.send('Emulation.setCPUThrottlingRate', { rate: c.cpu });
  if (c.rede) await cdp.send('Network.emulateNetworkConditions', c.rede);
  let bytes = 0;
  let pedidos = 0;
  cdp.on('Network.loadingFinished', (e) => {
    bytes += e.encodedDataLength;
    pedidos++;
  });
  const erros = [];
  pagina.on('pageerror', (e) => erros.push(e.message));
  pagina.on('console', (m) => m.type() === 'error' && erros.push(m.text()));

  const t0 = Date.now();
  await pagina.goto(URL_DEMO);
  const diag = () => pagina.evaluate(() => window.__explorer);
  let d;
  for (let i = 0; i < 360; i++) {
    d = await diag();
    if (d?.metricas?.desdeNavegacaoMapaBaseVisivelMs) break;
    await espera(250);
  }
  const prontoMs = Date.now() - t0;
  const renderer = await pagina.evaluate(() => {
    const g = document.createElement('canvas').getContext('webgl2');
    const e = g?.getExtension('WEBGL_debug_renderer_info');
    return e ? g.getParameter(e.UNMASKED_RENDERER_WEBGL) : 'desconhecido';
  });
  await espera(6000); // fim da abertura (voo do planeta até a cidade)
  const parado = await diag();
  await pagina.screenshot({ path: join(pasta, `${c.nome}-1-visao-geral.png`) });

  // Tour: quadros por segundo com a câmera em movimento.
  const botaoTour = pagina.getByRole('button', { name: 'Tour da cidade' });
  await botaoTour.click();
  const fpsTour = [];
  for (let i = 0; i < 6; i++) {
    await espera(1000);
    fpsTour.push((await diag()).fps);
  }
  await pagina.screenshot({ path: join(pasta, `${c.nome}-2-tour.png`) });
  await pagina.getByRole('button', { name: 'Parar tour' }).click();

  // Empresa escolhida pela lista + cartão.
  if ((c.contexto.viewport?.width ?? 1440) < 760)
    await pagina.getByRole('button', { name: 'Camadas e lista' }).click();
  await pagina.getByRole('button', { name: /Hotel Fictício Centro/ }).click();
  await espera(4000);
  await pagina.screenshot({ path: join(pasta, `${c.nome}-3-empresa.png`) });

  await pagina.getByRole('button', { name: 'Ver em 2D' }).click();
  await espera(3000);
  await pagina.screenshot({ path: join(pasta, `${c.nome}-4-2d.png`) });

  const memoria = await pagina.evaluate(() =>
    performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null,
  );
  resultados[c.nome] = {
    renderizador: renderer,
    ateCenaPronta_ms: prontoMs,
    metricasDoApp: d?.metricas,
    recorte: d?.recorte,
    fpsParado: parado?.fps,
    fpsMedioInicial: parado?.fpsMedioInicial,
    avisoDeLentidao: await pagina.getByText('A visão 3D está lenta').isVisible(),
    fpsTour,
    heapJsMb: memoria,
    transferidoMb: +(bytes / 1048576).toFixed(2),
    pedidos,
    erros,
  };

  // 2ª visita no mesmo aparelho (cache do service worker e cache HTTP já preenchidos), mesma rede e mesma CPU.
  bytes = 0;
  pedidos = 0;
  const t1 = Date.now();
  await pagina.goto(`${URL_DEMO}?segunda=1`);
  let d2;
  for (let i = 0; i < 360; i++) {
    d2 = await diag();
    if (d2?.metricas?.desdeNavegacaoMapaBaseVisivelMs) break;
    await espera(250);
  }
  resultados[c.nome].segundaVisita = {
    ateCenaPronta_ms: Date.now() - t1,
    primeiroQuadroMs: d2?.metricas?.desdeNavegacaoPrimeiroQuadroMs,
    mapaBaseVisivelMs: d2?.metricas?.desdeNavegacaoMapaBaseVisivelMs,
    transferidoMb: +(bytes / 1048576).toFixed(2),
    pedidos,
  };
  console.log(c.nome, JSON.stringify(resultados[c.nome]));
  await navegador.close();
}

// Modo leve: o que baixa sem o 3D.
{
  const navegador = await chromium.launch();
  const pagina = await navegador.newPage({ ...devices['Pixel 7'] });
  let bytes = 0;
  const cdp = await pagina.context().newCDPSession(pagina);
  await cdp.send('Network.enable');
  cdp.on('Network.loadingFinished', (e) => (bytes += e.encodedDataLength));
  await pagina.goto(`${URL_DEMO}?leve=1`);
  await pagina.getByRole('status').filter({ hasText: 'versão leve' }).waitFor();
  await espera(1000);
  await pagina.screenshot({ path: join(pasta, 'celular-5-modo-leve.png') });
  resultados['modo-leve'] = { transferidoMb: +(bytes / 1048576).toFixed(3) };
  console.log('modo-leve', JSON.stringify(resultados['modo-leve']));
  await navegador.close();
}

writeFileSync(
  join(pasta, 'medicoes.json'),
  `${JSON.stringify({ data: new Date().toISOString(), url: URL_DEMO, resultados }, null, 2)}\n`,
);
console.log(`ok: ${join(pasta, 'medicoes.json')}`);
