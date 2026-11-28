/** Estados e transições do cadastro (PRD, seção 4.3). */

export const BUSINESS_STATUSES = [
  'importado',
  'em_revisao',
  'publicado',
  'suspenso',
  'arquivado',
] as const;
export type BusinessStatus = (typeof BUSINESS_STATUSES)[number];

export const CLAIM_STATUSES = [
  'nao_reivindicado',
  'reivindicacao_pendente',
  'reivindicado',
  'verificado',
  'rejeitado',
] as const;
export type ClaimStatus = (typeof CLAIM_STATUSES)[number];

const BUSINESS_TRANSITIONS: Readonly<Record<BusinessStatus, readonly BusinessStatus[]>> = {
  importado: ['em_revisao', 'arquivado'],
  em_revisao: ['publicado', 'arquivado'],
  // Despublicação imediata: publicado → suspenso/arquivado sem passar por revisão.
  publicado: ['suspenso', 'arquivado', 'em_revisao'],
  suspenso: ['em_revisao', 'publicado', 'arquivado'],
  // Arquivado só volta por restauração administrativa (em revisão), nunca direto a publicado.
  arquivado: ['em_revisao'],
};

const CLAIM_TRANSITIONS: Readonly<Record<ClaimStatus, readonly ClaimStatus[]>> = {
  nao_reivindicado: ['reivindicacao_pendente'],
  reivindicacao_pendente: ['reivindicado', 'verificado', 'rejeitado', 'nao_reivindicado'],
  reivindicado: ['verificado', 'nao_reivindicado'],
  verificado: ['nao_reivindicado'],
  rejeitado: ['reivindicacao_pendente'],
};

export function canTransitionBusiness(from: BusinessStatus, to: BusinessStatus): boolean {
  return BUSINESS_TRANSITIONS[from].includes(to);
}

export function canTransitionClaim(from: ClaimStatus, to: ClaimStatus): boolean {
  return CLAIM_TRANSITIONS[from].includes(to);
}

export function allowedBusinessTargets(from: BusinessStatus): readonly BusinessStatus[] {
  return BUSINESS_TRANSITIONS[from];
}

/**
 * "Perfil útil" (KPI de cobertura do PRD, seção 9): nome, categoria, cidade e pelo menos endereço
 * comercial adequado OU canal de contato válido. Quem não cumpre não é publicado nem entra no sitemap.
 */
export interface PublishabilityInput {
  name: string | null;
  categoryCount: number;
  cityIsPublic: boolean;
  hasPublishableAddress: boolean;
  hasPublishableContact: boolean;
  suppressed: boolean;
}

export function publishabilityProblems(input: PublishabilityInput): string[] {
  const problems: string[] = [];
  if (input.suppressed) problems.push('registro suprimido (não republicar)');
  if (!input.name || input.name.trim().length < 2) problems.push('sem nome');
  if (input.categoryCount < 1) problems.push('sem categoria');
  if (!input.cityIsPublic) problems.push('cidade ainda não pública');
  if (!input.hasPublishableAddress && !input.hasPublishableContact) {
    problems.push('sem endereço comercial publicável nem canal de contato válido');
  }
  return problems;
}
