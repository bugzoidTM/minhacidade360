/**
 * Flags de recurso (PRD §3: "recursos incompletos permanecem desativados"). Lidas no servidor.
 * O protótipo (F0-03) usa dados FICTÍCIOS e jamais pode existir em produção.
 */
export function isPrototypeEnabled(env: Record<string, string | undefined> = process.env): boolean {
  if (env.MC_ENV === 'production') return false;
  return env.MC_PROTOTYPE === '1';
}
