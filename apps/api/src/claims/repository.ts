/**
 * Reivindicação de perfil (F1-05b) — acesso ao banco. TODAS as regras de negócio vivem nas funções
 * `mc.claim_*` (migração 0014); aqui só se chama a função com a identidade da sessão (papel `mc_app` +
 * usuário + 2º fator) e se traduz o erro. Leituras diretas de `mc.claims`/`mc.claim_evidence` passam pelo RLS.
 */
import { runInSession, type SqlExecutor } from '@mc360/db';

export interface Actor {
  userId: string;
  mfa: boolean;
}

const asUser = <T>(db: SqlExecutor, who: Actor, fn: (tx: SqlExecutor) => Promise<T>) =>
  runInSession(db, { role: 'mc_app', userId: who.userId, mfa: who.mfa }, fn, { commit: true });

export interface ClaimRow {
  id: string;
  status: 'pendente' | 'aprovada' | 'rejeitada' | 'cancelada';
  relationship: string;
  message: string | null;
  decision_reason: string | null;
  created_at: string;
  decided_at: string | null;
  business_id: string;
  business_slug: string;
  business_name: string;
  city_slug: string;
  requester_name: string | null;
  requester_email: string | null;
  evidence_count: number;
  /** Só em `claim_list`: horário com microssegundos para o cursor. */
  cursor_at?: string;
  is_staff?: boolean;
  /** 0022: `inclusao` = empresa cadastrada pelo próprio dono (nasceu do pedido). */
  kind: 'posse' | 'inclusao';
  /** A empresa está no ar (a página pública existe)? */
  business_public: boolean;
}

export const findPublicBusinessId = (db: SqlExecutor, cityId: string, slug: string) =>
  runInSession(db, { role: 'mc_app' }, async (tx) => {
    const r = await tx.query<{ id: string }>(
      'SELECT id FROM mc.v_public_businesses WHERE city_id = $1 AND slug = $2',
      [cityId, slug],
    );
    return r.rows[0]?.id ?? null;
  });

export const createClaim = (
  db: SqlExecutor,
  who: Actor,
  businessId: string,
  relationship: string,
  message: string | null,
) =>
  asUser(db, who, async (tx) => {
    const r = await tx.query<{ id: string }>('SELECT mc.claim_create($1, $2, $3) AS id', [
      businessId,
      relationship,
      message,
    ]);
    return r.rows[0]!.id;
  });

export const cancelClaim = (db: SqlExecutor, who: Actor, claimId: string) =>
  asUser(db, who, async (tx) => {
    await tx.query('SELECT mc.claim_cancel($1)', [claimId]);
  });

export const addEvidence = (
  db: SqlExecutor,
  who: Actor,
  claimId: string,
  filename: string,
  contentType: string,
  size: number,
  sealed: Buffer,
) =>
  asUser(db, who, async (tx) => {
    const r = await tx.query<{ id: string }>(
      'SELECT mc.claim_add_evidence($1, $2, $3, $4::integer, $5::bytea) AS id',
      [claimId, filename, contentType, size, sealed],
    );
    return r.rows[0]!.id;
  });

export const decideClaim = (
  db: SqlExecutor,
  who: Actor,
  claimId: string,
  approve: boolean,
  reason: string | null,
) =>
  asUser(db, who, async (tx) => {
    await tx.query('SELECT mc.claim_decide($1, $2, $3)', [claimId, approve, reason]);
  });

export const listClaims = (
  db: SqlExecutor,
  who: Actor,
  p: {
    scope: 'mine' | 'queue';
    cityId: string | null;
    status: string | null;
    limit: number;
    afterAt: string | null;
    afterId: string | null;
  },
) =>
  asUser(db, who, async (tx) => {
    const r = await tx.query<ClaimRow>(
      'SELECT * FROM mc.claim_list($1, $2, $3, $4, $5::timestamptz, $6::uuid)',
      [p.scope, p.cityId, p.status, p.limit, p.afterAt, p.afterId],
    );
    return r.rows;
  });

export const getClaim = (db: SqlExecutor, who: Actor, claimId: string) =>
  asUser(db, who, async (tx) => {
    const r = await tx.query<ClaimRow>('SELECT * FROM mc.claim_get($1)', [claimId]);
    return r.rows[0] ?? null;
  });

export interface EvidenceMeta {
  id: string;
  filename: string;
  content_type: string;
  size_bytes: number;
  created_at: string;
}

export const listEvidence = (db: SqlExecutor, who: Actor, claimId: string) =>
  asUser(db, who, async (tx) => {
    const r = await tx.query<EvidenceMeta>(
      `SELECT id, filename, content_type, size_bytes, created_at::text AS created_at
         FROM mc.claim_evidence WHERE claim_id = $1 ORDER BY created_at, id`,
      [claimId],
    );
    return r.rows;
  });

export const getEvidenceData = (db: SqlExecutor, who: Actor, claimId: string, evidenceId: string) =>
  asUser(db, who, async (tx) => {
    const r = await tx.query<{ content_type: string; data: Buffer | Uint8Array }>(
      'SELECT content_type, data FROM mc.claim_evidence WHERE claim_id = $1 AND id = $2',
      [claimId, evidenceId],
    );
    const row = r.rows[0];
    return row ? { contentType: row.content_type, data: Buffer.from(row.data) } : null;
  });

/** Mensagens estáveis `claim:<motivo>` das funções do banco → HTTP + texto para a pessoa. */
const ERRORS: Record<string, [status: number, message: string]> = {
  nao_autenticado: [401, 'Entre na sua conta para continuar.'],
  empresa_indisponivel: [404, 'Empresa não encontrada.'],
  vinculo_invalido: [400, 'Escolha o seu vínculo com a empresa.'],
  ja_reivindicada: [
    409,
    'Este perfil já tem um responsável verificado. Se você também é responsável, fale com o suporte.',
  ],
  ja_vinculado: [409, 'Você já é responsável por esta empresa.'],
  ja_pendente: [409, 'Você já tem um pedido em análise para esta empresa.'],
  limite_usuario: [429, 'Você já tem 5 pedidos em análise. Espere a decisão de algum deles.'],
  limite_empresa: [
    429,
    'Esta empresa já tem 3 pedidos em análise. Tente de novo depois que a moderação decidir.',
  ],
  nao_encontrado: [404, 'Pedido não encontrado.'],
  sem_permissao: [403, 'Você não tem permissão para decidir pedidos desta cidade.'],
  proprio_pedido: [403, 'Você não pode decidir o seu próprio pedido.'],
  ja_decidido: [409, 'Este pedido já foi decidido.'],
  sem_evidencia: [422, 'Para aprovar, o pedido precisa de pelo menos um documento de prova.'],
  motivo_obrigatorio: [400, 'Explique o motivo da rejeição (pelo menos 10 caracteres).'],
  limite_evidencias: [409, 'No máximo 3 documentos por pedido.'],
  escopo_invalido: [400, 'Consulta inválida.'],
};

export function claimError(
  error: unknown,
): { status: number; code: string; message: string } | null {
  const e = error as { message?: string; code?: string; constraint?: string };
  const m = /^claim:([a-z_]+)$/.exec(e.message ?? '');
  const key =
    m?.[1] ??
    (e.code === '23505' && e.constraint === 'claims_one_open_per_user_business'
      ? 'ja_pendente'
      : null);
  const hit = key ? ERRORS[key] : undefined;
  return key && hit ? { status: hit[0], code: key, message: hit[1] } : null;
}

export interface Access {
  moderation: { slug: string; name: string }[];
  businesses: { city: string; slug: string; name: string }[];
}

/** Papéis que decidem reivindicações (espelha a permissão `claim.decide` do domínio). */
const DECIDERS = new Set(['moderador', 'administrador', 'operador_regional']);

/**
 * O que a sessão pode fazer, para as telas montarem os atalhos certos. Lê só os vínculos DA PRÓPRIA pessoa
 * (RLS: `memberships_self_or_admin_read` + filtro explícito) e as views públicas. Não concede nada: quem
 * decide continua sendo o banco em cada ação.
 */
export const getAccess = (db: SqlExecutor, who: Actor) =>
  asUser(db, who, async (tx): Promise<Access> => {
    const m = await tx.query<{ role: string; city_id: string | null; business_id: string | null }>(
      `SELECT role::text AS role, city_id, business_id FROM mc.memberships
        WHERE user_id = mc.current_user_id() AND status = 'ativo'`,
    );
    const cities = await tx.query<{ id: string; slug: string; name: string }>(
      'SELECT id, slug, name FROM mc.v_public_cities ORDER BY name',
    );
    const moderation = new Map<string, { slug: string; name: string }>();
    for (const row of m.rows) {
      if (!DECIDERS.has(row.role)) continue;
      for (const c of cities.rows) {
        if (row.city_id === null || row.city_id === c.id)
          moderation.set(c.slug, { slug: c.slug, name: c.name });
      }
    }
    const ids = m.rows.map((x) => x.business_id).filter((x): x is string => x !== null);
    const businesses = ids.length
      ? await tx.query<{ city: string; slug: string; name: string }>(
          `SELECT ci.slug AS city, b.slug, b.name FROM mc.v_public_businesses b
             JOIN mc.v_public_cities ci ON ci.id = b.city_id WHERE b.id = ANY($1::uuid[]) ORDER BY b.name`,
          [ids],
        )
      : { rows: [] };
    return { moderation: [...moderation.values()], businesses: businesses.rows };
  });
