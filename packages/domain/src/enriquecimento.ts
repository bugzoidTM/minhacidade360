/**
 * Enriquecimento dos candidatos importados (missão de lançamento, Etapa 2 — PRD v1.1, Fase 1C).
 *
 * Tudo aqui é SUGESTÃO para a revisão humana: nada inventa dado comercial, nada publica e nada sobrescreve o
 * que veio da fonte. Puro e determinístico (mesma entrada = mesma saída), testável sem banco.
 *
 *  - `acentuarNome`: devolve os acentos que a Receita costuma tirar ("Clinica" → "Clínica"), por dicionário
 *    fechado; palavra ambígua ("e"/"é", "secretaria"/"secretária") nunca é tocada.
 *  - `atendimentoPorCnae`: se o CNAE indica porta aberta ao público, atendimento com hora marcada, serviço na
 *    casa do cliente ou nenhum atendimento ao consumidor (atacado, obra pesada, cantina privativa…).
 *  - `categoriasPeloNome` / `categoriaSugerida`: o nome contradiz a categoria do CNAE? (CNAE é indício.)
 *  - `sinaisDoNome`: sigla, nome genérico, cara de empresa B2B, PJ de profissional.
 *  - `chaveDeLogradouro` / `chaveDeBairro`: chaves de comparação de endereço (geocodificação).
 *  - `pontuarPrioridade` e `selecionarLista`: ordem da fila e a lista curta (500 perfis, ≥ 10 categorias).
 */
import { foldText } from './text';
import { PILOT_CATEGORIES } from './taxonomy';

// ---------------------------------------------------------------------------------------------------
// 1. Acentos
// ---------------------------------------------------------------------------------------------------

/**
 * Palavras que a Receita grava sem acento e que, sem acento, não existem em português (ou quase nunca aparecem
 * em nome de negócio). Fora daqui: tudo o que for ambíguo — e/é, secretaria/secretária, pais/país, para/pará,
 * avo/avó/avô, Luis/Luís (as duas grafias existem), bebe (verbo) etc.
 */
const PALAVRAS_ACENTUADAS = `
  clínica clínicas policlínica farmácia farmácias comércio construção construções serviço serviços móveis
  eletrônica eletrônicos elétrica elétricas elétrico elétricos mecânica mecânico ótica óptica óculos saúde
  alimentação açaí açougue pão pães café cafés hidráulica hidráulicos cerâmica cerâmicas vidraçaria calçados
  confecções confecção estética cosméticos salão peças automóveis veículos laboratório laboratórios odontológica
  odontológico odontológicos médico médica médicos médicas diagnóstico diagnósticos nutrição pediátrica
  consultório consultórios análises técnica técnico técnicos assistência informática refrigeração climatização
  instalações manutenção soluções distribuição indústria importação exportação gráfica eletrodomésticos
  armazém mercadão atacadão panificação acessórios relógios decoração decorações iluminação colchões
  comunicação educação veterinária veterinário agropecuária pecuária agrícola alumínio imobiliária estúdio
  música ortopédicos ortopédica cirúrgicos farmacêutica manipulação genéricos econômica família região mãe
  irmãos irmãs única único fácil rápido rápida prática prático clássico básico básica ótimo pública público
  cristão cristã fé nazaré belém jerusalém canaã paraná goiás maranhão ceará piauí amapá espírito vitória
  conceição assunção glória rosário graças católica evangélica missão doçaria açúcar maçã limão melão feijão
  três criança crianças hambúrguer japonês chinês árabe empório frigorífico laticínios conveniência picolés
  ginástica dança inglês mármore portão portões louças segurança vigilância câmeras áudio vídeo água gás
  náutica rações ração emergência urgência depilação retífica acústica fotográfica
  são joão josé antônio antônia lúcia mônica ângela ângelo andré mário césar vinícius márcio márcia fábio
  fábia flávio flávia cláudio cláudia sérgio rogério lázaro simões magalhães guimarães gonçalves araújo
  sebastião estêvão jordão falcão romão brandão leão simão adão abraão salomão barão frança lourenço inácio
  acácio tomé noé moisés américo anísio aurélio bárbara cássio célia cícero cecília débora élio emília
  eugênio félix gérson hélio hércules horácio ícaro inês jéssica jônatas júlia júlio júnior lívia lúcio
  marília maurício natália olívia otávio patrícia plínio sílvia sílvio sônia tânia teófilo valéria vânia
  zé zélia letícia tião
  recuperação delícia delícias amazônia própria próprio cópia cópias agropecuário agropecuários eficiência
  energética energético estação universitária universitário topázio automóvel veículo mecânicos peça`;

const ACENTOS: ReadonlyMap<string, string> = new Map(
  PALAVRAS_ACENTUADAS.split(/\s+/)
    .filter(Boolean)
    .map((w) => [foldText(w), w] as const),
);

function mesmaCaixa(modelo: string, palavra: string): string {
  if (modelo.length > 1 && modelo === modelo.toLocaleUpperCase('pt-BR'))
    return palavra.toLocaleUpperCase('pt-BR');
  if (modelo.charAt(0) === modelo.charAt(0).toLocaleUpperCase('pt-BR'))
    return palavra.charAt(0).toLocaleUpperCase('pt-BR') + palavra.slice(1);
  return palavra;
}

/** "Clinica Sao Jose" → { texto: "Clínica São José", trocas: 3 }. Palavra que já tem acento fica como está. */
export function acentuarNome(texto: string): { texto: string; trocas: number } {
  let trocas = 0;
  const saida = texto.replace(/\p{L}+/gu, (palavra) => {
    if (/[^\p{ASCII}]/u.test(palavra)) return palavra;
    const certo = ACENTOS.get(palavra.toLowerCase());
    if (!certo) return palavra;
    trocas += 1;
    return mesmaCaixa(palavra, certo);
  });
  return { texto: saida, trocas };
}

// ---------------------------------------------------------------------------------------------------
// 2. Atendimento ao público (pelo CNAE)
// ---------------------------------------------------------------------------------------------------

/**
 * loja = porta aberta ao público; consultorio = atende no local com hora marcada; no_cliente = o serviço vai
 * até o cliente (pedreiro, eletricista, dedetização); sem_atendimento = não atende o consumidor (atacado, obra
 * pesada, cantina privativa, indústria); incerto = o CNAE não diz.
 */
export const ATENDIMENTOS = [
  'loja',
  'consultorio',
  'no_cliente',
  'sem_atendimento',
  'incerto',
] as const;
export type Atendimento = (typeof ATENDIMENTOS)[number];

/** Prefixo do CNAE → atendimento. Vence o prefixo MAIS LONGO (como na taxonomia). Fonte: CNAE 2.3 (IBGE/Concla). */
const ATENDIMENTO_POR_CNAE: ReadonlyArray<readonly [string, Atendimento]> = [
  // comércio varejista: porta aberta
  ['47', 'loja'],
  ['4530', 'loja'],
  ['4530701', 'sem_atendimento'], // atacado de peças
  ['4530702', 'sem_atendimento'], // atacado de pneus
  ['4530706', 'sem_atendimento'], // representantes comerciais
  ['4541', 'loja'],
  ['4541201', 'sem_atendimento'], // atacado de motocicletas
  ['4541202', 'sem_atendimento'], // atacado de peças de motocicletas
  // oficinas
  ['4520', 'loja'],
  ['4543', 'loja'],
  // alimentação
  ['5611', 'loja'],
  ['5612', 'incerto'], // ambulante: sem ponto fixo
  ['5620101', 'sem_atendimento'], // refeições para empresas
  ['5620102', 'no_cliente'], // bufê para eventos
  ['5620103', 'sem_atendimento'], // cantina privativa
  ['5620104', 'loja'], // comida para levar/entregar
  ['1091101', 'sem_atendimento'], // panificação industrial
  ['1091102', 'loja'], // padaria com produção própria
  // saúde
  ['86', 'consultorio'],
  ['8610', 'loja'], // hospital
  ['8621', 'no_cliente'], // UTI móvel / urgência móvel
  ['8622', 'no_cliente'], // remoção de pacientes
  ['8630506', 'loja'], // vacinação
  ['8640', 'loja'], // laboratório e diagnóstico por imagem
  ['8660', 'sem_atendimento'], // apoio à gestão de saúde
  // hospedagem, beleza, consertos
  ['55', 'loja'],
  ['9602', 'loja'],
  ['95', 'loja'],
  // construção: loja de material x obra
  ['41', 'sem_atendimento'], // incorporação
  ['4120', 'no_cliente'], // construtora de edifícios
  ['42', 'sem_atendimento'], // obras de infraestrutura
  ['43', 'no_cliente'], // serviços especializados de obra
  // serviços técnicos e domésticos
  ['4321', 'no_cliente'],
  ['4322', 'no_cliente'],
  ['4329', 'no_cliente'],
  ['8121', 'no_cliente'],
  ['8122', 'no_cliente'],
  ['8129', 'no_cliente'],
  ['8130', 'no_cliente'],
];

/**
 * Sinais no nome de que a PJ de saúde atende num lugar aberto (e não é só a empresa por onde o profissional
 * fatura plantões e consultas feitas em outro lugar).
 */
const SINAIS_DE_CONSULTORIO = [
  'clinica',
  'clinicas',
  'policlinica',
  'consultorio',
  'consultorios',
  'centro',
  'instituto',
  'laboratorio',
  'hospital',
  'odonto',
  'odontologia',
  'odontologica',
  'dental',
  'fisioterapia',
  'fisio',
  'imagem',
  'diagnostico',
  'diagnosticos',
  'saude',
  'espaco',
  'nucleo',
  'studio',
  'estudio',
  'vacinas',
];

export interface AtendimentoAvaliado {
  atendimento: Atendimento;
  motivo: string;
}

/** Atendimento ao público pelo CNAE (7 dígitos), com o nome como desempate para PJ de profissional de saúde. */
export function atendimentoPorCnae(cnae: string, nome = ''): AtendimentoAvaliado {
  const digitos = cnae.replace(/\D/g, '');
  let melhor: { prefixo: string; atendimento: Atendimento } | null = null;
  for (const [prefixo, atendimento] of ATENDIMENTO_POR_CNAE) {
    if (digitos.startsWith(prefixo) && (melhor === null || prefixo.length > melhor.prefixo.length))
      melhor = { prefixo, atendimento };
  }
  if (!melhor) return { atendimento: 'incerto', motivo: 'cnae_sem_regra' };
  if (melhor.atendimento === 'consultorio') {
    const palavras = new Set(foldText(nome).split(/[^a-z0-9]+/));
    if (!SINAIS_DE_CONSULTORIO.some((s) => palavras.has(s)))
      return { atendimento: 'incerto', motivo: 'pj_de_profissional_sem_sinal_de_consultorio' };
  }
  return { atendimento: melhor.atendimento, motivo: `cnae_${melhor.prefixo}` };
}

// ---------------------------------------------------------------------------------------------------
// 3. Categoria pelo nome
// ---------------------------------------------------------------------------------------------------

/** Expressão (já sem acento, minúscula) → categorias que ela indica. Uma expressão pode servir a duas. */
const EXPRESSOES_DE_CATEGORIA: ReadonlyArray<readonly [string, readonly string[]]> = [
  ...[
    'supermercado',
    'supermercados',
    'mercado',
    'mercadinho',
    'mercearia',
    'minimercado',
    'mini mercado',
    'atacadao',
    'atacarejo',
    'armazem',
    'hipermercado',
    'sacolao',
  ].map((e) => [e, ['supermercados']] as const),
  ...[
    'farmacia',
    'farmacias',
    'drogaria',
    'drogarias',
    'clinica',
    'clinicas',
    'policlinica',
    'laboratorio',
    'consultorio',
    'odonto',
    'odontologia',
    'odontologica',
    'odontologico',
    'dentista',
    'dental',
    'fisioterapia',
    'hospital',
    'medicina',
    'diagnostico',
    'radiologia',
    'oftalmologia',
    'ortopedia',
    'psicologia',
    'fonoaudiologia',
    'vacinas',
  ].map((e) => [e, ['farmacias-e-saude']] as const),
  ...[
    'restaurante',
    'lanchonete',
    'lanches',
    'padaria',
    'panificadora',
    'panificacao',
    'pizzaria',
    'pizza',
    'acai',
    'sorveteria',
    'sorvetes',
    'hamburgueria',
    'burger',
    'churrascaria',
    'espetinho',
    'pastelaria',
    'doceria',
    'confeitaria',
    'cafeteria',
    'acougue',
    'casa de carnes',
    'hortifruti',
    'frutaria',
    'marmitaria',
    'marmitex',
    'bar',
    'boteco',
    'petiscaria',
    'self service',
    'sushi',
    'temakeria',
    'salgados',
    'bolos',
  ].map((e) => [e, ['alimentacao']] as const),
  ...[
    'oficina',
    'mecanica',
    'auto pecas',
    'autopecas',
    'moto pecas',
    'motopecas',
    'borracharia',
    'pneus',
    'funilaria',
    'lanternagem',
    'auto eletrica',
    'lava jato',
    'lavajato',
    'retifica',
    'auto center',
    'autocenter',
    'escapamentos',
    'estetica automotiva',
    'motos',
  ].map((e) => [e, ['oficinas-e-autopecas']] as const),
  ...[
    'material de construcao',
    'materiais de construcao',
    'ferragens',
    'ferragem',
    'tintas',
    'madeireira',
    'vidracaria',
    'vidros',
    'home center',
    'marmoraria',
    'pisos',
    'revestimentos',
    'serralheria',
    'esquadrias',
    'construtora',
    'pre moldados',
  ].map((e) => [e, ['construcao']] as const),
  ...[
    'eletricista',
    'encanador',
    'refrigeracao',
    'climatizacao',
    'ar condicionado',
    'assistencia tecnica',
    'conserto',
    'consertos',
    'chaveiro',
    'dedetizadora',
    'dedetizacao',
    'desentupidora',
    'jardinagem',
    'paisagismo',
  ].map((e) => [e, ['servicos-domesticos-e-tecnicos']] as const),
  ...['celular', 'celulares', 'informatica', 'computadores', 'eletronicos'].map(
    (e) => [e, ['servicos-domesticos-e-tecnicos', 'comercio-geral']] as const,
  ),
  ...[
    'modas',
    'moda',
    'confeccoes',
    'confeccao',
    'boutique',
    'calcados',
    'roupas',
    'jeans',
    'sapataria',
    'lingerie',
    'moda intima',
    'uniformes',
  ].map((e) => [e, ['vestuario']] as const),
  ...[
    'salao',
    'cabeleireiro',
    'cabeleireira',
    'cabeleireiros',
    'barbearia',
    'barber',
    'barbershop',
    'estetica',
    'beleza',
    'cosmeticos',
    'perfumaria',
    'manicure',
    'nail',
    'nails',
    'hair',
    'spa',
    'sobrancelhas',
    'depilacao',
    'maquiagem',
  ].map((e) => [e, ['beleza']] as const),
  ...['hotel', 'pousada', 'motel', 'hostel', 'apart hotel', 'resort'].map(
    (e) => [e, ['hospedagem']] as const,
  ),
  ...[
    'moveis',
    'eletrodomesticos',
    'eletromoveis',
    'papelaria',
    'livraria',
    'presentes',
    'utilidades',
    'variedades',
    'bazar',
    'pet shop',
    'petshop',
    'floricultura',
    'brinquedos',
    'armarinho',
    'tecidos',
    'colchoes',
    'magazine',
    'relojoaria',
    'joalheria',
    'bijuterias',
    'artesanato',
    'embalagens',
    'descartaveis',
    'agropecuaria',
    'racoes',
  ].map((e) => [e, ['comercio-geral']] as const),
];

/**
 * Categorias que o nome indica, pela expressão MAIS LONGA encontrada ("estética automotiva" vence "estética").
 * Vazio quando o nome não diz nada (nome de pessoa, fantasia sem pista) ou quando duas expressões igualmente
 * longas apontam para lados diferentes.
 */
export function categoriasPeloNome(nome: string): string[] {
  const texto = ` ${foldText(nome)
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()} `;
  let melhor: { tamanho: number; categorias: Set<string> } | null = null;
  for (const [expressao, categorias] of EXPRESSOES_DE_CATEGORIA) {
    if (!texto.includes(` ${expressao} `)) continue;
    if (melhor === null || expressao.length > melhor.tamanho)
      melhor = { tamanho: expressao.length, categorias: new Set(categorias) };
    else if (expressao.length === melhor.tamanho)
      for (const c of categorias) melhor.categorias.add(c);
  }
  return melhor ? [...melhor.categorias].sort() : [];
}

/** Sugere outra categoria só quando o nome aponta para UMA categoria e ela difere da do CNAE. */
export function categoriaSugerida(nome: string, categoriaDoCnae: string): string | null {
  const pelonome = categoriasPeloNome(nome);
  if (pelonome.length !== 1 || pelonome.includes(categoriaDoCnae)) return null;
  return pelonome[0] ?? null;
}

// ---------------------------------------------------------------------------------------------------
// 4. Sinais do nome
// ---------------------------------------------------------------------------------------------------

const PALAVRAS_B2B = new Set([
  'distribuidora',
  'distribuicao',
  'distribuidor',
  'atacadista',
  'industria',
  'industrial',
  'transportes',
  'transportadora',
  'logistica',
  'representacoes',
  'representacao',
  'participacoes',
  'holding',
  'consultoria',
  'assessoria',
  'empreendimentos',
  'incorporadora',
  'incorporacoes',
  'administradora',
  'terceirizacao',
  'locacao',
  'engenharia',
  'spe', // sociedade de propósito específico (auditoria de 01/12/2026)
]);
const PALAVRAS_GENERICAS = new Set([
  'comercio',
  'comercial',
  'servicos',
  'servico',
  'loja',
  'lojas',
  'empresa',
  'ltda',
  'me',
  'epp',
  'eireli',
  'cia',
  'varejo',
  'geral',
  'em',
  'de',
  'da',
  'do',
  'das',
  'dos',
  'e',
]);
const PJ_DE_PROFISSIONAL = [
  'servicos medicos',
  'atividades medicas',
  'medicos associados',
  'assistencia medica',
  'servicos de saude',
  'servicos odontologicos',
];

/** Sinais que baixam a prioridade (não excluem: quem decide é a revisão). */
export function sinaisDoNome(nome: string): string[] {
  const texto = foldText(nome)
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  const palavras = texto.split(' ').filter(Boolean);
  const sinais: string[] = [];
  const letras = texto.replace(/[^a-z]/g, '');
  if (letras.length < 4) sinais.push('nome_curto');
  const primeira = palavras[0] ?? '';
  const letrasSoltas = palavras.filter((p) => /^[a-z]$/.test(p)).length;
  // "Dr. Fulano", "Sr. Pastel": título abreviado não é sigla.
  const titulo = /^(dr|dra|drs|sr|sra|srta|st|sto|sta)$/.test(primeira);
  if ((!titulo && /^[b-df-hj-np-tv-z]{2,5}$/.test(primeira)) || letrasSoltas >= 2)
    sinais.push('nome_sigla');
  if (palavras.length > 0 && palavras.every((p) => PALAVRAS_GENERICAS.has(p)))
    sinais.push('nome_generico');
  if (palavras.some((p) => PALAVRAS_B2B.has(p))) sinais.push('nome_b2b');
  if (PJ_DE_PROFISSIONAL.some((e) => ` ${texto} `.includes(` ${e} `)))
    sinais.push('pj_de_profissional');
  return sinais;
}

// ---------------------------------------------------------------------------------------------------
// 5. Chaves de endereço (geocodificação)
// ---------------------------------------------------------------------------------------------------

const TIPOS_DE_LOGRADOURO: Readonly<Record<string, string>> = {
  r: 'rua',
  rua: 'rua',
  av: 'avenida',
  ave: 'avenida',
  avenida: 'avenida',
  tv: 'travessa',
  trav: 'travessa',
  travessa: 'travessa',
  pc: 'praca',
  pca: 'praca',
  praca: 'praca',
  al: 'alameda',
  alameda: 'alameda',
  rod: 'rodovia',
  rodovia: 'rodovia',
  est: 'estrada',
  estr: 'estrada',
  estrada: 'estrada',
  lg: 'largo',
  largo: 'largo',
  bc: 'beco',
  beco: 'beco',
  lad: 'ladeira',
  ladeira: 'ladeira',
  via: 'via',
  anel: 'anel',
  viela: 'viela',
  passagem: 'passagem',
  servidao: 'servidao',
  marginal: 'marginal',
  contorno: 'contorno',
};
const TITULOS: Readonly<Record<string, string>> = {
  pres: 'presidente',
  dr: 'doutor',
  dra: 'doutora',
  prof: 'professor',
  profa: 'professora',
  gov: 'governador',
  sen: 'senador',
  dep: 'deputado',
  pe: 'padre',
  cel: 'coronel',
  cap: 'capitao',
  gen: 'general',
  mal: 'marechal',
  sta: 'santa',
  sto: 'santo',
  eng: 'engenheiro',
  ver: 'vereador',
  pref: 'prefeito',
  ten: 'tenente',
  tte: 'tenente',
  sgt: 'sargento',
  maj: 'major',
  alm: 'almirante',
  n: 'nossa',
  sra: 'senhora',
  nsa: 'nossa senhora',
  jd: 'jardim',
  jds: 'jardim',
  res: 'residencial',
  conj: 'conjunto',
  vl: 'vila',
  pq: 'parque',
  lot: 'loteamento',
  st: 'setor',
};
const NUMERAIS: Readonly<Record<string, string>> = {
  um: '1',
  uma: '1',
  dois: '2',
  duas: '2',
  tres: '3',
  quatro: '4',
  cinco: '5',
  seis: '6',
  sete: '7',
  oito: '8',
  nove: '9',
  dez: '10',
  i: '1',
  ii: '2',
  iii: '3',
  iv: '4',
  v: '5',
  vi: '6',
  vii: '7',
  viii: '8',
  ix: '9',
  x: '10',
  primeiro: '1',
  segundo: '2',
  terceiro: '3',
};
const PALAVRAS_VAZIAS = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'a', 'o']);

function tokensDeEndereco(texto: string): string[] {
  const base = foldText(texto)
    .replace(/\b(br|ba|mg|es)\s*-?\s*(\d{3})\b/g, '$1$2') // "BR 101", "BR-101" → "br101"
    .replace(/(\d)\s*[ªºo°]\b/g, '$1')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  const todos: string[] = [];
  for (const palavra of base.split(' ')) {
    if (!palavra) continue;
    const expandida = TITULOS[palavra] ?? palavra;
    for (const p of expandida.split(' ')) todos.push(NUMERAIS[p] ?? p);
  }
  const saida = todos.filter((p) => !PALAVRAS_VAZIAS.has(p));
  // "Rua A", "Rua E": a letra é o nome da rua, não uma preposição.
  return saida.length > 0 ? saida : todos;
}

export interface ChaveDeLogradouro {
  /** "rua", "avenida"… ou "" quando o texto não diz. */
  tipo: string;
  /** Nome sem tipo, sem acento, sem preposições, abreviações expandidas, números por extenso viram dígitos. */
  nome: string;
}

/** "Av. Pres. Getulio Vargas" e "Avenida Presidente Getúlio Vargas" → { tipo: 'avenida', nome: 'presidente getulio vargas' }. */
export function chaveDeLogradouro(texto: string): ChaveDeLogradouro {
  const tokens = foldText(texto)
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);
  let tipo = '';
  // A Receita às vezes repete o tipo ("RUA" + "RUA SAO PAULO"): consome todos os tipos do começo.
  while (tokens.length > 1 && TIPOS_DE_LOGRADOURO[tokens[0]!]) {
    tipo ||= TIPOS_DE_LOGRADOURO[tokens[0]!]!;
    tokens.shift();
  }
  return { tipo, nome: tokensDeEndereco(tokens.join(' ')).join(' ') };
}

/** "Jd. Liberdade II", "Jardim Liberdade Dois" → "jardim liberdade 2"; "Bairro Centro" → "centro". */
export function chaveDeBairro(texto: string): string {
  const tokens = tokensDeEndereco(texto);
  while (tokens.length > 1 && (tokens[0] === 'bairro' || tokens[0] === 'loteamento'))
    tokens.shift();
  return tokens.join(' ');
}

// ---------------------------------------------------------------------------------------------------
// 6. Prioridade e lista curta
// ---------------------------------------------------------------------------------------------------

/** Nível da sugestão de localização (ver o geocodificador do ETL). */
export const NIVEIS_GEO = ['oficial', 'poi', 'rua_bairro', 'rua', 'bairro'] as const;
export type NivelGeo = (typeof NIVEIS_GEO)[number];

const PESO_ATENDIMENTO: Readonly<Record<Atendimento, number>> = {
  loja: 40,
  consultorio: 28,
  no_cliente: 14,
  incerto: 8,
  sem_atendimento: 0,
};
/** Procura do consumidor no dia a dia (PRD 2.1). Categoria fora da lista vale 5. */
const PESO_CATEGORIA: Readonly<Record<string, number>> = {
  alimentacao: 12,
  supermercados: 12,
  'farmacias-e-saude': 12,
  beleza: 9,
  'oficinas-e-autopecas': 9,
  vestuario: 8,
  'comercio-geral': 8,
  construcao: 7,
  'servicos-domesticos-e-tecnicos': 7,
  hospedagem: 7,
};
const PESO_GEO: Readonly<Record<NivelGeo, number>> = {
  oficial: 15,
  poi: 13,
  rua_bairro: 12,
  rua: 6,
  bairro: 3,
};
const PENALIDADES: Readonly<Record<string, number>> = {
  nome_b2b: -20,
  pj_de_profissional: -12,
  nome_generico: -10,
  nome_sigla: -8,
  possivel_duplicidade: -8,
  nome_curto: -5,
  categoria_divergente: -3,
};

export interface EntradaDePrioridade {
  atendimento: Atendimento;
  categoria: string;
  nivelGeo: NivelGeo | null;
  temNumero: boolean;
  temEnderecoPublicavel: boolean;
  /** true quando o nome exibido veio do nome fantasia (há uma marca pública). */
  temNomeFantasia: boolean;
  /** Data de início de atividade (AAAA-MM-DD) e a data de referência, para a nota ser determinística. */
  inicioAtividade: string | null;
  hoje: string;
  /** Sinais do nome e do importador (filial, possivel_duplicidade, categoria_divergente…). */
  sinais: readonly string[];
  /** Encontrado ativo numa fonte oficial (ex.: CNES) com o mesmo CNPJ. */
  verificado?: boolean;
}

export interface Prioridade {
  /** 0 a 100. */
  pontos: number;
  /** "atendimento:loja+40", "nome_b2b-20"… na ordem em que entraram. */
  motivos: string[];
}

/** Nota da fila: quem mais ajuda o consumidor e menos trabalho dá para confirmar vem primeiro. */
export function pontuarPrioridade(e: EntradaDePrioridade): Prioridade {
  const motivos: string[] = [];
  let pontos = 0;
  const somar = (motivo: string, valor: number) => {
    if (valor === 0) return;
    pontos += valor;
    motivos.push(`${motivo}${valor > 0 ? '+' : ''}${valor}`);
  };
  somar(`atendimento:${e.atendimento}`, PESO_ATENDIMENTO[e.atendimento]);
  somar(`categoria:${e.categoria}`, PESO_CATEGORIA[e.categoria] ?? 5);
  if (e.nivelGeo) somar(`local:${e.nivelGeo}`, PESO_GEO[e.nivelGeo]);
  if (e.temNumero) somar('numero', 4);
  if (e.temEnderecoPublicavel) somar('endereco_publicavel', 4);
  if (e.temNomeFantasia) somar('nome_fantasia', 8);
  if (e.verificado) somar('verificado_fonte_oficial', 6);
  if (e.inicioAtividade) {
    const anos =
      (Date.parse(`${e.hoje}T00:00:00Z`) - Date.parse(`${e.inicioAtividade}T00:00:00Z`)) /
      (365.25 * 86_400_000);
    somar('antiguidade', anos >= 5 ? 6 : anos >= 2 ? 4 : anos >= 1 ? 2 : 0);
  }
  for (const sinal of [...new Set(e.sinais)].sort()) {
    const valor = PENALIDADES[sinal];
    if (valor) somar(sinal, valor);
  }
  return { pontos: Math.max(0, Math.min(100, pontos)), motivos };
}

export interface ItemDaLista {
  chave: string;
  categoria: string;
  pontos: number;
  atendimento: Atendimento;
  sinais: readonly string[];
  /** Conferido em fonte oficial (mesmo CNPJ, cadastro ativo — ex.: CNES). */
  verificado?: boolean;
}

export interface OpcoesDaLista {
  total: number;
  /** Mínimo por categoria (quando houver itens elegíveis suficientes). */
  minimoPorCategoria: number;
  /** Teto por categoria, para a lista não virar "só farmácia". */
  maximoPorCategoria: number;
  /** Nota mínima para entrar. */
  notaMinima: number;
}

/** Itens que não entram na lista curta, qualquer que seja a nota. */
const FORA_DA_LISTA = new Set(['nome_b2b', 'possivel_duplicidade', 'nome_generico']);

/**
 * Lista curta para revisão prioritária (a lista de lançamento). Ordem de entrada:
 *  0. quem foi VERIFICADO em fonte oficial (mesmo CNPJ, cadastro ativo): é o cadastro mais confiável que temos, e a
 *     meta da missão F1C pede ≥ 100 verificados na lista. Não conta no teto da categoria (o teto existe para a NOTA
 *     alta não virar "só farmácia"; verificação é outra régua);
 *  1. o mínimo de cada categoria (melhores notas);
 *  2. o resto por nota, respeitando o teto por categoria (só os não verificados contam no teto).
 * As exclusões (não atende o consumidor, nome B2B, duplicidade, nome genérico) e a nota mínima valem para todos.
 * Determinística (desempate pela chave). Não publica nada: é a ordem da fila de revisão.
 */
export function selecionarLista<T extends ItemDaLista>(itens: readonly T[], o: OpcoesDaLista): T[] {
  const elegiveis = itens
    .filter(
      (i) =>
        i.pontos >= o.notaMinima &&
        i.atendimento !== 'sem_atendimento' &&
        !i.sinais.some((s) => FORA_DA_LISTA.has(s)),
    )
    .sort((a, b) => b.pontos - a.pontos || a.chave.localeCompare(b.chave));
  const escolhidos = new Set<T>();
  const porCategoria = new Map<string, number>(); // todos (para o mínimo)
  const noTeto = new Map<string, number>(); // só os não verificados (para o teto)
  const pegar = (i: T) => {
    escolhidos.add(i);
    porCategoria.set(i.categoria, (porCategoria.get(i.categoria) ?? 0) + 1);
    if (!i.verificado) noTeto.set(i.categoria, (noTeto.get(i.categoria) ?? 0) + 1);
  };
  for (const i of elegiveis) {
    if (escolhidos.size >= o.total) break;
    if (i.verificado) pegar(i);
  }
  for (const i of elegiveis) {
    if (escolhidos.size >= o.total) break;
    if (!escolhidos.has(i) && (porCategoria.get(i.categoria) ?? 0) < o.minimoPorCategoria) pegar(i);
  }
  for (const i of elegiveis) {
    if (escolhidos.size >= o.total) break;
    if (!escolhidos.has(i) && (noTeto.get(i.categoria) ?? 0) < o.maximoPorCategoria) pegar(i);
  }
  return elegiveis.filter((i) => escolhidos.has(i));
}

/** Para a interface: nome legível das categorias do piloto. */
export const NOME_DA_CATEGORIA: ReadonlyMap<string, string> = new Map(
  PILOT_CATEGORIES.map((c) => [c.slug, c.name]),
);

// ---------------------------------------------------------------------------------------------------
// 7. Termos de atividade (busca)
// ---------------------------------------------------------------------------------------------------

/**
 * Prefixo do CNAE → palavras com que o consumidor procura essa atividade. Entram na busca com peso acima da
 * categoria inteira: quem procura "dentista" acha o consultório odontológico antes das outras clínicas, que
 * dividem a mesma categoria. Vence o prefixo MAIS LONGO. Só a atividade declarada no CNPJ — nada inventado.
 */
const TERMOS_POR_CNAE: ReadonlyArray<readonly [string, string]> = [
  // alimentação
  ['5611201', 'restaurante self service comida almoço'],
  ['5611203', 'lanchonete lanches sanduíche salgados sucos pastelaria'],
  ['5611204', 'bar boteco petiscos'],
  ['5611205', 'bar com música choperia'],
  ['5612', 'comida de rua'],
  ['5620102', 'bufê festas eventos'],
  ['5620104', 'marmitex marmita quentinha comida caseira entrega'],
  ['1091102', 'padaria confeitaria pães bolos'],
  ['4721102', 'padaria confeitaria pães'],
  ['4721103', 'laticínios frios queijos'],
  ['4721104', 'doces balas bombons chocolates'],
  ['4722901', 'açougue carnes'],
  ['4722902', 'peixaria peixes frutos do mar'],
  ['4723700', 'bebidas cerveja depósito de bebidas'],
  ['4724500', 'hortifrúti frutas verduras legumes sacolão'],
  // supermercados
  ['4711301', 'hipermercado'],
  ['4711302', 'supermercado'],
  ['4712100', 'mercearia mercadinho minimercado armazém'],
  // farmácias e saúde
  ['4771701', 'farmácia drogaria remédios'],
  ['4771702', 'farmácia de manipulação manipulados'],
  ['4771703', 'homeopatia farmácia homeopática'],
  ['4771704', 'farmácia veterinária agropecuária ração'],
  ['8610', 'hospital pronto atendimento'],
  ['8630501', 'clínica médica cirurgia'],
  ['8630502', 'clínica médica exames'],
  ['8630503', 'consultório médico consulta médica'],
  ['8630504', 'dentista odontologia consultório odontológico'],
  ['8630506', 'vacinação vacinas'],
  ['8640', 'exames diagnóstico por imagem ultrassom raio x'],
  ['8640202', 'laboratório de análises clínicas exames de sangue'],
  ['8650001', 'enfermagem'],
  ['8650002', 'nutricionista nutrição'],
  ['8650003', 'psicólogo psicologia terapia'],
  ['8650004', 'fisioterapia fisioterapeuta'],
  ['8650005', 'terapia ocupacional'],
  ['8650006', 'fonoaudiologia fonoaudiólogo'],
  ['8690903', 'acupuntura'],
  ['8690904', 'podologia podólogo'],
  // oficinas e autopeças
  ['4520001', 'oficina mecânica mecânico conserto de carro'],
  ['4520002', 'funilaria lanternagem pintura de carro'],
  ['4520003', 'auto elétrica eletricista de carro'],
  ['4520004', 'alinhamento balanceamento'],
  ['4520005', 'lava jato lavagem de carro lava rápido'],
  ['4520006', 'borracharia pneus'],
  ['4520007', 'acessórios automotivos som automotivo insulfilm'],
  ['4520008', 'capotaria estofamento de carro'],
  ['4530703', 'auto peças autopeças peças para carro'],
  ['4530704', 'peças usadas'],
  ['4530705', 'pneus'],
  ['4541203', 'motos motocicletas'],
  ['4541204', 'motos usadas'],
  ['4541205', 'moto peças peças para moto'],
  ['4541206', 'moto peças peças para moto'],
  ['4541207', 'moto peças usadas'],
  ['4543900', 'oficina de motos mecânica de motos'],
  // construção
  ['4741500', 'tintas'],
  ['4742300', 'material elétrico'],
  ['4743100', 'vidraçaria vidros'],
  ['4744001', 'ferragens ferramentas'],
  ['4744002', 'madeireira madeira'],
  ['4744003', 'material hidráulico'],
  ['4744004', 'areia pedra cimento'],
  ['4744005', 'material de construção'],
  ['4744006', 'pedras revestimento mármore granito'],
  ['4744099', 'material de construção'],
  ['4120400', 'construtora construção civil'],
  ['4399103', 'pedreiro obras reforma'],
  ['4330404', 'pintor pintura de parede'],
  ['4330403', 'gesso drywall'],
  ['4330405', 'pisos revestimentos'],
  // serviços domésticos e técnicos
  ['4321500', 'eletricista instalação elétrica'],
  ['4322301', 'encanador hidráulica'],
  ['4322302', 'ar condicionado refrigeração climatização'],
  ['9511800', 'conserto de computador informática assistência técnica'],
  ['9512600', 'conserto de celular assistência técnica de celular'],
  ['9521500', 'conserto de eletrodomésticos assistência técnica'],
  ['9529101', 'sapateiro conserto de sapatos'],
  ['9529102', 'chaveiro'],
  ['9529103', 'relojoeiro conserto de relógios'],
  ['9529104', 'conserto de bicicletas'],
  ['9529105', 'estofaria reforma de móveis'],
  ['8121400', 'limpeza'],
  ['8122200', 'dedetização desratização'],
  ['8130300', 'jardinagem paisagismo jardineiro'],
  // vestuário
  ['4781400', 'loja de roupas roupa moda vestuário confecção'],
  ['4782201', 'calçados sapatos tênis sandálias'],
  ['4782202', 'bolsas malas'],
  // beleza
  ['9602501', 'salão de beleza cabeleireiro barbearia corte de cabelo manicure'],
  ['9602502', 'estética depilação sobrancelha massagem'],
  ['4772500', 'cosméticos perfumaria maquiagem'],
  // hospedagem
  ['5510801', 'hotel'],
  ['5510802', 'apart hotel'],
  ['5510803', 'motel'],
  ['5590601', 'albergue hostel'],
  ['5590603', 'pensão'],
  ['5590699', 'pousada hospedagem'],
  // comércio geral
  ['4713', 'loja de departamentos variedades'],
  ['4751201', 'informática computadores'],
  ['4752100', 'celulares telefonia'],
  ['4753900', 'eletrodomésticos'],
  ['4754701', 'móveis'],
  ['4754702', 'colchões'],
  ['4754703', 'iluminação lustres'],
  ['4755501', 'tecidos'],
  ['4755502', 'armarinho aviamentos'],
  ['4755503', 'cama mesa e banho'],
  ['4756300', 'instrumentos musicais'],
  ['4759899', 'utilidades domésticas'],
  ['4761001', 'livraria livros'],
  ['4761003', 'papelaria'],
  ['4763601', 'brinquedos'],
  ['4763602', 'artigos esportivos'],
  ['4763603', 'bicicletas'],
  ['4763604', 'pesca'],
  ['4783101', 'joalheria joias'],
  ['4783102', 'relojoaria relógios'],
  ['4789001', 'artesanato lembranças'],
  ['4789002', 'floricultura flores plantas'],
  ['4789004', 'pet shop ração animais'],
  ['4789005', 'produtos de limpeza'],
  ['4789099', 'variedades presentes'],
];

/** Termos de busca da atividade declarada (CNAE de 7 dígitos); null quando não há termos específicos. */
export function termosDaAtividade(cnae: string): string | null {
  const digitos = cnae.replace(/\D/g, '');
  let melhor: readonly [string, string] | null = null;
  for (const par of TERMOS_POR_CNAE)
    if (digitos.startsWith(par[0]) && (melhor === null || par[0].length > melhor[0].length))
      melhor = par;
  return melhor?.[1] ?? null;
}
