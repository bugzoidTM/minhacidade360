// O Cesium busca workers, WASM e texturas na NOSSA origem (copiados por scripts/preparar.mjs) — nunca em CDN.
import './base-cesium';
import { createApp } from 'vue';
import App from './App.vue';
import './estilo.css';

createApp(App).mount('#app');

// Cache dos arquivos estáticos no aparelho (public/sw.js). Só no build: no dev o Vite recarrega os módulos.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  const base = import.meta.env.BASE_URL;
  navigator.serviceWorker
    .register(`${base}sw.js?v=${__VERSAO_DO_BUILD__}`, { scope: base })
    .catch((e: unknown) => console.warn('Explorer: sem cache no aparelho', e));
}
