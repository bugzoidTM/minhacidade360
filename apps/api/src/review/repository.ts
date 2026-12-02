/**
 * Revisão de candidatos, duplicidades e dados cadastrais (F1-06c) — acesso ao banco. A regra vive nas funções
 * `mc.candidate_*`, `mc.duplicate_*`/`mc.duplicates_scan` e `mc.business_core_update` (migração 0016); aqui só se chama a
 * função com a identidade da sessão (papel `mc_app` + usuário + 2º fator) e se traduz o erro.
 */
import { runInSession, type SqlExecutor } from '@mc360/db';

export interface Actor {
  userId: string;
  mfa: boolean;
}

const asUser = <T>(db: SqlExecutor, who: Actor, fn: (tx: SqlExecutor) => Promise<T>) =>
  runInSession(db, { role: 'mc_app', userId: who.userId, mfa: who.mfa }, fn, { commit: true });

// ---------------------------------------------------------------------------------------------------
// Cidade vista pela moderação: inclui cidade em PREPARAÇÃO (é nela que a revisão acontece antes de abrir).
// ---------------------------------------------------------------------------------------------------
export interface StaffCity {
  id: string;
  slug: string;
  name: string;
  uf: string;
  status: string;
  public: boolean;
  /** Administrador da cidade (abre e tira a cidade do ar — F1-06d). */
  canManage: boolean;
}

export const findStaffCity = (db: SqlExecutor, who: Actor, slug: string) =>
  asUser(db, who, async (tx) => {
    const r = await tx.query<Omit<StaffCity, 'canManage'> & { can: boolean; manage: boolean }>(
      `SELECT id, slug, name, uf, status::text AS status, (status = 'publica' AND NOT is_test) AS public,
              mc.can('business.moderate', id) AS can, mc.can('city.manage', id) AS manage
         FROM mc.cities WHERE slug = $1
        ORDER BY mc.can('business.moderate', id) DESC, uf LIMIT 1`,
      [slug],
    );
    const c = r.rows[0];
    return c && c.can
      ? {
          id: c.id,
          slug: c.slug,
          name: c.name,
          uf: c.uf,
          status: c.status,
          public: c.public,
          canManage: c.manage,
        }
      : null;
  });

export interface CategoryOption {
  slug: string;
  name: string;
}
/** Categorias ativas (a lista da moderação; a pública só conta o que está no ar). */
const activeCategories = async (tx: SqlExecutor) =>
  (
    await tx.query<CategoryOption>(
      `SELECT slug, name FROM mc.categories WHERE status = 'ativa' ORDER BY sort_order, name`,
    )
  ).rows;

export interface Counts {
  revisar: number;
  aprovados: number;
  publicados: number;
  duplicidades: number;
}
export const candidateCounts = (db: SqlExecutor, who: Actor, cityId: string) =>
  asUser(db, who, async (tx) => {
    const r = await tx.query<Counts>('SELECT * FROM mc.candidate_counts($1)', [cityId]);
    return { counts: r.rows[0]!, categories: await activeCategories(tx) };
  });

// ---------------------------------------------------------------------------------------------------
// Candidatos
// ---------------------------------------------------------------------------------------------------
export interface CandidateRow {
  id: string;
  slug: string;
  name: string;
  status: string;
  cnpj: string | null;
  source: string;
  import_flags: string[];
  approved_at: string | null;
  category_slug: string | null;
  category_name: string | null;
  street: string | null;
  number: string | null;
  complement: string | null;
  neighborhood: string | null;
  postal_code: string | null;
  address_visibility: string | null;
  has_pin: boolean;
  public_contacts: number;
  private_contacts: number;
  open_duplicates: number;
  suppressed: boolean;
  created_at: string;
  cursor_at: string;
}

/** Linha da fila priorizada (0023 `mc.candidate_queue`). */
export interface QueueRow extends Omit<CandidateRow, 'cursor_at'> {
  priority: number | null;
  shortlist_rank: number | null;
  public_service: string | null;
  signals: string[];
  name_suggestion: boolean;
  category_suggestion: boolean;
  geo_level: string | null;
  geo_confidence: string | null;
  official_source: string | null;
  sort_key: string;
}

export interface QueueParams {
  cityId: string;
  category: string | null;
  service: string | null;
  shortlist: boolean;
  q: string | null;
  limit: number;
  afterKey: string | null;
  afterId: string | null;
}

export const listQueue = (db: SqlExecutor, who: Actor, p: QueueParams) =>
  asUser(db, who, async (tx) => {
    const r = await tx.query<QueueRow>(
      'SELECT * FROM mc.candidate_queue($1, $2, $3, $4, $5, $6, $7, $8::uuid)',
      [p.cityId, p.category, p.service, p.shortlist, p.q, p.limit, p.afterKey, p.afterId],
    );
    return r.rows;
  });

export interface CandidateParams {
  cityId: string;
  filter: 'revisar' | 'aprovados';
  category: string | null;
  q: string | null;
  limit: number;
  afterAt: string | null;
  afterId: string | null;
}

export const listCandidates = (db: SqlExecutor, who: Actor, p: CandidateParams) =>
  asUser(db, who, async (tx) => {
    const r = await tx.query<CandidateRow>(
      'SELECT * FROM mc.candidate_list($1, $2, $3, $4, $5, $6::timestamptz, $7::uuid)',
      [p.cityId, p.filter, p.category, p.q, p.limit, p.afterAt, p.afterId],
    );
    return r.rows;
  });

/**
 * Aprovação com sugestões (missão F1C, qualidade cadastral): ao aprovar, a moderação marca QUAIS sugestões do
 * enriquecimento entram junto. O navegador só diz os campos; o VALOR vem da sugestão gravada no banco. Tudo numa
 * transação, com dois registros por empresa: a edição (campo a campo, com motivo, em `business_core_update`) e a
 * decisão (`candidate_decide`). Nada é aplicado sem a pessoa marcar, e nada vai ao ar antes de a cidade abrir.
 *
 * Travas:
 *  - nome, rua e bairro sugeridos só trocam ACENTO: se o cadastro mudou depois da sugestão, recusa (sugestão velha);
 *  - o pin sugerido nunca é a porta: entra SEMPRE como "aproximado" e só em quem ainda não tem pin.
 */
export type QuickField = 'name' | 'category' | 'street' | 'neighborhood' | 'location';
export const QUICK_FIELDS: readonly QuickField[] = [
  'name',
  'category',
  'street',
  'neighborhood',
  'location',
];
const QUICK_LABEL: Record<QuickField, string> = {
  name: 'nome com acentos',
  category: 'categoria indicada pelo nome',
  street: 'rua com acentos',
  neighborhood: 'bairro com acentos',
  location: 'pin aproximado',
};
/** Igual "sem acento, caixa e espaço": a sugestão de nome/rua/bairro só pode mexer nisso. */
export const foldText = (s: string | null | undefined) =>
  (s ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

async function applySuggestions(
  tx: SqlExecutor,
  businessId: string,
  fields: QuickField[],
  note: string | null,
): Promise<string[]> {
  const s =
    (
      await tx.query<{ s: Suggestions | null }>('SELECT mc.business_enrichment_get($1) AS s', [
        businessId,
      ])
    ).rows[0]?.s ?? null;
  if (!s) throw new Error('revisao:sem_sugestoes');
  const want = new Set(fields);
  const has: Record<QuickField, boolean> = {
    name: Boolean(s.name),
    category: Boolean(s.category),
    street: Boolean(s.street),
    neighborhood: Boolean(s.neighborhood),
    location: Boolean(s.location),
  };
  if ([...want].some((f) => !has[f])) throw new Error('revisao:sugestao_indisponivel');

  const cur = (
    await tx.query<{
      name: string;
      has_loc: boolean;
      street: string | null;
      number: string | null;
      complement: string | null;
      neighborhood: string | null;
      postal_code: string | null;
      visibility: 'publica' | 'privada' | null;
      has_pin: boolean;
    }>(
      `SELECT b.name, l.business_id IS NOT NULL AS has_loc, l.street, l.number, l.complement, l.neighborhood,
              l.postal_code, l.visibility::text AS visibility, coalesce(l.geog IS NOT NULL, false) AS has_pin
         FROM mc.businesses b
         LEFT JOIN mc.business_locations l ON l.business_id = b.id
        WHERE b.id = $1 AND mc.can('business.moderate', b.city_id, b.id)`,
      [businessId],
    )
  ).rows[0];
  if (!cur) throw new Error('revisao:nao_encontrado');
  // Sugestão velha: o cadastro mudou depois do enriquecimento (alguém já editou) — confira em "Editar dados".
  const stale =
    (want.has('name') && foldText(s.name) !== foldText(cur.name)) ||
    (want.has('street') && foldText(s.street) !== foldText(cur.street)) ||
    (want.has('neighborhood') && foldText(s.neighborhood) !== foldText(cur.neighborhood)) ||
    (want.has('location') && cur.has_pin);
  if (stale) throw new Error('revisao:sugestao_desatualizada');

  const touchesAddress = want.has('street') || want.has('neighborhood');
  const r = await tx.query<{ r: string[] }>(
    'SELECT mc.business_core_update($1, $2, $3, $4::jsonb, $5::jsonb, $6) AS r',
    [
      businessId,
      want.has('name') ? s.name : null,
      want.has('category') ? s.category!.slug : null,
      touchesAddress
        ? JSON.stringify({
            street: want.has('street') ? s.street : cur.street,
            number: cur.number,
            complement: cur.complement,
            neighborhood: want.has('neighborhood') ? s.neighborhood : cur.neighborhood,
            postal_code: cur.postal_code,
            visibility: cur.visibility ?? 'privada',
          })
        : null,
      want.has('location')
        ? JSON.stringify({
            mode: 'ponto',
            lat: s.location!.lat,
            lng: s.location!.lng,
            precision: 'aproximada', // nunca "exata": ninguém conferiu a porta
          })
        : // só acento na rua/bairro: o pin que já existe continua no mesmo lugar (conferido pela regra acima)
          JSON.stringify({ mode: 'manter', pin_conferido: touchesAddress }),
      (
        `Aprovação com sugestões do enriquecimento (${s.sourceVersion}): ` +
        QUICK_FIELDS.filter((f) => want.has(f))
          .map((f) => QUICK_LABEL[f])
          .join(', ') +
        (note ? `. ${note}` : '.')
      ).slice(0, 500),
    ],
  );
  return r.rows[0]!.r;
}

export const decideCandidate = (
  db: SqlExecutor,
  who: Actor,
  businessId: string,
  d: {
    decision: string;
    publishAddress: boolean | null;
    reason: string | null;
    suppression: string | null;
    /** Sugestões a aplicar junto com a aprovação (vazio = aprovação comum). */
    apply?: QuickField[];
  },
) =>
  asUser(db, who, async (tx) => {
    const apply = d.apply ?? [];
    if (apply.length > 0 && d.decision !== 'aprovar') throw new Error('revisao:decisao_invalida');
    const applied = apply.length > 0 ? await applySuggestions(tx, businessId, apply, d.reason) : [];
    const r = await tx.query<{ s: string }>('SELECT mc.candidate_decide($1, $2, $3, $4, $5) AS s', [
      businessId,
      d.decision,
      d.publishAddress,
      d.reason,
      d.suppression,
    ]);
    // 0026: o candidato conferido em fonte oficial (sugestão do enriquecimento) ganha o status distinto no perfil.
    if (d.decision === 'aprovar')
      await tx.query('SELECT mc.business_official_apply($1)', [businessId]);
    return { status: r.rows[0]!.s, applied };
  });

// ---------------------------------------------------------------------------------------------------
// Duplicidades
// ---------------------------------------------------------------------------------------------------
export interface DuplicateSide {
  id: string;
  slug: string;
  name: string;
  status: string;
  claim: string;
  cnpj: string | null;
  source: string;
  category: string | null;
  address: {
    street: string | null;
    number: string | null;
    complement: string | null;
    neighborhood: string | null;
    postal_code: string | null;
    visibility: string;
  } | null;
  has_pin: boolean;
  phones: string[];
  responsible: boolean;
  created_at: string;
}
export interface DuplicateRow {
  id: string;
  status: 'aberta' | 'mesma_empresa' | 'distintas';
  score: string | number;
  reasons: string[];
  decision_reason: string | null;
  kept_id: string | null;
  created_at: string;
  decided_at: string | null;
  side_a: DuplicateSide;
  side_b: DuplicateSide;
}

export const scanDuplicates = (db: SqlExecutor, who: Actor, cityId: string) =>
  asUser(db, who, async (tx) => {
    const r = await tx.query<{ n: number }>('SELECT mc.duplicates_scan($1) AS n', [cityId]);
    return Number(r.rows[0]?.n ?? 0);
  });

export const listDuplicates = (
  db: SqlExecutor,
  who: Actor,
  p: {
    cityId: string;
    status: string;
    limit: number;
    afterScore: number | null;
    afterId: string | null;
  },
) =>
  asUser(db, who, async (tx) => {
    const r = await tx.query<DuplicateRow>(
      'SELECT * FROM mc.duplicate_list($1, $2, $3, $4::numeric, $5::uuid)',
      [p.cityId, p.status, p.limit, p.afterScore, p.afterId],
    );
    return r.rows;
  });

export const decideDuplicate = (
  db: SqlExecutor,
  who: Actor,
  id: string,
  same: boolean,
  keep: string | null,
  reason: string | null,
) =>
  asUser(db, who, async (tx) => {
    await tx.query('SELECT mc.duplicate_decide($1, $2, $3, $4)', [id, same, keep, reason]);
  });

// ---------------------------------------------------------------------------------------------------
// Dados cadastrais (moderação)
// ---------------------------------------------------------------------------------------------------
export interface CoreData {
  name: string;
  cnpj: string | null;
  source: string;
  importFlags: string[];
  approvedAt: string | null;
  category: string | null;
  address: {
    street: string | null;
    number: string | null;
    complement: string | null;
    neighborhood: string | null;
    postalCode: string | null;
    visibility: 'publica' | 'privada';
  } | null;
  location: { lat: number; lng: number; precision: string } | null;
  categoryOptions: CategoryOption[];
  /** Sugestões do enriquecimento (0023); null quando não há. Nada aqui foi aplicado ao cadastro. */
  suggestions: Suggestions | null;
}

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

export const readCore = (db: SqlExecutor, who: Actor, businessId: string) =>
  asUser(db, who, async (tx): Promise<CoreData | null> => {
    const r = await tx.query<{
      name: string;
      cnpj: string | null;
      source: string;
      import_flags: string[];
      approved_at: string | null;
      category: string | null;
      has_loc: boolean;
      street: string | null;
      number: string | null;
      complement: string | null;
      neighborhood: string | null;
      postal_code: string | null;
      visibility: 'publica' | 'privada' | null;
      lat: number | null;
      lng: number | null;
      precision: string | null;
    }>(
      `SELECT b.name, b.cnpj, b.source, b.import_flags,
              to_char(b.approved_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS approved_at,
              cat.slug AS category, l.business_id IS NOT NULL AS has_loc,
              l.street, l.number, l.complement, l.neighborhood, l.postal_code, l.visibility::text AS visibility,
              round(ST_Y(l.geog::geometry)::numeric, 6)::float8 AS lat,
              round(ST_X(l.geog::geometry)::numeric, 6)::float8 AS lng,
              CASE WHEN l.geog IS NULL THEN NULL ELSE l.precision::text END AS precision
         FROM mc.businesses b
         LEFT JOIN mc.business_categories bc ON bc.business_id = b.id AND bc.is_primary
         LEFT JOIN mc.categories cat ON cat.id = bc.category_id
         LEFT JOIN mc.business_locations l ON l.business_id = b.id
        WHERE b.id = $1 AND mc.can('business.moderate', b.city_id, b.id)`,
      [businessId],
    );
    const x = r.rows[0];
    if (!x) return null;
    return {
      name: x.name,
      cnpj: x.cnpj,
      source: x.source,
      importFlags: x.import_flags ?? [],
      approvedAt: x.approved_at,
      category: x.category,
      address: x.has_loc
        ? {
            street: x.street,
            number: x.number,
            complement: x.complement,
            neighborhood: x.neighborhood,
            postalCode: x.postal_code,
            visibility: x.visibility ?? 'privada',
          }
        : null,
      location:
        x.lat !== null && x.lng !== null && x.precision
          ? { lat: Number(x.lat), lng: Number(x.lng), precision: x.precision }
          : null,
      categoryOptions: await activeCategories(tx),
      suggestions:
        (
          await tx.query<{ s: Suggestions | null }>('SELECT mc.business_enrichment_get($1) AS s', [
            businessId,
          ])
        ).rows[0]?.s ?? null,
    };
  });

export interface CoreInput {
  name?: string;
  category?: string;
  address?: {
    street: string | null;
    number: string | null;
    complement: string | null;
    neighborhood: string | null;
    postalCode: string | null;
    visibility: 'publica' | 'privada';
  };
  location?:
    | { mode: 'manter'; pinChecked?: boolean }
    | { mode: 'remover' }
    | { mode: 'ponto'; lat: number; lng: number; precision: 'exata' | 'aproximada' };
  reason: string;
}

export const updateCore = (db: SqlExecutor, who: Actor, businessId: string, input: CoreInput) =>
  asUser(db, who, async (tx) => {
    const address = input.address
      ? {
          street: input.address.street,
          number: input.address.number,
          complement: input.address.complement,
          neighborhood: input.address.neighborhood,
          postal_code: input.address.postalCode,
          visibility: input.address.visibility,
        }
      : null;
    const loc = input.location;
    const location = !loc
      ? null
      : loc.mode === 'manter'
        ? { mode: 'manter', pin_conferido: loc.pinChecked === true }
        : loc.mode === 'remover'
          ? { mode: 'remover' }
          : { mode: 'ponto', lat: loc.lat, lng: loc.lng, precision: loc.precision };
    const r = await tx.query<{ r: string[] }>(
      'SELECT mc.business_core_update($1, $2, $3, $4::jsonb, $5::jsonb, $6) AS r',
      [
        businessId,
        input.name ?? null,
        input.category ?? null,
        address ? JSON.stringify(address) : null,
        location ? JSON.stringify(location) : null,
        input.reason,
      ],
    );
    return r.rows[0]!.r;
  });

// ---------------------------------------------------------------------------------------------------
// Abertura da cidade (F1-06d): prévia, abrir e tirar do ar — só administrador com 2º fator (o banco decide)
// ---------------------------------------------------------------------------------------------------
export interface OpeningPreview {
  status: string;
  is_test: boolean;
  aprovados: number;
  prontos: number;
  ja_publicados: number;
  a_revisar: number;
  problemas: { slug: string; name: string; motivo: string }[];
}
export interface OpeningResult {
  status: string;
  publicados: number;
  recusados: { slug: string; name: string; motivo: string }[];
}

export const cityOpeningPreview = (db: SqlExecutor, who: Actor, cityId: string) =>
  asUser(db, who, async (tx) => {
    const r = await tx.query<{ r: OpeningPreview }>('SELECT mc.city_open_preview($1) AS r', [
      cityId,
    ]);
    return r.rows[0]!.r;
  });

export const openCity = (db: SqlExecutor, who: Actor, cityId: string, reason: string) =>
  asUser(db, who, async (tx) => {
    const r = await tx.query<{ r: OpeningResult }>('SELECT mc.city_open($1, $2) AS r', [
      cityId,
      reason,
    ]);
    return r.rows[0]!.r;
  });

export const suspendCity = (db: SqlExecutor, who: Actor, cityId: string, reason: string) =>
  asUser(db, who, async (tx) => {
    await tx.query('SELECT mc.city_suspend($1, $2)', [cityId, reason]);
  });

// ---------------------------------------------------------------------------------------------------
// Redirecionamento público (endereço antigo de um perfil arquivado como duplicata)
// ---------------------------------------------------------------------------------------------------
export const findRedirect = (db: SqlExecutor, cityId: string, slug: string) =>
  runInSession(db, { role: 'mc_app' }, async (tx) => {
    const r = await tx.query<{ new_slug: string }>(
      'SELECT new_slug FROM mc.v_public_redirects WHERE city_id = $1 AND old_slug = $2',
      [cityId, slug],
    );
    return r.rows[0]?.new_slug ?? null;
  });

// ---------------------------------------------------------------------------------------------------
// Erros de negócio `<área>:<motivo>` → HTTP + texto para a pessoa
// ---------------------------------------------------------------------------------------------------
const ERRORS: Record<string, [status: number, message: string]> = {
  'revisao:nao_autenticado': [401, 'Entre na sua conta para continuar.'],
  'revisao:nao_encontrado': [404, 'Empresa não encontrada.'],
  'revisao:sem_permissao': [403, 'Você não tem permissão de moderação nesta cidade.'],
  'revisao:consulta_invalida': [400, 'Consulta inválida.'],
  'revisao:nao_candidato': [
    409,
    'Esta empresa não está mais na fila de revisão (já foi publicada ou arquivada).',
  ],
  'revisao:ja_aprovado': [
    409,
    'Este perfil já foi aprovado e entra no ar quando a cidade for aberta.',
  ],
  'revisao:suprimida': [
    409,
    'Este cadastro foi suprimido (pedido de remoção, duplicidade ou outro motivo) e não pode ir ao ar.',
  ],
  'revisao:sem_categoria': [409, 'Escolha a categoria da empresa antes de aprovar.'],
  'revisao:endereco_indefinido': [400, 'Diga se o endereço comercial fica público ou não.'],
  'revisao:sem_endereco': [
    400,
    'Esta empresa não tem endereço cadastrado para publicar. Cadastre o endereço ou aprove sem ele.',
  ],
  'revisao:justificar_endereco': [
    400,
    'O cadastro pode ser de pessoa física: para publicar o endereço, explique o que foi conferido (pelo menos 10 caracteres).',
  ],
  'revisao:sem_conteudo': [
    409,
    'Sem endereço público nem contato público, o perfil não ajuda ninguém. Publique o endereço ou cadastre um contato antes de aprovar.',
  ],
  'revisao:nome_indica_encerramento': [
    409,
    'O nome indica empresa falida ou em liquidação, e empresa nessa situação não entra no guia. Arquive o cadastro (se o nome estiver errado, corrija-o antes).',
  ],
  'revisao:motivo_obrigatorio': [400, 'Explique o motivo (de 10 a 500 caracteres).'],
  'revisao:supressao_invalida': [400, 'Escolha o motivo da supressão.'],
  'revisao:decisao_invalida': [400, 'Decisão inválida.'],
  'revisao:sem_sugestoes': [409, 'Este cadastro não tem sugestões do enriquecimento.'],
  'revisao:sugestao_indisponivel': [
    409,
    'Uma das sugestões marcadas não existe mais para este cadastro. Recarregue a fila.',
  ],
  'revisao:sugestao_desatualizada': [
    409,
    'O cadastro mudou depois da sugestão (nome, endereço ou pin já mexidos). Confira em “Editar dados”.',
  ],

  'duplicidade:nao_autenticado': [401, 'Entre na sua conta para continuar.'],
  'duplicidade:nao_encontrada': [404, 'Suspeita de duplicidade não encontrada.'],
  'duplicidade:sem_permissao': [403, 'Você não tem permissão de moderação nesta cidade.'],
  'duplicidade:consulta_invalida': [400, 'Consulta inválida.'],
  'duplicidade:ja_decidida': [409, 'Esta suspeita já foi decidida.'],
  'duplicidade:indisponivel': [
    409,
    'Um dos perfis já foi arquivado por outra decisão: não há mais o que decidir aqui.',
  ],
  'duplicidade:motivo_obrigatorio': [
    400,
    'Explique por que são a mesma empresa (de 10 a 500 caracteres).',
  ],
  'duplicidade:manter_invalido': [400, 'Escolha qual dos dois perfis fica.'],
  'duplicidade:arquivada_tem_dono': [
    409,
    'O perfil que seria arquivado tem responsável ou pedido de posse. Mantenha esse e arquive o outro.',
  ],
  'duplicidade:manter_publicado': [
    409,
    'O perfil que seria arquivado está no ar e o outro não. Mantenha o que está no ar e copie para ele o que faltar.',
  ],

  'cidade:nao_autenticado': [401, 'Entre na sua conta para continuar.'],
  'cidade:sem_permissao': [
    403,
    'Só o administrador (com o 2º fator ativo) abre ou tira uma cidade do ar.',
  ],
  'cidade:nao_pode_abrir': [
    409,
    'Esta cidade não pode ser aberta agora (já está no ar ou é de teste).',
  ],
  'cidade:nao_publica': [409, 'Esta cidade não está no ar.'],
  'cidade:motivo_obrigatorio': [
    400,
    'Explique o motivo (de 10 a 500 caracteres). Fica na trilha de auditoria.',
  ],

  'perfil:motivo_obrigatorio': [
    400,
    'Explique o motivo da mudança (de 10 a 500 caracteres). Fica no histórico do perfil.',
  ],
  'perfil:nome_invalido': [400, 'O nome precisa ter de 2 a 120 caracteres.'],
  'perfil:categoria_invalida': [400, 'Escolha uma categoria da lista.'],
  'perfil:endereco_invalido': [
    400,
    'Confira o endereço: CEP com 8 dígitos e, para publicar, pelo menos a rua ou o bairro.',
  ],
  'perfil:coordenada_invalida': [
    400,
    'Confira a coordenada: latitude e longitude em graus decimais (ex.: -17.5393, -39.7437).',
  ],
  'perfil:fora_da_cidade': [400, 'Esse ponto fica fora do limite do município.'],
  'perfil:pin_desatualizado': [
    409,
    'O endereço mudou e o pin no mapa ficou o mesmo. Marque o novo ponto, remova o pin ou confirme que conferiu que ele continua certo.',
  ],
};

export function reviewError(
  error: unknown,
): { status: number; code: string; message: string } | null {
  const e = error as { message?: string };
  const m = /^((?:revisao|duplicidade|perfil|cidade):[a-z_]+)$/.exec(e.message ?? '');
  const hit = m ? ERRORS[m[1]!] : undefined;
  return m && hit ? { status: hit[0], code: m[1]!.replace(':', '_'), message: hit[1] } : null;
}
