<script setup lang="ts">
/**
 * MinhaCidade360 Explorer — prova de conceito (F1B, ADR 0016).
 * Ordem: lê o endereço → avalia o aparelho → busca os dados públicos → (3D) carrega o Cesium sob demanda e monta a
 * cena; (leve) mostra o caminho para o guia, sem baixar o Cesium.
 */
import { computed, onBeforeUnmount, onMounted, reactive, ref, shallowRef } from 'vue';
import {
  ErroApi,
  api,
  type Categoria,
  type Cidade,
  type Perfil,
  type Pin,
  registrarUso,
} from './api';
import {
  avaliarCapacidade,
  MOTIVO_TEXTO,
  movimentoReduzido,
  sinaisDoNavegador,
} from './capacidade';
import { CIDADE_PADRAO, CIDADES_DE_DEMONSTRACAO, RECORTE_DA_CIDADE } from './config';
import { codificarVisao } from './link';
import { cidadeNoGuia, lerRota, linkDaEmpresa, linkDaVisao } from './rota';
import CartaoEmpresa from './components/CartaoEmpresa.vue';
import Creditos from './components/Creditos.vue';
import PainelCamadas from './components/PainelCamadas.vue';
import TelaLeve from './components/TelaLeve.vue';
import type { CenaCidade } from './cena/cena';
import type { Lote } from './cena/malha';

const rota = reactive(lerRota(new URL(location.href), CIDADE_PADRAO));
/** Cidade de demonstração (fictícia): todo marcador é "DADO DE TESTE". */
const teste = computed(() => CIDADES_DE_DEMONSTRACAO.has(rota.cidade));
const reduzir = movimentoReduzido();

const estado = ref<'carregando' | '3d' | 'leve' | 'erro'>('carregando');
const motivoLeve = ref('');
const erro = ref('');
/** A API respondeu 404: a cidade não está aberta (ou saiu do ar). O link volta ao início do guia, não ao mapa dela. */
const cidadeFechada = ref(false);
const cidade = shallowRef<Cidade | null>(null);
const categorias = shallowRef<Categoria[]>([]);
const pins = shallowRef<Pin[]>([]);
const ocultas = ref<string[]>(rota.visao?.ocultas ?? []);
const selecionado = ref<string | null>(null);
const perfil = shallowRef<Perfil | null>(null);
const perfilCarregando = ref(false);
const perfilErro = ref(false);
const mapaBase = ref<'carregando' | 'ok' | 'ausente'>('carregando');
const mostrarMapaBase = ref(true);
const modo = ref<'3d' | '2d'>(rota.visao?.modo ?? '3d');
const tourAtivo = ref(false);
const aviso = ref('');
const linkCopiado = ref('');
const rotuloDoLink = ref('Link desta visão');
const painelAberto = ref(false);
/** Até o primeiro quadro da cena: aviso de carregamento (a 1ª visita num celular em rede lenta leva alguns segundos). */
const carregando3d = ref(true);
const palco = ref<HTMLElement | null>(null);
const creditosCesium = ref<HTMLElement | null>(null);
let cena: CenaCidade | null = null;
const abortar = new AbortController();

// O painel lateral começa logo abaixo da barra + faixa de teste, que mudam de altura com a largura da tela.
const alturaTopo = ref(150);
let observado: Element | null = null;
const observador = new ResizeObserver(() => {
  if (observado) alturaTopo.value = Math.round(observado.getBoundingClientRect().bottom) + 8;
});
function medirTopo(el: Element | null) {
  if (el === observado) return;
  if (observado) observador.unobserve(observado);
  observado = el;
  if (el) observador.observe(el);
}

const pinSelecionado = computed(() => pins.value.find((p) => p.slug === selecionado.value) ?? null);
const nomeCategoria = (slug: string | null) =>
  categorias.value.find((c) => c.slug === slug)?.name ?? null;

function centroDosPins(lista: Pin[], c: Cidade): [number, number] {
  if (lista.length >= 3) {
    const lon = lista.reduce((s, p) => s + p.lng, 0) / lista.length;
    const lat = lista.reduce((s, p) => s + p.lat, 0) / lista.length;
    return [lon, lat];
  }
  const [o, s, l, n] = c.bbox;
  return [(o + l) / 2, (s + n) / 2];
}

function irParaLeve(texto: string) {
  motivoLeve.value = texto;
  estado.value = 'leve';
  cena?.destruir();
  cena = null;
}

async function abrirPerfil(slug: string | null) {
  selecionado.value = slug;
  perfil.value = null;
  perfilErro.value = false;
  atualizarEndereco();
  if (!slug) return;
  perfilCarregando.value = true;
  try {
    const p = await api.perfil(rota.cidade, slug, abortar.signal);
    if (selecionado.value === slug) perfil.value = p;
  } catch {
    if (selecionado.value === slug) perfilErro.value = true;
  } finally {
    if (selecionado.value === slug) perfilCarregando.value = false;
  }
}

function escolher(slug: string) {
  registrarUso(rota.cidade, 'voo');
  painelAberto.value = false;
  cena?.selecionar(slug);
  void abrirPerfil(slug);
  void cena?.voarAteEmpresa(slug).then(atualizarEndereco);
}

function fecharCartao() {
  cena?.selecionar(null);
  void abrirPerfil(null);
}

function alternarCategoria(slug: string) {
  const s = new Set(ocultas.value);
  if (s.has(slug)) s.delete(slug);
  else s.add(slug);
  ocultas.value = [...s];
  cena?.definirCategoriasOcultas(s);
  atualizarEndereco();
  registrarUso(rota.cidade, 'camada');
}
function todas(ligar: boolean) {
  ocultas.value = ligar ? [] : categorias.value.map((c) => c.slug);
  cena?.definirCategoriasOcultas(ocultas.value);
  atualizarEndereco();
  registrarUso(rota.cidade, 'camada');
}

function alternarModo() {
  if (!cena) return;
  modo.value = modo.value === '3d' ? '2d' : '3d';
  cena.alternarModo(modo.value);
  setTimeout(atualizarEndereco, reduzir ? 50 : 1400);
}

async function tour() {
  if (!cena || !cidade.value) return;
  if (tourAtivo.value) {
    cena.pararReproducao();
    tourAtivo.value = false;
    return;
  }
  if (modo.value === '2d') alternarModo();
  tourAtivo.value = true;
  aviso.value = 'Tour da cidade em andamento. Mexa no mapa ou aperte "Parar tour" para assumir.';
  try {
    const foco = centroDosPins(pins.value, cidade.value);
    await cena.tour(cena.visaoGeral(foco, extensaoDosPins(pins.value, foco)), (slug) => {
      cena?.selecionar(slug);
      void abrirPerfil(slug);
    });
  } finally {
    tourAtivo.value = false;
    atualizarEndereco();
    aviso.value = '';
  }
}

function codigoAtual() {
  return cena ? codificarVisao(cena.visaoAtual(selecionado.value)) : null;
}

/** O endereço acompanha a visão: copiar a barra do navegador também compartilha (F1B-07). */
function atualizarEndereco() {
  const codigo = codigoAtual();
  if (!codigo) return;
  const u = new URL(location.href);
  u.pathname = `/explorar/${rota.cidade}`;
  u.searchParams.set('v', codigo);
  u.searchParams.delete('e');
  history.replaceState(null, '', u.pathname + u.search);
}

async function compartilhar() {
  const codigo = codigoAtual();
  if (!codigo) return;
  const link = linkDaVisao(location.origin, rota.cidade, codigo);
  rotuloDoLink.value = 'Link desta visão';
  linkCopiado.value = link;
  try {
    await navigator.clipboard.writeText(link);
    aviso.value = 'Link desta visão copiado.';
  } catch {
    aviso.value = 'Copie o link abaixo para compartilhar esta visão.';
  }
}

/**
 * Compartilhar a empresa aberta no cartão (F1C-02): no celular, a folha de compartilhar do sistema (WhatsApp, etc.);
 * sem ela, copia. O link é o estável (?e=), não o da câmera.
 */
async function compartilharEmpresa() {
  const p = pinSelecionado.value;
  if (!p) return;
  const link = linkDaEmpresa(location.origin, rota.cidade, p.slug);
  rotuloDoLink.value = `Link de ${p.name} no Explorer 3D`;
  linkCopiado.value = link;
  if (typeof navigator.share === 'function') {
    try {
      await navigator.share({ title: `${p.name} no MinhaCidade360`, url: link });
      aviso.value = '';
      return;
    } catch (e) {
      if ((e as { name?: string })?.name === 'AbortError') return; // a pessoa desistiu
    }
  }
  try {
    await navigator.clipboard.writeText(link);
    aviso.value = 'Link da empresa copiado.';
  } catch {
    aviso.value = 'Copie o link abaixo para compartilhar a empresa.';
  }
}

/** Raio do detalhe do mapa-base: cobre as empresas com folga, entre ~1,3 e ~3,9 km (mais geometria = mais lento). */
/** Maior distância (em graus) de uma empresa até o foco. */
function extensaoDosPins(lista: Pin[], [lon, lat]: [number, number]) {
  return lista.reduce((m, p) => Math.max(m, Math.abs(p.lng - lon), Math.abs(p.lat - lat)), 0);
}
function raioDeDetalhe(lista: Pin[], foco: [number, number]) {
  return Math.min(0.035, Math.max(0.012, extensaoDosPins(lista, foco) * 1.15 + 0.004));
}

async function montar3d(
  c: Cidade,
  lista: Pin[],
  moduloDaCena: Promise<typeof import('./cena/cena')>,
) {
  const foco = centroDosPins(lista, c);
  // O recorte de ruas começa JUNTO com o Cesium, num worker que entrega as malhas prontas em duas levas (visão
  // ampla, depois o detalhe). Leva que chega antes da cena existir espera na fila.
  const recorte = RECORTE_DA_CIDADE[rota.cidade];
  const pendentes: Lote[] = [];
  const contagem = { vias: 0, areas: 0, predios: 0 };
  let primeiraLevaMs = 0;
  const aoLote = (lote: Lote) => {
    contagem.vias += lote.contagem.vias;
    contagem.areas += lote.contagem.areas;
    contagem.predios += lote.contagem.predios;
    if (!primeiraLevaMs) primeiraLevaMs = Math.round(performance.now());
    if (cena) {
      cena.desenharLote(lote);
      mapaBase.value = 'ok';
    } else pendentes.push(lote);
  };
  const resumoDoMapaBase = recorte
    ? import('./cena/mapaBase').then((m) =>
        m.carregarMapaBase(`/tiles/${recorte}.pmtiles`, foco, {
          raioGraus: raioDeDetalhe(lista, foco),
          signal: abortar.signal,
          aoLote,
        }),
      )
    : null;
  resumoDoMapaBase?.catch(() => undefined); // tratado abaixo; evita aviso de promessa sem tratamento
  const { CenaCidade: Cena } = await moduloDaCena;
  if (!palco.value || !creditosCesium.value) return;
  try {
    cena = new Cena(
      palco.value,
      creditosCesium.value,
      c,
      teste.value,
      {
        aoSelecionar: (slug) => void abrirPerfil(slug),
        aoTomarControle: () => (tourAtivo.value = false),
        aoPrimeiroQuadro: () => (carregando3d.value = false),
        aoErro: (e) => {
          console.error('Explorer: falha de renderização', e);
          irParaLeve(MOTIVO_TEXTO.falha);
        },
      },
      reduzir,
    );
  } catch (e) {
    console.error('Explorer: o visualizador não abriu', e);
    irParaLeve(MOTIVO_TEXTO.falha);
    return;
  }
  if (import.meta.env.DEV) (window as unknown as { __cena: unknown }).__cena = cena;
  const geral = cena.visaoGeral(foco, extensaoDosPins(lista, foco));
  cena.desenharEmpresas(lista);
  cena.definirCategoriasOcultas(ocultas.value);
  cena.viewer.camera.moveEnd.addEventListener(atualizarEndereco);
  void api
    .limite(rota.cidade, abortar.signal)
    .then((l) => cena?.desenharLimite(l))
    .catch(() => undefined);

  const empresa = rota.visao?.empresa ?? rota.empresa;
  if (rota.visao) {
    cena.aplicarPose({ ...rota.visao, roll: 0 });
    if (rota.visao.modo === '2d') cena.alternarModo('2d');
  } else if (!empresa) {
    // Abertura: do planeta até a cidade (documento de cena tocado pelo diretor do God's Eye View).
    cena.aplicarPose({ lat: -14.5, lon: -47, alt: 9_000_000, heading: 0, pitch: -90, roll: 0 });
    void cena.voarPara(geral, reduzir ? 0 : 4).then(atualizarEndereco);
  }
  if (empresa) {
    cena.selecionar(empresa);
    void abrirPerfil(empresa);
    if (!rota.visao) {
      cena.aplicarPose(geral);
      void cena.voarAteEmpresa(empresa).then(atualizarEndereco);
    }
  }

  if (!resumoDoMapaBase) {
    mapaBase.value = 'ausente';
  } else {
    for (const lote of pendentes.splice(0)) cena.desenharLote(lote);
    if (primeiraLevaMs) mapaBase.value = 'ok';
    resumoDoMapaBase
      .then((r) => {
        if (!cena) return;
        mapaBase.value = 'ok';
        Object.assign(diagnostico, {
          recorte: {
            desdeNavegacaoPrimeiraLevaMs: primeiraLevaMs,
            desdeNavegacaoRecebidoMs: Math.round(performance.now()),
            ladrilhos: r.ladrilhos,
            bytes: r.bytes,
            ...contagem,
          },
        });
      })
      .catch((e) => {
        console.warn('Explorer: sem o recorte de ruas', e);
        mapaBase.value = 'ausente';
      });
  }

  // Aparelho que não aguenta o 3D (F1B-08): depois da abertura, se a média ficar abaixo de 8 quadros/s, oferece a
  // versão leve. Não troca sozinho (a pessoa decide); o aviso fica no topo, com o link.
  setTimeout(() => {
    const amostras: number[] = [];
    const t = setInterval(() => {
      if (!cena) return clearInterval(t);
      amostras.push(cena.fps);
      if (amostras.length < 5) return;
      clearInterval(t);
      const media = amostras.reduce((a, b) => a + b, 0) / amostras.length;
      Object.assign(diagnostico, { fpsMedioInicial: Math.round(media * 10) / 10 });
      if (media < 8) lento.value = true;
    }, 1000);
  }, 6000);
}
const lento = ref(false);
const linkLeve = computed(() => {
  const u = new URL(location.href);
  u.searchParams.set('leve', '1');
  return u.pathname + u.search;
});

/** Diagnóstico para os testes e a medição de desempenho (nada pessoal). */
const diagnostico: Record<string, unknown> = {};
Object.defineProperty(window, '__explorer', {
  configurable: true,
  get: () => ({
    estado: estado.value,
    modo: cena?.modo ?? null,
    fps: cena?.fps ?? null,
    metricas: cena?.metricas ?? null,
    quantidade: cena?.quantidade ?? null,
    reproduzindo: cena?.reproduzindo ?? false,
    mapaBase: mapaBase.value,
    selecionado: selecionado.value,
    pose: cena?.poseAtual() ?? null,
    ...diagnostico,
  }),
});

onMounted(async () => {
  const capacidade = avaliarCapacidade(sinaisDoNavegador(rota.leve));
  // A cena (Cesium + God's Eye View, ~1,3 MB) começa a baixar JÁ, junto com os dados da cidade — não depois deles.
  const moduloDaCena = capacidade.tresD ? import('./cena/cena') : null;
  moduloDaCena?.catch(() => undefined); // tratado em montar3d
  try {
    // Sem cidade no endereço (só /explorar/): a primeira cidade aberta ao público.
    if (!rota.cidade) {
      rota.cidade = (await api.cidades(abortar.signal)).items[0]?.slug ?? '';
      if (!rota.cidade) throw new ErroApi(404, '/cities');
      history.replaceState(null, '', `/explorar/${rota.cidade}${location.search}`);
    }
    const c = await api.cidade(rota.cidade, abortar.signal);
    cidade.value = c;
    document.title = `Explorer 3D — ${c.name} — MinhaCidade360`;
    const [cats, p] = await Promise.all([
      api.categorias(rota.cidade, abortar.signal),
      api.pins(rota.cidade, c.bbox, abortar.signal),
    ]);
    categorias.value = cats.items;
    // O pin da API traz o NOME da categoria; camadas e cores usam o slug.
    const slugPorNome = new Map(cats.items.map((k) => [k.name, k.slug]));
    pins.value = p.pins.map((pin) => ({
      ...pin,
      category: pin.category ? (slugPorNome.get(pin.category) ?? pin.category) : null,
    }));
    // A cidade abriu (3D ou modo leve): conta uma abertura (a API descarta cidade de teste ou fechada).
    registrarUso(rota.cidade, 'aberto');
  } catch (e) {
    console.error('Explorer: dados da cidade indisponíveis', e);
    // Cidade fechada (ou tirada do ar) é a mesma resposta em qualquer aparelho: o modo leve não pode parecer
    // "seu aparelho não roda 3D" quando o motivo é a cidade (Etapa 3, teste de fechamento).
    const fechada = e instanceof ErroApi && e.status === 404;
    if (!fechada && !capacidade.tresD) return irParaLeve(MOTIVO_TEXTO[capacidade.motivo]);
    estado.value = 'erro';
    cidadeFechada.value = fechada;
    erro.value = fechada
      ? 'Esta cidade ainda não está aberta ao público.'
      : 'Não foi possível carregar os dados da cidade agora.';
    return;
  }
  if (!capacidade.tresD) return irParaLeve(MOTIVO_TEXTO[capacidade.motivo]);
  estado.value = '3d';
  try {
    await montar3d(cidade.value, pins.value, moduloDaCena ?? import('./cena/cena'));
  } catch (e) {
    // Qualquer falha do 3D cai no caminho leve (o guia), nunca numa tela de erro.
    console.error('Explorer: a visão 3D não abriu', e);
    irParaLeve(MOTIVO_TEXTO.falha);
  }
});

onBeforeUnmount(() => {
  observador.disconnect();
  abortar.abort();
  cena?.destruir();
});
</script>

<template>
  <a class="pular" href="#painel-camadas">Pular para a lista de empresas</a>

  <TelaLeve
    v-if="estado === 'leve'"
    :motivo="motivoLeve"
    :cidade="rota.cidade"
    :nome-cidade="cidade?.name ?? null"
    :pins="pins"
    :categorias="categorias"
    :teste="teste"
  />

  <main v-else-if="estado === 'erro'" id="conteudo" class="erro">
    <h1>Explorer 3D</h1>
    <p role="alert">{{ erro }}</p>
    <p>
      <a class="botao primario" :href="cidadeFechada ? '/' : cidadeNoGuia(rota.cidade)"
        >Voltar ao guia</a
      >
    </p>
  </main>

  <div v-else class="explorer" :style="{ '--altura-topo': `${alturaTopo}px` }">
    <div
      ref="palco"
      class="palco"
      role="application"
      aria-label="Mapa 3D da cidade. Use a lista de empresas para navegar pelo teclado."
    />
    <div ref="creditosCesium" class="visualmente-oculto" />
    <div v-if="estado === '3d' && carregando3d" class="carregando" role="status">
      <span class="giro" aria-hidden="true" />
      <p>Carregando a visão 3D da cidade…</p>
      <p class="nota">
        Na primeira visita baixa cerca de 1,5 MB; depois fica guardado neste aparelho.
      </p>
    </div>

    <div :ref="(el) => medirTopo(el as Element | null)" class="pilha-topo">
      <header class="topo painel">
        <div class="marca">
          <span class="nome">MinhaCidade360 <strong>Explorer</strong></span>
          <h1 class="cidade">{{ cidade?.name ?? 'Carregando…' }}</h1>
        </div>
        <nav class="acoes" aria-label="Ações do Explorer">
          <button
            type="button"
            class="botao"
            :aria-pressed="modo === '2d'"
            :disabled="estado !== '3d'"
            @click="alternarModo"
          >
            {{ modo === '3d' ? 'Ver em 2D' : 'Ver em 3D' }}
          </button>
          <button
            type="button"
            class="botao"
            :aria-pressed="tourAtivo"
            :disabled="!pins.length"
            @click="tour"
          >
            {{ tourAtivo ? 'Parar tour' : 'Tour da cidade' }}
          </button>
          <button type="button" class="botao" @click="compartilhar">Compartilhar visão</button>
          <a class="botao" :href="cidadeNoGuia(rota.cidade)">Voltar ao guia</a>
          <button
            type="button"
            class="botao so-celular"
            :aria-expanded="painelAberto"
            aria-controls="painel-camadas"
            @click="painelAberto = !painelAberto"
          >
            Camadas e lista
          </button>
        </nav>
      </header>

      <p v-if="teste" class="faixa-teste" role="note">
        <span class="selo-teste">DADO DE TESTE</span> Demonstração com empresas fictícias. Nenhuma
        empresa real aparece aqui.
      </p>
      <p v-if="lento" class="faixa-lento" role="status">
        A visão 3D está lenta neste aparelho. <a :href="linkLeve">Usar a versão leve</a>
      </p>
    </div>

    <div id="painel-camadas" class="lateral" :class="{ aberto: painelAberto }" tabindex="-1">
      <PainelCamadas
        :categorias="categorias"
        :pins="pins"
        :ocultas="ocultas"
        :selecionado="selecionado"
        :mapa-base="mapaBase"
        :mostrar-mapa-base="mostrarMapaBase"
        :teste="teste"
        @alternar-categoria="alternarCategoria"
        @todas="todas"
        @escolher="escolher"
        @mapa-base="(v) => ((mostrarMapaBase = v), cena?.mostrarMapaBase(v))"
      />
    </div>

    <div class="inferior">
      <CartaoEmpresa
        v-if="pinSelecionado"
        :pin="pinSelecionado"
        :perfil="perfil"
        :carregando="perfilCarregando"
        :erro="perfilErro"
        :categoria="nomeCategoria(pinSelecionado.category)"
        :cidade="rota.cidade"
        :teste="teste"
        @fechar="fecharCartao"
        @aproximar="
          pinSelecionado && cena?.voarAteEmpresa(pinSelecionado.slug).then(atualizarEndereco)
        "
        @compartilhar="compartilharEmpresa"
      />
      <div v-if="linkCopiado" class="link painel">
        <label>
          {{ rotuloDoLink }}
          <input
            :value="linkCopiado"
            readonly
            @focus="($event.target as HTMLInputElement).select()"
          />
        </label>
      </div>
      <p class="aviso" role="status" aria-live="polite">{{ aviso }}</p>
      <Creditos />
    </div>
  </div>
</template>

<style scoped>
.explorer {
  position: relative;
  height: 100%;
}
.palco {
  position: absolute;
  inset: 0;
}
.carregando {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 16px;
  text-align: center;
  pointer-events: none;
}
.carregando p {
  margin: 0;
}
.carregando .nota {
  font-size: 0.85rem;
  color: var(--texto-suave);
}
.giro {
  width: 36px;
  height: 36px;
  border-radius: 50%;
  border: 3px solid var(--painel-borda);
  border-top-color: var(--destaque);
  animation: giro 1s linear infinite;
}
@keyframes giro {
  to {
    transform: rotate(360deg);
  }
}
.pilha-topo {
  position: absolute;
  top: 12px;
  left: 12px;
  right: 12px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  pointer-events: none;
}
.pilha-topo > * {
  pointer-events: auto;
}
.topo {
  align-self: stretch;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 8px 12px;
  flex-wrap: wrap;
}
.marca {
  display: flex;
  flex-direction: column;
  min-width: 0;
}
.marca .nome {
  font-size: 0.8rem;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: var(--texto-suave);
}
.marca .nome strong {
  color: var(--destaque);
}
.cidade {
  margin: 0;
  font-size: 1.15rem;
}
.acoes {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.faixa-teste {
  margin: 0;
  padding: 6px 12px;
  max-width: 640px;
  border-radius: 8px;
  background: rgba(40, 30, 0, 0.85);
  border: 1px solid var(--aviso);
  font-size: 0.85rem;
  text-align: center;
}
.faixa-lento {
  margin: 0;
  padding: 6px 12px;
  border-radius: 8px;
  background: rgba(10, 20, 36, 0.92);
  border: 1px solid var(--destaque);
  font-size: 0.85rem;
}
.lateral {
  position: absolute;
  top: var(--altura-topo, 150px);
  left: 12px;
  bottom: 70px;
  width: 300px;
  display: flex;
}
.inferior {
  position: absolute;
  right: 12px;
  bottom: 10px;
  width: min(380px, calc(100% - 24px));
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.link {
  padding: 10px 12px;
}
.link label {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 0.85rem;
}
.link input {
  width: 100%;
  padding: 6px 8px;
  border-radius: 6px;
  border: 1px solid var(--painel-borda);
  background: rgba(0, 0, 0, 0.4);
  color: var(--texto);
}
.aviso {
  margin: 0;
  font-size: 0.85rem;
  min-height: 1em;
  text-shadow: 0 1px 3px #000;
}
.so-celular {
  display: none;
}
.erro {
  padding: 24px 16px;
}

@media (max-width: 760px) {
  .pilha-topo {
    top: 8px;
    left: 8px;
    right: 8px;
  }
  .topo {
    padding: 6px 8px;
    gap: 6px;
  }
  .cidade {
    font-size: 0.95rem;
  }
  .marca .nome {
    font-size: 0.7rem;
  }
  .acoes .botao {
    min-height: 36px;
    padding: 6px 10px;
    font-size: 0.85rem;
  }
  .so-celular {
    display: inline-flex;
  }
  .faixa-teste {
    font-size: 0.78rem;
  }
  .lateral {
    display: none;
    top: auto;
    left: 8px;
    right: 8px;
    bottom: 8px;
    width: auto;
    height: 62vh;
    z-index: 5;
  }
  .lateral.aberto {
    display: flex;
  }
  .inferior {
    left: 8px;
    right: 8px;
    width: auto;
    bottom: 64px;
  }
}
</style>
