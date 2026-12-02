<script setup lang="ts">
/**
 * Fallback (F1B-08): aparelho sem condições para o 3D. Nada do Cesium é baixado. Oferece o guia (mapa 2D e lista,
 * o caminho completo) e, se os dados já vieram, a lista das empresas com link para cada perfil.
 */
import { computed } from 'vue';
import type { Categoria, Pin } from '../api';
import { registrarUso } from '../api';
import { cidadeNoGuia, perfilNoGuia } from '../rota';

const props = defineProps<{
  motivo: string;
  cidade: string;
  nomeCidade: string | null;
  pins: Pin[];
  categorias: Categoria[];
  teste: boolean;
}>();
const nomes = computed(() => new Map(props.categorias.map((c) => [c.slug, c.name])));
const ordenados = computed(() =>
  [...props.pins].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')),
);
const tentar3d = computed(() => {
  const u = new URL(location.href);
  u.searchParams.delete('leve');
  return u.pathname + u.search;
});
</script>

<template>
  <main id="conteudo" class="leve">
    <h1>Explorer 3D — {{ nomeCidade ?? 'MinhaCidade360' }}</h1>
    <p class="motivo" role="status">{{ motivo }}</p>
    <p>Tudo o que o Explorer mostra também está no guia, que funciona em qualquer aparelho:</p>
    <p class="acoes">
      <a class="botao primario" :href="cidadeNoGuia(cidade)">Abrir o mapa e a lista no guia</a>
      <a class="botao" :href="tentar3d">Tentar a visão 3D mesmo assim</a>
    </p>
    <section v-if="ordenados.length" aria-labelledby="titulo-lista-leve">
      <h2 id="titulo-lista-leve">Empresas ({{ ordenados.length }})</h2>
      <p v-if="teste">
        <span class="selo-teste">DADO DE TESTE</span> Empresas fictícias de demonstração.
      </p>
      <ul>
        <li v-for="p in ordenados" :key="p.slug">
          <a :href="perfilNoGuia(cidade, p.slug)" @click="registrarUso(cidade, 'perfil')">{{
            p.name
          }}</a>
          <span> — {{ nomes.get(p.category ?? '') ?? 'Sem categoria' }}</span>
        </li>
      </ul>
    </section>
  </main>
</template>

<style scoped>
.leve {
  height: 100%;
  overflow: auto;
  padding: 24px 16px 40px;
  max-width: 760px;
  margin: 0 auto;
  line-height: 1.5;
}
h1 {
  font-size: 1.5rem;
  margin: 0 0 12px;
}
.motivo {
  padding: 10px 12px;
  border-left: 4px solid var(--aviso);
  background: rgba(255, 207, 90, 0.08);
}
.acoes {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}
ul {
  padding-left: 18px;
}
li {
  margin: 6px 0;
}
li span {
  color: var(--texto-suave);
}
</style>
