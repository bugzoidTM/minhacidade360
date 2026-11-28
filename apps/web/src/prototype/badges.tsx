import { Badge } from '@mc360/ui';
import type { DemoBusiness } from './data';

/** Selos de vínculo: reivindicação (controle pelo comerciante) é diferente de conferência na fonte. */
export function claimBadge(claim: DemoBusiness['claim']) {
  if (claim === 'verificado') return <Badge tone="success">Perfil verificado</Badge>;
  if (claim === 'reivindicado') return <Badge>Perfil reivindicado</Badge>;
  return <Badge tone="neutral">Perfil não reivindicado</Badge>;
}

export const claimText: Record<DemoBusiness['claim'], string> = {
  nao_reivindicado: 'Ninguém assumiu este perfil ainda.',
  reivindicado: 'O comerciante assumiu o perfil; a verificação ainda está em análise.',
  verificado: 'O comerciante comprovou o vínculo com a empresa.',
};
