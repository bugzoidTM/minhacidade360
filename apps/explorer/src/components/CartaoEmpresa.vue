<script setup lang="ts">
/**
 * Cartão da empresa (F1B-06): só o que o perfil PÚBLICO mostra, e o caminho para o perfil completo no guia.
 * Dado sintético (cidade de demonstração ou fonte `sintetico`) leva o selo "DADO DE TESTE".
 */
import { computed } from 'vue';
import type { Perfil, Pin } from '../api';
import { registrarUso } from '../api';
import { perfilNoGuia } from '../rota';

const props = defineProps<{
  pin: Pin;
  perfil: Perfil | null;
  carregando: boolean;
  erro: boolean;
  categoria: string | null;
  cidade: string;
  teste: boolean;
}>();
const emit = defineEmits<{ fechar: []; aproximar: []; compartilhar: [] }>();

const ehTeste = computed(() => props.teste || props.perfil?.source === 'sintetico');
const SELO: Record<string, string> = {
  nao_reivindicado: 'Perfil não reivindicado',
  reivindicado: 'Perfil reivindicado pela empresa',
  verificado: 'Perfil verificado',
};
</script>

<template>
  <section class="cartao painel" aria-labelledby="titulo-cartao" aria-live="polite">
    <header>
      <p v-if="ehTeste" class="selo-teste">DADO DE TESTE</p>
      <h2 id="titulo-cartao">{{ perfil?.name ?? pin.name }}</h2>
      <button
        type="button"
        class="fechar"
        aria-label="Fechar o cartão da empresa"
        @click="emit('fechar')"
      >
        ×
      </button>
    </header>
    <p class="categoria">{{ categoria ?? 'Sem categoria' }}</p>
    <dl>
      <template v-if="perfil?.neighborhood">
        <dt>Bairro</dt>
        <dd>{{ perfil.neighborhood }}</dd>
      </template>
      <dt>Localização</dt>
      <dd>
        {{
          pin.precision === 'exata'
            ? 'Endereço confirmado no mapa'
            : 'Aproximada (o ponto pode não ser a porta da empresa)'
        }}
      </dd>
      <template v-if="perfil">
        <dt>Situação</dt>
        <dd>{{ SELO[perfil.claim] ?? perfil.claim }}</dd>
      </template>
    </dl>
    <p v-if="carregando" class="nota">Carregando o perfil…</p>
    <p v-else-if="erro" class="nota">Não foi possível carregar o perfil agora.</p>
    <p v-if="ehTeste" class="nota">
      Empresa fictícia criada para demonstrar o Explorer. Não corresponde a nenhum estabelecimento
      real.
    </p>
    <div class="acoes">
      <a
        class="botao primario"
        :href="perfilNoGuia(cidade, pin.slug)"
        @click="registrarUso(cidade, 'perfil')"
        >Ver perfil completo no guia</a
      >
      <button type="button" class="botao" @click="emit('aproximar')">Ver de perto</button>
      <button type="button" class="botao" @click="emit('compartilhar')">
        Compartilhar esta empresa
      </button>
    </div>
  </section>
</template>

<style scoped>
.cartao {
  padding: 14px 16px 16px;
}
header {
  position: relative;
  padding-right: 36px;
}
h2 {
  margin: 4px 0 0;
  font-size: 1.15rem;
}
.fechar {
  position: absolute;
  top: -4px;
  right: -6px;
  width: 40px;
  height: 40px;
  border: 0;
  border-radius: 50%;
  background: transparent;
  color: var(--texto);
  font-size: 1.6rem;
  cursor: pointer;
}
.categoria {
  margin: 2px 0 8px;
  color: var(--destaque);
}
dl {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: 4px 12px;
  margin: 0 0 8px;
  font-size: 0.92rem;
}
dt {
  color: var(--texto-suave);
}
dd {
  margin: 0;
}
.nota {
  margin: 6px 0;
  font-size: 0.85rem;
  color: var(--texto-suave);
}
.acoes {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  margin-top: 10px;
}
</style>
