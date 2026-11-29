/**
 * Moderação e perfil (F1-06) — acesso ao banco. Toda regra de negócio vive nas funções `mc.profile_update`,
 * `mc.business_suspend/reopen`, `mc.correction_*` e `mc.report_*` (migração 0015); aqui só se chama a função com a
 * identidade da sessão (papel `mc_app` + usuário + 2º fator) e se traduz o erro. Leituras passam pelo RLS.
 */
import { runInSession, type SqlExecutor } from '@mc360/db';

export interface Actor {
  userId: string;
  mfa: boolean;
}

const asUser = <T>(db: SqlExecutor, who: Actor, fn: (tx: SqlExecutor) => Promise<T>) =>
  runInSession(db, { role: 'mc_app', userId: who.userId, mfa: who.mfa }, fn, { commit: true });

// ---------------------------------------------------------------------------------------------------
// Empresa vista por QUEM pergunta (o RLS decide o que aparece) e o que essa pessoa pode fazer nela.
// ---------------------------------------------------------------------------------------------------
export interface ManagedBusiness {
  id: string;
  slug: string;
  name: string;
  status: string;
  claim: string;
  city_slug: string;
  city_name: string;
  can_edit: boolean;
  can_moderate: boolean;
}

export const findManagedBusiness = (db: SqlExecutor, who: Actor, citySlug: string, slug: string) =>
  asUser(db, who, async (tx) => {
    const r = await tx.query<ManagedBusiness>(
      `SELECT b.id, b.slug, b.name, b.status::text AS status, b.claim_status::text AS claim,
              ci.slug AS city_slug, ci.name AS city_name,
              mc.can('business.edit_profile', b.city_id, b.id) AS can_edit,
              mc.can('business.moderate', b.city_id, b.id) AS can_moderate
         FROM mc.businesses b JOIN mc.cities ci ON ci.id = b.city_id
        WHERE ci.slug = $1 AND b.slug = $2`,
      [citySlug, slug],
    );
    return r.rows[0] ?? null;
  });

export interface ProfileData {
  description: string | null;
  contacts: { channel: string; value: string; visibility: string }[];
  hours: { weekday: number; opens: string; closes: string }[];
  history: {
    at: string;
    kind: string;
    field: string | null;
    actor_role: string;
    old_value: unknown;
    new_value: unknown;
    reason: string | null;
  }[];
}

export const readProfile = (db: SqlExecutor, who: Actor, businessId: string) =>
  asUser(db, who, async (tx): Promise<ProfileData> => {
    const d = await tx.query<{ description: string | null }>(
      'SELECT description FROM mc.businesses WHERE id = $1',
      [businessId],
    );
    const c = await tx.query<{ channel: string; value: string; visibility: string }>(
      `SELECT channel::text AS channel, value, visibility::text AS visibility
         FROM mc.business_contacts WHERE business_id = $1 ORDER BY channel::text, value`,
      [businessId],
    );
    const h = await tx.query<{ weekday: number; opens: string; closes: string }>(
      `SELECT weekday, to_char(opens, 'HH24:MI') AS opens, to_char(closes, 'HH24:MI') AS closes
         FROM mc.business_hours WHERE business_id = $1 ORDER BY weekday, opens`,
      [businessId],
    );
    const hist = await tx.query<ProfileData['history'][number]>(
      `SELECT to_char(at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS at, kind, field, actor_role,
              old_value, new_value, reason
         FROM mc.business_history WHERE business_id = $1 ORDER BY id DESC LIMIT 30`,
      [businessId],
    );
    return {
      description: d.rows[0]?.description ?? null,
      contacts: c.rows,
      hours: h.rows,
      history: hist.rows,
    };
  });

export const updateProfile = (
  db: SqlExecutor,
  who: Actor,
  businessId: string,
  input: { description: string | null; contacts: unknown[]; hours: unknown[] },
) =>
  asUser(db, who, async (tx) => {
    const r = await tx.query<{ changed: string[] }>(
      'SELECT mc.profile_update($1, $2, $3::jsonb, $4::jsonb) AS changed',
      [
        businessId,
        input.description ?? '',
        JSON.stringify(input.contacts),
        JSON.stringify(input.hours),
      ],
    );
    return r.rows[0]!.changed;
  });

export const suspendBusiness = (db: SqlExecutor, who: Actor, businessId: string, reason: string) =>
  asUser(db, who, async (tx) => {
    await tx.query('SELECT mc.business_suspend($1, $2)', [businessId, reason]);
  });

export const reopenBusiness = (db: SqlExecutor, who: Actor, businessId: string, reason: string) =>
  asUser(db, who, async (tx) => {
    await tx.query('SELECT mc.business_reopen($1, $2)', [businessId, reason]);
  });

export interface SuspendedRow {
  slug: string;
  name: string;
  city_slug: string;
  reason: string | null;
  since: string | null;
}

/** Perfis tirados do ar na cidade (só a moderação enxerga; o RLS de `businesses` filtra o resto). */
export const listSuspended = (db: SqlExecutor, who: Actor, cityId: string) =>
  asUser(db, who, async (tx) => {
    const ok = await tx.query<{ ok: boolean }>("SELECT mc.can('business.moderate', $1) AS ok", [
      cityId,
    ]);
    if (!ok.rows[0]?.ok) throw new Error('moderacao:sem_permissao');
    const r = await tx.query<SuspendedRow>(
      `SELECT b.slug, b.name, ci.slug AS city_slug,
              (SELECT h.reason FROM mc.business_history h
                WHERE h.business_id = b.id AND h.kind = 'suspensao' ORDER BY h.id DESC LIMIT 1) AS reason,
              (SELECT to_char(h.at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') FROM mc.business_history h
                WHERE h.business_id = b.id AND h.kind = 'suspensao' ORDER BY h.id DESC LIMIT 1) AS since
         FROM mc.businesses b JOIN mc.cities ci ON ci.id = b.city_id
        WHERE b.city_id = $1 AND b.status = 'suspenso' ORDER BY b.name LIMIT 100`,
      [cityId],
    );
    return r.rows;
  });

// ---------------------------------------------------------------------------------------------------
// Correções
// ---------------------------------------------------------------------------------------------------
export interface CorrectionRow {
  id: string;
  status: 'aberta' | 'aceita' | 'rejeitada' | 'cancelada';
  field: string;
  proposed: string;
  note: string | null;
  decision_reason: string | null;
  created_at: string;
  decided_at: string | null;
  business_id: string;
  business_slug: string;
  business_name: string;
  city_slug: string;
  requester_name: string | null;
  requester_email: string | null;
  cursor_at: string;
}

export const createCorrection = (
  db: SqlExecutor,
  who: Actor,
  businessId: string,
  field: string,
  proposed: string,
  note: string | null,
) =>
  asUser(db, who, async (tx) => {
    const r = await tx.query<{ id: string }>('SELECT mc.correction_create($1, $2, $3, $4) AS id', [
      businessId,
      field,
      proposed,
      note,
    ]);
    return r.rows[0]!.id;
  });

export const cancelCorrection = (db: SqlExecutor, who: Actor, id: string) =>
  asUser(db, who, async (tx) => {
    await tx.query('SELECT mc.correction_cancel($1)', [id]);
  });

export const decideCorrection = (
  db: SqlExecutor,
  who: Actor,
  id: string,
  accept: boolean,
  reason: string | null,
) =>
  asUser(db, who, async (tx) => {
    await tx.query('SELECT mc.correction_decide($1, $2, $3)', [id, accept, reason]);
  });

export interface ListParams {
  scope: 'mine' | 'queue';
  cityId: string | null;
  status: string | null;
  limit: number;
  afterAt: string | null;
  afterId: string | null;
}

export const listCorrections = (db: SqlExecutor, who: Actor, p: ListParams) =>
  asUser(db, who, async (tx) => {
    const r = await tx.query<CorrectionRow>(
      'SELECT * FROM mc.correction_list($1, $2, $3, $4, $5::timestamptz, $6::uuid)',
      [p.scope, p.cityId, p.status, p.limit, p.afterAt, p.afterId],
    );
    return r.rows;
  });

// ---------------------------------------------------------------------------------------------------
// Denúncias
// ---------------------------------------------------------------------------------------------------
export interface ReportRow {
  id: string;
  status: 'aberta' | 'procedente' | 'improcedente';
  reason: string;
  details: string | null;
  priority: boolean;
  suspended: boolean;
  decision_reason: string | null;
  created_at: string;
  decided_at: string | null;
  business_id: string;
  business_slug: string;
  business_name: string;
  business_status: string;
  city_slug: string;
  reporter_name: string | null;
  reporter_email: string | null;
  open_for_business: number;
  cursor_at: string;
}

export const createReport = (
  db: SqlExecutor,
  who: Actor,
  businessId: string,
  reason: string,
  details: string | null,
) =>
  asUser(db, who, async (tx) => {
    const r = await tx.query<{ id: string }>('SELECT mc.report_create($1, $2, $3) AS id', [
      businessId,
      reason,
      details,
    ]);
    return r.rows[0]!.id;
  });

export const decideReport = (
  db: SqlExecutor,
  who: Actor,
  id: string,
  valid: boolean,
  reason: string,
  suspend: boolean,
) =>
  asUser(db, who, async (tx) => {
    await tx.query('SELECT mc.report_decide($1, $2, $3, $4)', [id, valid, reason, suspend]);
  });

export const listReports = (db: SqlExecutor, who: Actor, p: ListParams) =>
  asUser(db, who, async (tx) => {
    const r = await tx.query<ReportRow>(
      'SELECT * FROM mc.report_list($1, $2, $3, $4, $5::timestamptz, $6::uuid)',
      [p.scope, p.cityId, p.status, p.limit, p.afterAt, p.afterId],
    );
    return r.rows;
  });

// ---------------------------------------------------------------------------------------------------
// Erros de negócio `<área>:<motivo>` → HTTP + texto para a pessoa
// ---------------------------------------------------------------------------------------------------
const ERRORS: Record<string, [status: number, message: string]> = {
  'perfil:nao_autenticado': [401, 'Entre na sua conta para continuar.'],
  'perfil:nao_encontrado': [404, 'Empresa não encontrada.'],
  'perfil:sem_permissao': [403, 'Você não tem permissão para editar este perfil.'],
  'perfil:indisponivel': [
    409,
    'Este perfil está suspenso ou arquivado e não pode ser editado agora. Fale com a moderação.',
  ],
  'perfil:descricao_longa': [400, 'A descrição pode ter no máximo 600 caracteres.'],
  'perfil:contatos_invalidos': [400, 'Confira os contatos informados (até 8, sem repetir).'],
  'perfil:horarios_invalidos': [
    400,
    'Confira os horários informados (abre e fecha diferentes, sem repetir).',
  ],

  'moderacao:nao_autenticado': [401, 'Entre na sua conta para continuar.'],
  'moderacao:nao_encontrado': [404, 'Empresa não encontrada.'],
  'moderacao:sem_permissao': [403, 'Você não tem permissão de moderação nesta cidade.'],
  'moderacao:nao_publicada': [409, 'Esta empresa não está publicada.'],
  'moderacao:nao_suspensa': [409, 'Esta empresa não está suspensa.'],
  'moderacao:motivo_obrigatorio': [400, 'Explique o motivo (de 10 a 500 caracteres).'],

  'correcao:nao_autenticado': [401, 'Entre na sua conta para continuar.'],
  'correcao:empresa_indisponivel': [404, 'Empresa não encontrada.'],
  'correcao:campo_invalido': [400, 'Escolha o que precisa ser corrigido.'],
  'correcao:texto_invalido': [400, 'Descreva a correção em 3 a 500 caracteres.'],
  'correcao:edite_direto': [
    409,
    'Você é responsável por esta empresa: edite o perfil diretamente.',
  ],
  'correcao:ja_aberta': [409, 'Você já tem uma correção em análise para este item desta empresa.'],
  'correcao:limite_usuario': [
    429,
    'Você já tem 10 correções em análise. Espere a decisão de algumas.',
  ],
  'correcao:limite_empresa_usuario': [429, 'Você já tem 3 correções em análise para esta empresa.'],
  'correcao:limite_empresa': [
    429,
    'Esta empresa já tem muitas correções em análise. Tente mais tarde.',
  ],
  'correcao:nao_encontrada': [404, 'Correção não encontrada.'],
  'correcao:sem_permissao': [403, 'Você não tem permissão para decidir correções desta cidade.'],
  'correcao:propria': [403, 'Você não pode decidir a sua própria correção.'],
  'correcao:ja_decidida': [409, 'Esta correção já foi decidida.'],
  'correcao:motivo_obrigatorio': [400, 'Explique o motivo da rejeição (pelo menos 10 caracteres).'],
  'correcao:escopo_invalido': [400, 'Consulta inválida.'],

  'denuncia:nao_autenticado': [401, 'Entre na sua conta para continuar.'],
  'denuncia:empresa_indisponivel': [404, 'Empresa não encontrada.'],
  'denuncia:motivo_invalido': [400, 'Escolha o motivo da denúncia.'],
  'denuncia:detalhes_invalidos': [
    400,
    'Explique o que aconteceu (de 10 a 500 caracteres; obrigatório em "Outro motivo").',
  ],
  'denuncia:propria_empresa': [
    409,
    'Você é responsável por esta empresa: corrija o perfil diretamente.',
  ],
  'denuncia:ja_aberta': [409, 'Você já tem uma denúncia em análise para esta empresa.'],
  'denuncia:limite_usuario': [
    429,
    'Você já tem 5 denúncias em análise. Espere a decisão de algumas.',
  ],
  'denuncia:limite_empresa': [
    429,
    'Esta empresa já tem muitas denúncias em análise. Tente mais tarde.',
  ],
  'denuncia:nao_encontrada': [404, 'Denúncia não encontrada.'],
  'denuncia:sem_permissao': [403, 'Você não tem permissão para decidir denúncias desta cidade.'],
  'denuncia:propria': [403, 'Você não pode decidir a sua própria denúncia.'],
  'denuncia:ja_decidida': [409, 'Esta denúncia já foi decidida.'],
  'denuncia:motivo_obrigatorio': [400, 'Explique a decisão (de 10 a 500 caracteres).'],
  'denuncia:suspender_exige_procedente': [
    400,
    'Só dá para suspender o perfil quando a denúncia é procedente.',
  ],
  'denuncia:escopo_invalido': [400, 'Consulta inválida.'],
};

const UNIQUE_FALLBACK: Record<string, string> = {
  corrections_one_open: 'correcao:ja_aberta',
  reports_one_open: 'denuncia:ja_aberta',
};

export function moderationError(
  error: unknown,
): { status: number; code: string; message: string } | null {
  const e = error as { message?: string; code?: string; constraint?: string };
  const m = /^((?:perfil|moderacao|correcao|denuncia):[a-z_]+)$/.exec(e.message ?? '');
  const key =
    m?.[1] ?? (e.code === '23505' && e.constraint ? UNIQUE_FALLBACK[e.constraint] : undefined);
  const hit = key ? ERRORS[key] : undefined;
  return key && hit ? { status: hit[0], code: key.replace(':', '_'), message: hit[1] } : null;
}
