/**
 * Empresa em encerramento pelo NOME (decisão do dono, 29/11/2026: "não faz sentido colocar no site 'falida', 'massa
 * falida' ou 'em liquidação'"). A Receita mantém a situação "ativa" até a baixa, então a situação cadastral sozinha não
 * pega esses casos: a razão social é que denuncia ("XYZ LTDA - MASSA FALIDA", "COOPERATIVA XYZ EM LIQUIDACAO").
 *
 * Duas forças de regra:
 *  - NOME DE EXIBIÇÃO (o que vai à página; também é a regra do banco, `mc.name_indicates_winding_up`): só termos que não
 *    têm outro sentido num nome comercial. "Em liquidação" sozinho NÃO conta aqui, porque no comércio é "promoção"
 *    ("Tudo em Liquidação"); conta quando vem colado à forma jurídica ("Ltda em Liquidação") ou com "(extra)judicial".
 *  - RAZÃO SOCIAL (só o importador vê): também "em liquidação" sozinho, que na razão social é sempre a situação da
 *    empresa.
 *
 * "Em recuperação judicial" NÃO entra: a empresa continua funcionando.
 * Manter igual à função SQL da migração 0020 (teste de paridade em packages/db/test/encerramento.test.ts).
 */
import { foldText } from './text';

const STRONG =
  /(?:^|[^a-z0-9])(?:massa\s+falida|falid[ao]s?|falencia|liquidacao\s+(?:extra)?judicial)(?![a-z0-9])/;
const LEGAL_FORM_IN_LIQUIDATION =
  /(?:^|[^a-z0-9])(?:ltda|s\s*\/\s*a|s\.a\.?|sa|eireli|epp|me)\.?\s*-?\s*em\s+liquidacao(?![a-z0-9])/;
const IN_LIQUIDATION = /(?:^|[^a-z0-9])em\s+liquidacao(?![a-z0-9])/;

export type WindingUpNameKind = 'exibicao' | 'razao_social';

/** O nome indica empresa falida ou em liquidação? */
export function nameIndicatesWindingUp(
  name: string | null | undefined,
  kind: WindingUpNameKind = 'exibicao',
): boolean {
  if (!name) return false;
  const text = foldText(name);
  if (STRONG.test(text) || LEGAL_FORM_IN_LIQUIDATION.test(text)) return true;
  return kind === 'razao_social' && IN_LIQUIDATION.test(text);
}

/**
 * Casos de referência: [nome, indica pela regra do nome de exibição, indica pela regra da razão social].
 * Os testes do domínio e o de paridade com a função SQL do banco usam esta mesma tabela.
 */
export const WINDING_UP_CASES: readonly (readonly [string, boolean, boolean])[] = [
  ['Massa Falida de Comercio Exemplo', true, true],
  ['COMERCIO EXEMPLO LTDA - MASSA FALIDA', true, true],
  ['Comércio Exemplo Falido', true, true],
  ['Padaria São José (Falida)', true, true],
  ['Comercio Exemplo - Falência Decretada', true, true],
  ['Comercio Exemplo Ltda em Liquidacao', true, true],
  ['EXEMPLO S/A EM LIQUIDAÇÃO', true, true],
  ['Exemplo S.A. - Em Liquidação', true, true],
  ['Banco Exemplo em Liquidação Extrajudicial', true, true],
  ['Exemplo Ltda. Liquidação Judicial', true, true],
  ['Cooperativa Agricola Exemplo em Liquidacao', false, true],
  ['Associação Exemplo - Em Liquidação', false, true],
  ['Tudo em Liquidação', false, true],
  ['Liquidação Total Calçados', false, false],
  ['Casa em Liquidação de Móveis', false, true],
  ['Comercio Exemplo Ltda em Recuperação Judicial', false, false],
  ['Falidossauro Brinquedos', false, false],
  ['Família Exemplo Ltda', false, false],
  ['Padaria São José', false, false],
];
