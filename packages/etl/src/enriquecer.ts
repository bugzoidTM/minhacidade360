/**
 * Enriquecimento dos candidatos (missão de lançamento, Etapa 2). Entrada: o resultado do pipeline (mesma carga
 * do CNPJ) e, opcionalmente, o índice do recorte do OSM. Saída: uma SUGESTÃO por candidato — nome com acentos,
 * categoria que o nome indica, atendimento ao público, local aproximado, sinais e nota de prioridade — e a lista
 * curta para a revisão começar pelo que mais ajuda o consumidor.
 *
 * Não grava no banco (a gravação é `persistirEnriquecimento`) e não publica nada. O resumo só tem contagens:
 * é o que pode sair da VPS para o relatório. Os registros por empresa ficam em arquivo privado na VPS.
 */
import {
  acentuarNome,
  atendimentoPorCnae,
  categoriaSugerida,
  pontuarPrioridade,
  selecionarLista,
  sinaisDoNome,
  termosDaAtividade,
  type Atendimento,
} from '@mc360/domain';
import type { RegistroOficial } from './fonte-oficial';
import type { IndiceGeo, SugestaoDeLocal } from './geocodificador';
import type { Candidate } from './pipeline';

export interface Enriquecimento {
  cnpj: string;
  slug: string;
  nome: string;
  categoria: string;
  cnae: string;
  /** Palavras de busca da atividade do CNAE (índice da busca, não aparece ao visitante). */
  termos: string | null;
  /** Nome com os acentos devolvidos; null quando nada mudou. */
  nomeSugerido: string | null;
  categoriaSugerida: string | null;
  atendimento: Atendimento;
  atendimentoMotivo: string;
  sinais: string[];
  /** Logradouro e bairro com acentos devolvidos (null quando nada mudou). */
  logradouroSugerido: string | null;
  bairroSugerido: string | null;
  local: SugestaoDeLocal | null;
  /** Verificado por fonte oficial (mesmo CNPJ, cadastro ativo); null = não verificado. */
  verificacao: { fonte: RegistroOficial['fonte']; ref: string } | null;
  prioridade: number;
  motivos: string[];
  /** Posição na lista curta (1 = primeiro a revisar); null = fora da lista. */
  lista: number | null;
}

export interface OpcoesDeEnriquecimento {
  indice: IndiceGeo | null;
  /** Fontes oficiais de verificação, por CNPJ (ex.: CNES). */
  oficiais?: ReadonlyMap<string, RegistroOficial>;
  /** Data de referência (AAAA-MM-DD) para a antiguidade: deixa a saída determinística. */
  hoje: string;
  lista: {
    total: number;
    minimoPorCategoria: number;
    maximoPorCategoria: number;
    notaMinima: number;
  };
}

export const LISTA_PADRAO = {
  total: 500,
  minimoPorCategoria: 20,
  maximoPorCategoria: 110,
  notaMinima: 35,
};

const contar = (m: Map<string, number>, k: string, n = 1) => m.set(k, (m.get(k) ?? 0) + n);
const objeto = (m: Map<string, number>) =>
  Object.fromEntries([...m.entries()].sort(([a], [b]) => a.localeCompare(b)));

export function enriquecerCandidatos(
  candidatos: readonly Candidate[],
  o: OpcoesDeEnriquecimento,
): Enriquecimento[] {
  const itens: Enriquecimento[] = candidatos.map((c) => {
    const acentuado = acentuarNome(c.name);
    const { atendimento, motivo } = atendimentoPorCnae(c.cnae, c.name);
    const outraCategoria = categoriaSugerida(c.name, c.categorySlug);
    const sinais = [...new Set([...c.flags, ...sinaisDoNome(c.name)])];
    if (outraCategoria) sinais.push('categoria_divergente');
    // Endereço não publicável (possível residência) não vira pin, nem sugerido.
    const oficial = o.oficiais?.get(c.cnpj) ?? null;
    const localOsm =
      c.address && o.indice
        ? o.indice.geocodificar({
            logradouro: c.address.street,
            bairro: c.address.neighborhood,
            nome: c.name,
          })
        : null;
    // Coordenada do cadastro oficial vence a do recorte (o endereço publicável continua exigido).
    const local: SugestaoDeLocal | null =
      c.address && oficial?.ponto
        ? {
            ...oficial.ponto,
            nivel: 'oficial',
            confianca: 'alta',
            raioM: 50,
            metodo: localOsm ? `${oficial.fonte}(osm:${localOsm.nivel})` : oficial.fonte,
            fonte: oficial.fonte,
          }
        : localOsm;
    const rua = c.address?.street ? acentuarNome(c.address.street) : null;
    const bairro = c.address?.neighborhood ? acentuarNome(c.address.neighborhood) : null;
    const nota = pontuarPrioridade({
      atendimento,
      categoria: c.categorySlug,
      nivelGeo: local?.nivel ?? null,
      temNumero: Boolean(c.address?.number),
      temEnderecoPublicavel: c.address !== null,
      temNomeFantasia: c.nameSource === 'nome_fantasia',
      inicioAtividade: c.startedAt,
      hoje: o.hoje,
      sinais,
      verificado: oficial !== null,
    });
    return {
      cnpj: c.cnpj,
      slug: c.slug,
      nome: c.name,
      categoria: c.categorySlug,
      cnae: c.cnae,
      termos: termosDaAtividade(c.cnae),
      nomeSugerido: acentuado.trocas > 0 ? acentuado.texto : null,
      categoriaSugerida: outraCategoria,
      atendimento,
      atendimentoMotivo: motivo,
      sinais: sinais.sort(),
      logradouroSugerido: rua && rua.trocas > 0 ? rua.texto : null,
      bairroSugerido: bairro && bairro.trocas > 0 ? bairro.texto : null,
      local,
      verificacao: oficial ? { fonte: oficial.fonte, ref: oficial.ref } : null,
      prioridade: nota.pontos,
      motivos: nota.motivos,
      lista: null,
    };
  });
  const lista = selecionarLista(
    itens.map((i) => ({
      ...i,
      chave: i.cnpj,
      pontos: i.prioridade,
      verificado: i.verificacao !== null,
    })),
    o.lista,
  );
  const posicao = new Map(lista.map((i, n) => [i.cnpj, n + 1]));
  return itens.map((i) => ({ ...i, lista: posicao.get(i.cnpj) ?? null }));
}

export interface ResumoDoEnriquecimento {
  total: number;
  atendimento: Record<string, number>;
  local: { nivel: Record<string, number>; confianca: Record<string, number>; semSugestao: number };
  verificados: Record<string, number>;
  nomesAcentuados: number;
  enderecosAcentuados: number;
  categoriasDivergentes: Record<string, number>;
  sinais: Record<string, number>;
  notas: Record<string, number>;
  porCategoria: Record<
    string,
    { candidatos: number; naLista: number; notaMedia: number; comLocal: number; loja: number }
  >;
  lista: {
    total: number;
    categorias: number;
    porCategoria: Record<string, number>;
    atendimento: Record<string, number>;
    nivelDoLocal: Record<string, number>;
    notaMinima: number;
  };
}

/** Só contagens — nenhum nome, CNPJ ou endereço. */
export function resumirEnriquecimento(itens: readonly Enriquecimento[]): ResumoDoEnriquecimento {
  const atendimento = new Map<string, number>();
  const nivel = new Map<string, number>();
  const confianca = new Map<string, number>();
  const divergentes = new Map<string, number>();
  const sinais = new Map<string, number>();
  const notas = new Map<string, number>();
  const verificados = new Map<string, number>();
  const porCategoria = new Map<
    string,
    { candidatos: number; naLista: number; soma: number; comLocal: number; loja: number }
  >();
  const listaCat = new Map<string, number>();
  const listaAt = new Map<string, number>();
  const listaNivel = new Map<string, number>();
  let semLocal = 0;
  let nomes = 0;
  let enderecos = 0;
  let notaMinima = 100;
  for (const i of itens) {
    contar(atendimento, i.atendimento);
    if (i.local) {
      contar(nivel, i.local.nivel);
      contar(confianca, i.local.confianca);
    } else semLocal += 1;
    if (i.nomeSugerido) nomes += 1;
    if (i.verificacao) contar(verificados, i.verificacao.fonte);
    if (i.logradouroSugerido || i.bairroSugerido) enderecos += 1;
    if (i.categoriaSugerida) contar(divergentes, `${i.categoria}→${i.categoriaSugerida}`);
    for (const s of i.sinais) contar(sinais, s);
    const faixa = Math.min(90, Math.floor(i.prioridade / 10) * 10);
    contar(notas, `${String(faixa).padStart(2, '0')}-${faixa + 9}`);
    const c = porCategoria.get(i.categoria) ?? {
      candidatos: 0,
      naLista: 0,
      soma: 0,
      comLocal: 0,
      loja: 0,
    };
    c.candidatos += 1;
    c.soma += i.prioridade;
    if (i.local) c.comLocal += 1;
    if (i.atendimento === 'loja') c.loja += 1;
    if (i.lista !== null) {
      c.naLista += 1;
      contar(listaCat, i.categoria);
      contar(listaAt, i.atendimento);
      contar(listaNivel, i.local?.nivel ?? 'sem_local');
      notaMinima = Math.min(notaMinima, i.prioridade);
    }
    porCategoria.set(i.categoria, c);
  }
  const naLista = itens.filter((i) => i.lista !== null).length;
  return {
    total: itens.length,
    atendimento: objeto(atendimento),
    local: { nivel: objeto(nivel), confianca: objeto(confianca), semSugestao: semLocal },
    verificados: objeto(verificados),
    nomesAcentuados: nomes,
    enderecosAcentuados: enderecos,
    categoriasDivergentes: objeto(divergentes),
    sinais: objeto(sinais),
    notas: objeto(notas),
    porCategoria: Object.fromEntries(
      [...porCategoria.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, v]) => [
          k,
          {
            candidatos: v.candidatos,
            naLista: v.naLista,
            notaMedia: Math.round((v.soma / v.candidatos) * 10) / 10,
            comLocal: v.comLocal,
            loja: v.loja,
          },
        ]),
    ),
    lista: {
      total: naLista,
      categorias: listaCat.size,
      porCategoria: objeto(listaCat),
      atendimento: objeto(listaAt),
      nivelDoLocal: objeto(listaNivel),
      notaMinima: naLista ? notaMinima : 0,
    },
  };
}

const tabela = (titulo: string, dados: Record<string, number>) =>
  [
    `| ${titulo} | Quantidade |`,
    '|---|---:|',
    ...Object.entries(dados).map(([k, v]) => `| ${k} | ${v} |`),
  ].join('\n');

/** Resumo legível (Markdown) — só contagens. */
export function resumoEmMarkdown(r: ResumoDoEnriquecimento, cabecalho: string): string {
  return [
    `# Enriquecimento dos candidatos — ${cabecalho}`,
    '',
    `Candidatos: **${r.total}**. Lista curta: **${r.lista.total}** em **${r.lista.categorias}** categorias (nota mínima ${r.lista.notaMinima}).`,
    `Verificados por fonte oficial: ${
      Object.entries(r.verificados)
        .map(([k, v]) => `${k} ${v}`)
        .join(', ') || 'nenhum'
    }.`,
    `Nomes com acentos devolvidos: ${r.nomesAcentuados}. Endereços com acentos devolvidos: ${r.enderecosAcentuados}. Sem sugestão de local: ${r.local.semSugestao}.`,
    '',
    '## Atendimento ao público (pelo CNAE)',
    tabela('Atendimento', r.atendimento),
    '',
    '## Sugestão de local (recorte do OSM)',
    tabela('Nível', r.local.nivel),
    '',
    tabela('Confiança', r.local.confianca),
    '',
    '## Por categoria',
    '| Categoria | Candidatos | Na lista | Nota média | Com local | Loja |',
    '|---|---:|---:|---:|---:|---:|',
    ...Object.entries(r.porCategoria).map(
      ([k, v]) =>
        `| ${k} | ${v.candidatos} | ${v.naLista} | ${v.notaMedia} | ${v.comLocal} | ${v.loja} |`,
    ),
    '',
    '## Lista curta',
    tabela('Atendimento', r.lista.atendimento),
    '',
    tabela('Nível do local', r.lista.nivelDoLocal),
    '',
    '## Sinais',
    tabela('Sinal', r.sinais),
    '',
    '## Categoria que o nome indica (diferente da do CNAE)',
    tabela('De → para', r.categoriasDivergentes),
    '',
    '## Distribuição das notas',
    tabela('Faixa', r.notas),
    '',
  ].join('\n');
}
