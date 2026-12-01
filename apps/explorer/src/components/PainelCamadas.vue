<script setup lang="ts">
/**
 * Camadas por categoria (F1B-04) + LISTA das empresas visíveis: a alternativa acessível ao mapa (teclado e leitor de
 * tela fazem tudo por aqui, sem precisar apontar no 3D).
 */
import { computed, ref } from 'vue';
import type { Categoria, Pin } from '../api';
import { COR_DA_CATEGORIA, COR_SEM_CATEGORIA } from '../config';

const props = defineProps<{
  categorias: Categoria[];
  pins: Pin[];
  ocultas: string[];
  selecionado: string | null;
  mapaBase: 'carregando' | 'ok' | 'ausente';
  mostrarMapaBase: boolean;
  teste: boolean;
}>();
const emit = defineEmits<{
  alternarCategoria: [slug: string];
  todas: [ligar: boolean];
  escolher: [slug: string];
  mapaBase: [ligar: boolean];
}>();

const busca = ref('');
const nomeDaCategoria = computed(() => new Map(props.categorias.map((c) => [c.slug, c.name])));
const dobrar = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const visiveis = computed(() => {
  const q = dobrar(busca.value.trim());
  return props.pins
    .filter((p) => !props.ocultas.includes(p.category ?? '-'))
    .filter(
      (p) =>
        !q ||
        dobrar(p.name).includes(q) ||
        dobrar(nomeDaCategoria.value.get(p.category ?? '') ?? '').includes(q),
    )
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
});
const LIMITE = 60;
const cor = (slug: string | null) => COR_DA_CATEGORIA[slug ?? ''] ?? COR_SEM_CATEGORIA;
</script>

<template>
  <section class="camadas painel" aria-labelledby="titulo-camadas">
    <h2 id="titulo-camadas">Camadas</h2>
    <fieldset>
      <legend class="visualmente-oculto">Categorias de empresas no mapa</legend>
      <ul class="categorias">
        <li v-for="c in categorias" :key="c.slug">
          <label>
            <input
              type="checkbox"
              :checked="!ocultas.includes(c.slug)"
              @change="emit('alternarCategoria', c.slug)"
            />
            <span class="amostra" :style="{ background: cor(c.slug) }" aria-hidden="true" />
            <span class="nome">{{ c.name }}</span>
            <span class="conta">{{ c.count }}</span>
          </label>
        </li>
      </ul>
      <div class="acoes">
        <button type="button" class="botao" @click="emit('todas', true)">Mostrar todas</button>
        <button type="button" class="botao" @click="emit('todas', false)">Ocultar todas</button>
      </div>
    </fieldset>
    <label class="linha-base">
      <input
        type="checkbox"
        :checked="mostrarMapaBase"
        :disabled="mapaBase !== 'ok'"
        @change="emit('mapaBase', ($event.target as HTMLInputElement).checked)"
      />
      Ruas e quadras (OpenStreetMap)
      <small v-if="mapaBase === 'carregando'">carregando…</small>
      <small v-else-if="mapaBase === 'ausente'">indisponível nesta cidade</small>
    </label>

    <h2 id="titulo-lista">Empresas no mapa</h2>
    <label class="busca">
      <span class="visualmente-oculto">Filtrar empresas pelo nome ou categoria</span>
      <input
        v-model="busca"
        type="search"
        placeholder="Filtrar pelo nome ou categoria"
        autocomplete="off"
      />
    </label>
    <p class="contagem" aria-live="polite">
      {{ visiveis.length }} {{ visiveis.length === 1 ? 'empresa' : 'empresas' }}
      <template v-if="visiveis.length > LIMITE"> — mostrando as {{ LIMITE }} primeiras</template>
    </p>
    <ul class="lista" aria-labelledby="titulo-lista">
      <li v-for="p in visiveis.slice(0, LIMITE)" :key="p.slug">
        <button
          type="button"
          class="item"
          :aria-current="p.slug === selecionado ? 'true' : undefined"
          @click="emit('escolher', p.slug)"
        >
          <span class="amostra" :style="{ background: cor(p.category) }" aria-hidden="true" />
          <span class="texto">
            <span class="nome">{{ p.name }}</span>
            <span class="detalhe">
              {{ nomeDaCategoria.get(p.category ?? '') ?? 'Sem categoria' }}
              <template v-if="p.precision === 'aproximada'"> · localização aproximada</template>
              <template v-if="teste"> · dado de teste</template>
            </span>
          </span>
        </button>
      </li>
    </ul>
  </section>
</template>

<style scoped>
.camadas {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 14px;
  overflow: auto;
  max-height: 100%;
}
h2 {
  margin: 4px 0 2px;
  font-size: 0.82rem;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--texto-suave);
}
fieldset {
  border: 0;
  margin: 0;
  padding: 0;
}
.categorias,
.lista {
  list-style: none;
  margin: 0;
  padding: 0;
}
.categorias label {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 34px;
  cursor: pointer;
}
.categorias .nome {
  flex: 1;
}
.conta {
  color: var(--texto-suave);
  font-variant-numeric: tabular-nums;
}
.amostra {
  width: 12px;
  height: 12px;
  border-radius: 50%;
  flex: none;
  box-shadow: 0 0 8px currentColor;
}
input[type='checkbox'] {
  width: 18px;
  height: 18px;
  accent-color: var(--destaque);
}
.acoes {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
  margin-top: 6px;
}
.acoes .botao {
  min-height: 34px;
  padding: 4px 12px;
  font-size: 0.85rem;
}
.linha-base {
  display: grid;
  grid-template-columns: auto 1fr;
  align-items: center;
  gap: 2px 8px;
}
.linha-base small {
  grid-column: 2;
}
.linha-base small {
  color: var(--texto-suave);
}
.busca input {
  width: 100%;
  min-height: 40px;
  padding: 8px 12px;
  border-radius: 8px;
  border: 1px solid var(--painel-borda);
  background: rgba(0, 0, 0, 0.35);
  color: var(--texto);
}
.contagem {
  margin: 0;
  font-size: 0.85rem;
  color: var(--texto-suave);
}
.item {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  min-height: 44px;
  padding: 6px 8px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--texto);
  text-align: left;
  cursor: pointer;
}
.item:hover,
.item[aria-current='true'] {
  background: rgba(79, 227, 255, 0.12);
}
.texto {
  display: flex;
  flex-direction: column;
  min-width: 0;
}
.texto .nome {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.detalhe {
  font-size: 0.8rem;
  color: var(--texto-suave);
}
</style>
