/**
 * RBAC com escopo territorial (cidade) e empresarial (business). PRD, seção 2.3.
 *
 * Camadas de defesa: (1) esta função decide a regra de negócio; (2) o banco impõe o isolamento por
 * cidade/empresa com RLS (packages/db). Um filtro de tela nunca substitui autorização.
 */

/** Papéis que existem como vínculo (membership). Visitante e consumidor são implícitos. */
export const ROLES = [
  'proprietario',
  'colaborador_empresa',
  'moderador',
  'financeiro',
  'administrador',
  'agente',
  'operador_regional',
] as const;
export type Role = (typeof ROLES)[number];

export const PERMISSIONS = [
  'directory.read_public',
  'correction.request',
  'claim.request',
  'business.read_private',
  'business.edit_profile',
  'business.moderate',
  'claim.decide',
  'correction.decide',
  'import.run',
  'billing.read',
  'billing.manage',
  'metrics.read_own',
  'city.manage',
  'role.manage',
  'audit.read',
] as const;
export type Permission = (typeof PERMISSIONS)[number];

/** Qualquer pessoa, inclusive sem login (com rate limit na borda). */
export const ANONYMOUS_PERMISSIONS: ReadonlySet<Permission> = new Set([
  'directory.read_public',
  'correction.request',
]);

/** Qualquer usuário autenticado, sem vínculo. */
export const AUTHENTICATED_PERMISSIONS: ReadonlySet<Permission> = new Set(['claim.request']);

export const ROLE_PERMISSIONS: Readonly<Record<Role, ReadonlySet<Permission>>> = {
  proprietario: new Set<Permission>([
    'business.read_private',
    'business.edit_profile',
    'billing.read',
    'metrics.read_own',
  ]),
  // Colaborador: o que vale é a interseção entre o teto do papel e as permissões concedidas.
  colaborador_empresa: new Set<Permission>([
    'business.read_private',
    'business.edit_profile',
    'metrics.read_own',
  ]),
  moderador: new Set<Permission>([
    'business.read_private',
    'business.moderate',
    'claim.decide',
    'correction.decide',
  ]),
  financeiro: new Set<Permission>(['billing.read', 'billing.manage']),
  administrador: new Set<Permission>([
    'business.read_private',
    'business.moderate',
    'claim.decide',
    'correction.decide',
    'import.run',
    'city.manage',
    'role.manage',
    'audit.read',
  ]),
  // Agente: teto mínimo; precisa de concessão explícita e nunca aprova, cobra nem concede papel.
  agente: new Set<Permission>(['import.run', 'business.read_private']),
  operador_regional: new Set<Permission>([
    'business.read_private',
    'business.moderate',
    'claim.decide',
    'correction.decide',
    'metrics.read_own',
  ]),
};

/** Papéis cujas permissões vêm da concessão explícita do vínculo (dentro do teto do papel). */
const GRANTED_ROLES: ReadonlySet<Role> = new Set(['colaborador_empresa', 'agente']);
/** Vinculados a UMA empresa. */
const BUSINESS_SCOPED: ReadonlySet<Role> = new Set(['proprietario', 'colaborador_empresa']);
/** Podem existir sem cidade (equipe NUTEF): acesso a todas as cidades. */
const MAY_BE_GLOBAL: ReadonlySet<Role> = new Set([
  'moderador',
  'financeiro',
  'administrador',
  'agente',
]);
/** Exigem MFA do ator humano. */
const MFA_ROLES: ReadonlySet<Role> = new Set(['administrador', 'financeiro']);

export type MembershipStatus = 'ativo' | 'suspenso' | 'revogado';

export interface Membership {
  role: Role;
  /** null = todas as cidades (somente papéis da equipe NUTEF). */
  cityId: string | null;
  /** Obrigatório para papéis empresariais; proibido nos demais. */
  businessId: string | null;
  permissions: readonly Permission[];
  status: MembershipStatus;
}

export interface Actor {
  /** null = visitante anônimo. */
  userId: string | null;
  mfa: boolean;
  memberships: readonly Membership[];
}

export interface Resource {
  cityId?: string | null;
  businessId?: string | null;
}

export interface Decision {
  allowed: boolean;
  reason: string;
}

/** Problemas de consistência de um vínculo (espelhados por CHECK no banco). */
export function membershipProblems(m: Membership): string[] {
  const problems: string[] = [];
  const businessScoped = BUSINESS_SCOPED.has(m.role);
  if (businessScoped && m.businessId === null) problems.push('papel empresarial exige business_id');
  if (!businessScoped && m.businessId !== null)
    problems.push('business_id só vale para papel empresarial');
  if (m.cityId === null && !MAY_BE_GLOBAL.has(m.role)) {
    problems.push('papel exige city_id');
  }
  if (m.role === 'administrador' && m.cityId !== null)
    problems.push('administrador é global (city_id nulo)');
  const ceiling = ROLE_PERMISSIONS[m.role];
  if (GRANTED_ROLES.has(m.role)) {
    if (m.permissions.length === 0) problems.push('papel de concessão exige permissões explícitas');
    for (const p of m.permissions) {
      if (!ceiling.has(p)) problems.push(`permissão ${p} acima do teto do papel ${m.role}`);
    }
  } else if (m.permissions.length > 0) {
    problems.push('permissões explícitas só valem para colaborador_empresa e agente');
  }
  return problems;
}

function scopeMatches(m: Membership, resource: Resource): boolean {
  if (BUSINESS_SCOPED.has(m.role)) {
    if (m.businessId === null || m.businessId !== resource.businessId) return false;
    return m.cityId !== null && m.cityId === resource.cityId;
  }
  if (m.cityId === null) return MAY_BE_GLOBAL.has(m.role);
  return resource.cityId !== undefined && resource.cityId !== null && m.cityId === resource.cityId;
}

function grants(m: Membership, permission: Permission): boolean {
  const ceiling = ROLE_PERMISSIONS[m.role];
  if (!ceiling.has(permission)) return false;
  return GRANTED_ROLES.has(m.role) ? m.permissions.includes(permission) : true;
}

export function can(actor: Actor, permission: Permission, resource: Resource = {}): Decision {
  if (ANONYMOUS_PERMISSIONS.has(permission)) return { allowed: true, reason: 'publica' };
  if (actor.userId === null) return { allowed: false, reason: 'exige autenticação' };
  if (AUTHENTICATED_PERMISSIONS.has(permission)) return { allowed: true, reason: 'autenticado' };

  let denial = 'sem vínculo com a permissão';
  for (const m of actor.memberships) {
    if (m.status !== 'ativo') continue;
    if (membershipProblems(m).length > 0) continue; // vínculo inconsistente nunca concede nada
    if (!grants(m, permission)) continue;
    if (!scopeMatches(m, resource)) {
      denial = 'fora do escopo (cidade ou empresa)';
      continue;
    }
    if (MFA_ROLES.has(m.role) && !actor.mfa) {
      denial = 'exige MFA';
      continue;
    }
    return { allowed: true, reason: `vínculo ${m.role}` };
  }
  return { allowed: false, reason: denial };
}
