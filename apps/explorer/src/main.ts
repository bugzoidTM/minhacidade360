// O Cesium busca workers, WASM e texturas na NOSSA origem (copiados por scripts/preparar.mjs) — nunca em CDN.
import './base-cesium';
import { createApp } from 'vue';
import App from './App.vue';
import './estilo.css';

createApp(App).mount('#app');
