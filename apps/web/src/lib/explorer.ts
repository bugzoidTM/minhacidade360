/**
 * Link do guia para o MinhaCidade360 Explorer 3D (F1B-06, ADR 0016 — proposta em branch isolada).
 *
 * Desligado por padrão: só aparece para as cidades listadas em MC_EXPLORER_CIDADES (separadas por vírgula), lida no
 * servidor. Sem a variável, o guia fica exatamente como na Fase 1.
 */
const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export function explorerFor(
  citySlug: string,
  env: string | undefined,
  businessSlug?: string,
): string | null {
  const list = (env ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter((s) => SLUG.test(s));
  if (!SLUG.test(citySlug) || !list.includes(citySlug)) return null;
  if (businessSlug !== undefined && !SLUG.test(businessSlug)) return null;
  return businessSlug ? `/explorar/${citySlug}?e=${businessSlug}` : `/explorar/${citySlug}`;
}
