/**
 * Conferência em fonte oficial no perfil público (0026; gate de qualidade da Fase 1A: "verificado por fonte confiável
 * com status distinto"). Diferente de "Perfil verificado", que é o dono que reivindicou (F1-05). O crédito da fonte
 * aparece junto, como pedem os dados abertos do Executivo federal (`docs/licenses/fontes-de-dados.md` §3b).
 */
import { Badge } from '@mc360/ui';
import type { BusinessProfile } from '@mc360/contracts';
import { formatDate } from '../lib/format';

type Check = BusinessProfile['officialCheck'];

const FONTE: Record<NonNullable<Check>['source'], { sigla: string; nome: string }> = {
  cnes: {
    sigla: 'CNES',
    nome: 'CNES — Cadastro Nacional de Estabelecimentos de Saúde (Ministério da Saúde)',
  },
};

export function OfficialCheckBadge({ check }: { check: Check }) {
  if (!check) return null;
  return <Badge tone="success">Conferido no {FONTE[check.source].sigla}</Badge>;
}

/** Linha da lista "Origem dos dados" (fica dentro de um <dl>). */
export function OfficialCheckRow({ check }: { check: Check }) {
  if (!check) return null;
  return (
    <>
      <dt>Conferência em fonte oficial</dt>
      <dd>
        Mesmo CNPJ com cadastro ativo no {FONTE[check.source].nome}, conferido em{' '}
        {formatDate(check.checkedAt)}
      </dd>
    </>
  );
}
