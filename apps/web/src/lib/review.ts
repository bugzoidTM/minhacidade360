/** Tipos, rótulos e utilitários da revisão de candidatos, duplicidades e dados cadastrais (espelham a API, F1-06c). */

export interface CategoryOption {
  slug: string;
  name: string;
}
export interface Overview {
  city: {
    slug: string;
    name: string;
    uf: string;
    status: string;
    public: boolean;
    /** Administrador: pode abrir e tirar a cidade do ar (F1-06d). */
    canManage: boolean;
  };
  counts: { toReview: number; approved: number; published: number; duplicates: number };
  categories: CategoryOption[];
}

/** "prioridade" = a fila do enriquecimento (lista curta primeiro, depois a nota); "revisar" = ordem de chegada. */
export type CandidateFilter = 'prioridade' | 'revisar' | 'aprovados';
export interface CandidateAddress {
  street: string | null;
  number: string | null;
  complement: string | null;
  neighborhood: string | null;
  postalCode: string | null;
  visibility: 'publica' | 'privada';
}
export interface CandidateItem {
  id: string;
  slug: string;
  name: string;
  status: string;
  cnpj: string | null;
  source: string;
  flags: string[];
  approvedAt: string | null;
  category: { slug: string; name: string | null } | null;
  address: CandidateAddress | null;
  hasPin: boolean;
  publicContacts: number;
  privateContacts: number;
  openDuplicates: number;
  suppressed: boolean;
  createdAt: string;
}

/** O que o enriquecimento (Etapa 2) diz de um candidato na fila. Nada disso foi aplicado ao cadastro. */
export interface QueueEnrichment {
  priority: number;
  shortlistRank: number | null;
  verifiedBy: string | null;
  publicService: string;
  signals: string[];
  suggests: {
    name: boolean;
    category: boolean;
    location: { level: string; confidence: string } | null;
  };
}
export interface QueueItem extends CandidateItem {
  enrichment: QueueEnrichment | null;
}

/** Sugestões completas de um candidato (dados cadastrais da moderação). */
export interface Suggestions {
  sourceVersion: string;
  computedAt: string;
  cnae: string;
  publicService: string;
  publicServiceReason: string;
  priority: number;
  priorityReasons: string[];
  signals: string[];
  shortlistRank: number | null;
  verification: { source: string; ref: string } | null;
  name: string | null;
  category: { slug: string; name: string | null } | null;
  street: string | null;
  neighborhood: string | null;
  location: {
    lat: number;
    lng: number;
    level: string;
    confidence: string;
    radiusM: number;
    method: string | null;
    source: string;
  } | null;
}

export const PUBLIC_SERVICE_LABEL: Record<string, string> = {
  loja: 'Porta aberta ao público',
  consultorio: 'Atende no local, com hora marcada',
  no_cliente: 'Vai até o cliente',
  sem_atendimento: 'Não atende o consumidor (atacado, obra, indústria)',
  incerto: 'Atendimento ao público incerto',
};
export const GEO_LEVEL_LABEL: Record<string, string> = {
  oficial: 'coordenada do cadastro oficial',
  poi: 'ponto do OpenStreetMap com o mesmo nome',
  rua_bairro: 'rua perto do bairro informado',
  rua: 'rua (o bairro não ajudou)',
  bairro: 'só o bairro',
};
export const CONFIDENCE_LABEL: Record<string, string> = {
  alta: 'confiança alta',
  media: 'confiança média',
  baixa: 'confiança baixa',
};
export const OFFICIAL_SOURCE_LABEL: Record<string, string> = {
  cnes: 'CNES (Ministério da Saúde)',
};
export const publicServiceLabel = (s: string) => PUBLIC_SERVICE_LABEL[s] ?? s.replace(/_/g, ' ');

export type DuplicateStatus = 'aberta' | 'mesma_empresa' | 'distintas';
export interface DuplicateSide {
  id: string;
  slug: string;
  name: string;
  status: string;
  claim: string;
  cnpj: string | null;
  source: string;
  category: string | null;
  address: CandidateAddress | null;
  hasPin: boolean;
  phones: string[];
  responsible: boolean;
  createdAt: string;
}
export interface DuplicateItem {
  id: string;
  status: DuplicateStatus;
  score: number;
  reasons: string[];
  decisionReason: string | null;
  keptId: string | null;
  createdAt: string;
  decidedAt: string | null;
  a: DuplicateSide;
  b: DuplicateSide;
}

export interface CoreData {
  name: string;
  cnpj: string | null;
  source: string;
  importFlags: string[];
  approvedAt: string | null;
  category: string | null;
  address: CandidateAddress | null;
  location: { lat: number; lng: number; precision: string } | null;
  categoryOptions: CategoryOption[];
  /** Sugestões do enriquecimento; null quando não há. */
  suggestions?: Suggestions | null;
}

export interface OpeningPreview {
  status: string;
  approved: number;
  ready: number;
  published: number;
  toReview: number;
  problems: { slug: string; name: string; reason: string }[];
}
export interface OpeningResult {
  status: string;
  published: number;
  refused: { slug: string; name: string; reason: string }[];
}
/** Por que um perfil aprovado fica de fora na abertura da cidade. */
export const OPEN_PROBLEM_LABEL: Record<string, string> = {
  suprimido: 'Cadastro suprimido (não pode ir ao ar)',
  sem_categoria: 'Sem categoria',
  sem_conteudo: 'Sem endereço nem contato público',
  recusado_pela_guarda: 'Recusado pelas regras de publicação',
};

/** Sinais que o importador deixou para a revisão (nunca aparecem ao visitante). */
export const FLAG_LABEL: Record<string, string> = {
  possivel_pessoa_fisica: 'Pode ser pessoa física: o endereço pode ser uma residência',
  cpf_na_razao_social: 'Razão social com CPF',
  filial: 'Filial (CNPJ de estabelecimento secundário)',
  sem_cep: 'Sem CEP no cadastro',
  possivel_duplicidade: 'O importador achou outro cadastro parecido',
  cadastro_pelo_dono: 'Cadastrada pelo próprio dono: decida pelo pedido em Pedidos de posse',
  // Sinais do enriquecimento (Etapa 2)
  nome_sigla: 'Nome em sigla: confira como o comércio é conhecido',
  nome_curto: 'Nome muito curto',
  nome_generico: 'Nome genérico ("Comércio e Serviços")',
  nome_b2b: 'Nome de empresa que não atende o consumidor (distribuidora, indústria…)',
  pj_de_profissional: 'Parece PJ de profissional (pode não ter consultório aberto)',
  categoria_divergente: 'O nome indica outra categoria',
};
export const flagLabel = (f: string) => FLAG_LABEL[f] ?? f.replace(/_/g, ' ');
/** Sinal que pede atenção antes de publicar endereço. */
export const SENSITIVE_FLAGS = new Set(['possivel_pessoa_fisica', 'cpf_na_razao_social']);

export const REASON_LABEL: Record<string, string> = {
  mesmo_telefone: 'Mesmo telefone',
  mesmo_endereco: 'Mesmo endereço (CEP e número)',
  mesmo_nome: 'Mesmo nome',
  nome_parecido: 'Nome parecido',
  perto_no_mapa: 'A menos de 150 m no mapa',
  mesma_raiz_cnpj: 'Mesma empresa, CNPJs de estabelecimentos diferentes (filial?)',
  cnpj_diferentes: 'CNPJs diferentes',
};
export const reasonLabel = (r: string) => REASON_LABEL[r] ?? r.replace(/_/g, ' ');

/** Semelhança em palavras (o número exato não ajuda a decidir; os motivos, sim). */
export const scoreLabel = (score: number) =>
  score >= 0.75 ? 'Semelhança alta' : score >= 0.5 ? 'Semelhança média' : 'Semelhança baixa';

export const SUPPRESSIONS: { value: string; label: string }[] = [
  { value: 'residencial', label: 'Endereço residencial / pessoa física' },
  { value: 'fora_de_escopo', label: 'Não é comércio ou serviço aberto ao público' },
  { value: 'solicitacao_titular', label: 'O titular pediu a remoção' },
  { value: 'outro', label: 'Outro motivo (explique)' },
];

export const DUPLICATE_STATUS_LABEL: Record<DuplicateStatus, string> = {
  aberta: 'Em análise',
  mesma_empresa: 'Mesma empresa',
  distintas: 'Empresas diferentes',
};

export const BUSINESS_STATUS_LABEL: Record<string, string> = {
  importado: 'Importado',
  em_revisao: 'Em revisão',
  publicado: 'No ar',
  suspenso: 'Fora do ar',
  arquivado: 'Arquivado',
};

/** CNPJ com máscara (o formato alfanumérico novo também cabe). */
export const formatCnpj = (c: string) =>
  c.length === 14
    ? `${c.slice(0, 2)}.${c.slice(2, 5)}.${c.slice(5, 8)}/${c.slice(8, 12)}-${c.slice(12)}`
    : c;

/** Endereço numa linha, só com o que existe. */
export function addressLine(a: CandidateAddress | null): string {
  if (!a) return 'Sem endereço cadastrado';
  const street = [a.street, a.number].filter(Boolean).join(', ');
  const parts = [
    street,
    a.complement,
    a.neighborhood,
    a.postalCode ? `CEP ${a.postalCode.replace(/^(\d{5})(\d{3})$/, '$1-$2')}` : null,
  ];
  const line = parts.filter(Boolean).join(' · ');
  return line || 'Sem endereço cadastrado';
}

/** Tem endereço que dá para publicar (rua, bairro ou CEP)? */
export const hasAddress = (a: CandidateAddress | null) =>
  Boolean(a && (a.street || a.neighborhood || a.postalCode));

/**
 * Lê "lat, lng" colado de um mapa ou celular (ponto ou vírgula decimal). Devolve null se não for um par válido.
 * Ex.: "-17.5393, -39.7437" ou "-17,5393 -39,7437".
 */
export function parseLatLng(raw: string): { lat: number; lng: number } | null {
  const nums = raw.trim().match(/-?\d+(?:[.,]\d+)?/g);
  if (!nums || nums.length !== 2) return null;
  const [lat, lng] = nums.map((n) => Number(n.replace(',', '.'))) as [number, number];
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180)
    return null;
  return { lat, lng };
}

// =====================================================================================================
// Aprovação com sugestões (missão F1C): o que a moderação pode aplicar junto com a aprovação
// =====================================================================================================
export type QuickField = 'name' | 'category' | 'street' | 'neighborhood' | 'location';
export interface QuickRow {
  field: QuickField;
  label: string;
  from: string;
  to: string;
  /** Vem marcado: só acento (nome, rua, bairro), categoria quando não há nenhuma, pin de confiança alta. */
  preselected: boolean;
}
/** Igual "sem acento, caixa e espaço" (a mesma régua da API: sugestão de texto só pode mexer nisso). */
export const foldText = (s: string | null | undefined) =>
  (s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

/**
 * Linhas "de → para" das sugestões que ainda valem para este cadastro. Some a sugestão que já foi aplicada (igual ao
 * cadastro), a que ficou velha (o cadastro mudou depois do enriquecimento) e o pin quando já há pin.
 */
export function quickRows(core: CoreData): QuickRow[] {
  const s = core.suggestions;
  if (!s) return [];
  const rows: QuickRow[] = [];
  const textRow = (
    field: QuickField,
    label: string,
    cur: string | null | undefined,
    sug: string | null,
  ) => {
    if (sug && cur && sug !== cur && foldText(sug) === foldText(cur))
      rows.push({ field, label, from: cur, to: sug, preselected: true });
  };
  textRow('name', 'Nome', core.name, s.name);
  textRow('street', 'Rua', core.address?.street, s.street);
  textRow('neighborhood', 'Bairro', core.address?.neighborhood, s.neighborhood);
  if (s.category && s.category.slug !== core.category)
    rows.push({
      field: 'category',
      label: 'Categoria (o nome indica)',
      from: core.categoryOptions.find((o) => o.slug === core.category)?.name ?? 'Sem categoria',
      to: s.category.name ?? s.category.slug,
      preselected: core.category === null,
    });
  if (s.location && !core.location)
    rows.push({
      field: 'location',
      label: 'Pin no mapa, como aproximado',
      from: 'sem pin',
      to: `${GEO_LEVEL_LABEL[s.location.level] ?? s.location.level} · ${
        CONFIDENCE_LABEL[s.location.confidence] ?? s.location.confidence
      } · erro provável até ${s.location.radiusM} m`,
      preselected: s.location.confidence === 'alta',
    });
  return rows;
}
