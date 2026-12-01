<script setup lang="ts">
/**
 * Créditos e licenças: atribuições exigidas (ODbL, CC BY 4.0) e o aviso da licença MIT do God's Eye View, que a MIT
 * manda acompanhar as cópias do código.
 */
import { ref } from 'vue';
import licencaGev from '../../vendor/gods-eye-view/LICENSE?raw';
import { ATRIBUICAO } from '../config';

const dialogo = ref<HTMLDialogElement | null>(null);
const abrir = () => dialogo.value?.showModal();
const fechar = () => dialogo.value?.close();
// Só o bloco da licença MIT (a nota sobre dados de terceiros do original fala de dados que NÃO usamos).
const mit = licencaGev.split('\n---')[0]?.trim() ?? licencaGev;
</script>

<template>
  <footer class="creditos">
    <span>{{ ATRIBUICAO.ruas }} · {{ ATRIBUICAO.limite }}</span>
    <a href="/tiles/LEIAME.txt">baixar o recorte</a>
    <button type="button" class="link" @click="abrir">Créditos e licenças</button>
  </footer>
  <dialog ref="dialogo" class="dialogo painel" aria-labelledby="titulo-creditos">
    <h2 id="titulo-creditos">Créditos e licenças</h2>
    <ul>
      <li>{{ ATRIBUICAO.ruas }} — o recorte é o mesmo do guia, sem alteração.</li>
      <li>{{ ATRIBUICAO.limite }}.</li>
      <li>{{ ATRIBUICAO.globo }}.</li>
      <li>{{ ATRIBUICAO.ceu }}.</li>
      <li>Renderização: CesiumJS (Apache-2.0). Interface: Vue (MIT).</li>
      <li>
        {{ ATRIBUICAO.gev }}: visualizador do globo, céu estrelado, diretor de câmera e formato do
        link compacto. O MinhaCidade360 Explorer não é um produto do God's Eye View nem é endossado
        pelos seus autores.
      </li>
      <li>Prédios sem altura no OpenStreetMap aparecem com altura estimada (6 m).</li>
    </ul>
    <details>
      <summary>Texto da licença MIT do God's Eye View</summary>
      <pre>{{ mit }}</pre>
    </details>
    <button type="button" class="botao primario" @click="fechar">Fechar</button>
  </dialog>
</template>

<style scoped>
.creditos {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 12px;
  align-items: center;
  font-size: 0.75rem;
  color: var(--texto-suave);
}
.link {
  border: 0;
  padding: 0;
  background: none;
  color: var(--destaque);
  text-decoration: underline;
  cursor: pointer;
  font-size: inherit;
}
.dialogo {
  max-width: min(640px, calc(100vw - 32px));
  max-height: calc(100vh - 32px);
  overflow: auto;
  color: var(--texto);
  padding: 20px;
}
.dialogo::backdrop {
  background: rgba(0, 0, 0, 0.6);
}
.dialogo ul {
  padding-left: 18px;
  line-height: 1.5;
}
pre {
  white-space: pre-wrap;
  font-size: 0.78rem;
  background: rgba(0, 0, 0, 0.35);
  padding: 10px;
  border-radius: 8px;
}
</style>
