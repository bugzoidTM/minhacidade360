/**
 * Política de publicação campo a campo (privacidade por padrão). PRD seções 4.1 e 8.
 *
 * Dados públicos NÃO são automaticamente publicáveis. O resultado é sempre um CANDIDATO para
 * revisão, nunca uma página pública. Documentação: docs/privacy/politica-de-publicacao.md
 */
import { containsCpfLike, stripCpfLike } from './pii';
import { nameIndicatesWindingUp } from './winding-up';

/**
 * Naturezas jurídicas em que o titular é, na prática, uma pessoa física (razão social = nome da
 * pessoa; endereço frequentemente residencial). Lista CONSERVADORA — validar contra o arquivo
 * Naturezas da Receita na primeira carga real (docs/licenses/fontes-de-dados.md).
 */
export const INDIVIDUAL_LEGAL_NATURE_CODES: ReadonlySet<string> = new Set([
  '2135', // Empresário (Individual)
  '4120', // Produtor Rural (Pessoa Física)
  '4081', // Contribuinte individual
  '4090', // Candidato a cargo político eletivo
]);

export const SITUATIONS = [
  'ativa',
  'nula',
  'suspensa',
  'inapta',
  'baixada',
  'desconhecida',
] as const;
export type CadastralSituation = (typeof SITUATIONS)[number];

/** Códigos da Receita (campo "situação cadastral"): 01 nula, 2 ativa, 3 suspensa, 4 inapta, 08 baixada. */
export function situationFromRfbCode(code: string): CadastralSituation {
  switch (code.replace(/^0+/, '')) {
    case '1':
      return 'nula';
    case '2':
      return 'ativa';
    case '3':
      return 'suspensa';
    case '4':
      return 'inapta';
    case '8':
      return 'baixada';
    default:
      return 'desconhecida';
  }
}

export interface CompanyCandidateInput {
  legalName: string;
  tradeName: string | null;
  legalNatureCode: string | null;
  /** "opção pelo MEI" do arquivo Simples; null = desconhecido. */
  isMei: boolean | null;
  situation: CadastralSituation;
  address: {
    street: string | null;
    postalCode: string | null;
    neighborhood: string | null;
  };
  hasPhone: boolean;
  hasEmail: boolean;
}

export type FieldKey = 'name' | 'address' | 'phone' | 'email';

export interface FieldDecision {
  publish: boolean;
  reason: string;
}

export interface PublicationDecision {
  /** false = não vira candidato (ex.: baixada). */
  eligible: boolean;
  /** true = vai para fila de revisão humana com os motivos abaixo. */
  quarantine: boolean;
  displayName: string | null;
  fields: Record<FieldKey, FieldDecision>;
  flags: string[];
  reasons: string[];
}

const LEGAL_SUFFIX = /\s+(?:LTDA|ME|EPP|EIRELI|SLU|S\/A|S\.A\.?|SA|EI|MEI)\.?$/i;

/** "PADARIA SÃO JOSÉ LTDA" → "Padaria São José". Preposições ficam minúsculas. */
export function toDisplayName(raw: string, options: { stripLegalSuffix?: boolean } = {}): string {
  let text = stripCpfLike(raw).replace(/\s+/g, ' ').trim();
  if (options.stripLegalSuffix) {
    for (let i = 0; i < 2 && LEGAL_SUFFIX.test(text); i++)
      text = text.replace(LEGAL_SUFFIX, '').trim();
  }
  const small = new Set([
    'de',
    'da',
    'do',
    'das',
    'dos',
    'e',
    'em',
    'na',
    'no',
    'nas',
    'nos',
    'a',
    'o',
  ]);
  return text
    .toLocaleLowerCase('pt-BR')
    .split(' ')
    .map((word, index) => {
      if (index > 0 && small.has(word)) return word;
      return word.charAt(0).toLocaleUpperCase('pt-BR') + word.slice(1);
    })
    .join(' ');
}

const blocked = (reason: string): FieldDecision => ({ publish: false, reason });

export function decidePublication(input: CompanyCandidateInput): PublicationDecision {
  const flags: string[] = [];
  const reasons: string[] = [];

  if (input.situation !== 'ativa') {
    return {
      eligible: false,
      quarantine: false,
      displayName: null,
      fields: {
        name: blocked('situacao_nao_ativa'),
        address: blocked('situacao_nao_ativa'),
        phone: blocked('situacao_nao_ativa'),
        email: blocked('situacao_nao_ativa'),
      },
      flags: [`situacao_${input.situation}`],
      reasons: ['situacao_nao_ativa'],
    };
  }

  // Decisão do dono (29/11/2026): empresa falida ou em liquidação não entra no guia (nem como candidato). A Receita
  // a mantém "ativa" até a baixa; quem denuncia é o nome.
  if (
    nameIndicatesWindingUp(input.legalName, 'razao_social') ||
    nameIndicatesWindingUp(input.tradeName, 'exibicao')
  ) {
    const why = blocked('nome_indica_encerramento');
    return {
      eligible: false,
      quarantine: false,
      displayName: null,
      fields: { name: why, address: why, phone: why, email: why },
      flags: ['nome_indica_encerramento'],
      reasons: ['nome_indica_encerramento'],
    };
  }

  const cpfInLegalName = containsCpfLike(input.legalName);
  if (cpfInLegalName) flags.push('cpf_na_razao_social');
  const personalRisk =
    input.isMei === true ||
    (input.legalNatureCode !== null && INDIVIDUAL_LEGAL_NATURE_CODES.has(input.legalNatureCode)) ||
    cpfInLegalName;
  if (personalRisk) flags.push('possivel_pessoa_fisica');
  // Decisão do dono (29/11/2026): MEI só vai ao ar quando o PRÓPRIO dono pedir (reivindicação/cadastro pelo dono).
  // A importação nunca o transforma em candidato, nem com nome fantasia.
  if (input.isMei === true) reasons.push('mei_so_com_o_dono');

  // Nome
  let displayName: string | null = null;
  let name: FieldDecision;
  const trade = input.tradeName?.trim() ?? '';
  if (trade.length >= 2 && !containsCpfLike(trade)) {
    displayName = toDisplayName(trade);
    name = { publish: true, reason: 'nome_fantasia' };
  } else if (!personalRisk) {
    displayName = toDisplayName(input.legalName, { stripLegalSuffix: true });
    name = { publish: true, reason: 'razao_social_de_pessoa_juridica' };
  } else {
    name = blocked('nome_pessoal_sem_nome_fantasia');
    reasons.push('nome_pessoal_sem_nome_fantasia');
  }

  // Endereço: o do cadastro de pessoa física/MEI pode ser residencial.
  const addressComplete = Boolean(
    input.address.street && (input.address.postalCode || input.address.neighborhood),
  );
  let address: FieldDecision;
  if (personalRisk) {
    address = blocked('endereco_possivelmente_residencial');
    reasons.push('endereco_possivelmente_residencial');
  } else if (!addressComplete) {
    address = blocked('endereco_incompleto');
  } else {
    address = { publish: true, reason: 'endereco_comercial_de_pessoa_juridica' };
  }

  // Contatos do cadastro costumam ser do contador; só publicam com confirmação do comerciante.
  const phone = blocked(input.hasPhone ? 'contato_cadastral_nao_confirmado' : 'sem_telefone');
  const email = blocked(input.hasEmail ? 'contato_cadastral_nao_confirmado' : 'sem_email');

  return {
    eligible: true,
    quarantine: reasons.length > 0,
    displayName,
    fields: { name, address, phone, email },
    flags,
    reasons,
  };
}
