/** Tipos, rótulos e utilitários das telas de perfil, correção, denúncia e moderação (espelham a API, sem dado inventado). */

export type ContactChannel = 'telefone' | 'whatsapp' | 'email' | 'site' | 'instagram' | 'facebook';
export type Visibility = 'publica' | 'privada';

export interface ContactRow {
  channel: ContactChannel;
  value: string;
  visibility: Visibility;
}
export interface HourRow {
  weekday: number;
  opens: string;
  closes: string;
}
export interface HistoryItem {
  at: string;
  kind: 'edicao' | 'suspensao' | 'reabertura';
  field: 'descricao' | 'contatos' | 'horarios' | null;
  actor: 'proprietario' | 'moderacao';
  old: unknown;
  new: unknown;
  reason: string | null;
}
export interface ManageData {
  business: {
    slug: string;
    name: string;
    status: string;
    claim: string;
    city: { slug: string; name: string };
  };
  access: 'proprietario' | 'moderacao';
  description: string | null;
  contacts: ContactRow[];
  hours: HourRow[];
  history: HistoryItem[];
}

export const CHANNELS: { value: ContactChannel; label: string; hint: string }[] = [
  { value: 'telefone', label: 'Telefone', hint: 'Com DDD. Ex.: (73) 3000-0001' },
  { value: 'whatsapp', label: 'WhatsApp', hint: 'Com DDD. Ex.: (73) 99999-0001' },
  { value: 'email', label: 'E-mail', hint: 'Ex.: contato@suaempresa.com.br' },
  { value: 'site', label: 'Site', hint: 'Ex.: suaempresa.com.br' },
  {
    value: 'instagram',
    label: 'Instagram',
    hint: 'O endereço do perfil. Ex.: instagram.com/suaempresa',
  },
  {
    value: 'facebook',
    label: 'Facebook',
    hint: 'O endereço da página. Ex.: facebook.com/suaempresa',
  },
];
export const CHANNEL_NAME = Object.fromEntries(CHANNELS.map((c) => [c.value, c.label])) as Record<
  ContactChannel,
  string
>;

export const WEEKDAYS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
export const MAX_CONTACTS = 8;
export const MAX_HOURS = 14;
export const MAX_DESCRIPTION = 600;

export const FIELD_LABEL: Record<string, string> = {
  nome: 'Nome da empresa',
  categoria: 'Categoria',
  endereco: 'Endereço',
  contato: 'Telefone ou outro contato',
  horario: 'Horário de funcionamento',
  descricao: 'Descrição',
  fechou: 'A empresa fechou',
  outro: 'Outra informação',
};

export const REPORT_REASONS: { value: string; label: string; hint: string }[] = [
  {
    value: 'empresa_inexistente',
    label: 'A empresa não existe ou fechou',
    hint: 'O endereço não tem essa empresa.',
  },
  {
    value: 'dados_pessoais',
    label: 'Mostra dados pessoais',
    hint: 'Telefone, endereço de casa ou documento de uma pessoa.',
  },
  {
    value: 'golpe_fraude',
    label: 'Parece golpe ou fraude',
    hint: 'Cobrança indevida, falsa identidade, promessa enganosa.',
  },
  {
    value: 'conteudo_ofensivo',
    label: 'Conteúdo ofensivo ou ilegal',
    hint: 'Texto ou link com ofensa, discriminação ou conteúdo proibido.',
  },
  {
    value: 'duplicada',
    label: 'Empresa repetida',
    hint: 'A mesma empresa aparece em mais de um perfil.',
  },
  { value: 'outro', label: 'Outro motivo', hint: 'Explique abaixo (obrigatório).' },
];
export const REPORT_REASON_LABEL = Object.fromEntries(
  REPORT_REASONS.map((r) => [r.value, r.label]),
) as Record<string, string>;

export type CorrectionStatus = 'aberta' | 'aceita' | 'rejeitada' | 'cancelada';
export const CORRECTION_STATUS_LABEL: Record<CorrectionStatus, string> = {
  aberta: 'Em análise',
  aceita: 'Aceita',
  rejeitada: 'Rejeitada',
  cancelada: 'Cancelada',
};
export type ReportStatus = 'aberta' | 'procedente' | 'improcedente';
export const REPORT_STATUS_LABEL: Record<ReportStatus, string> = {
  aberta: 'Em análise',
  procedente: 'Procedente',
  improcedente: 'Improcedente',
};

export interface CorrectionItem {
  id: string;
  status: CorrectionStatus;
  field: string;
  proposed: string;
  note: string | null;
  decisionReason: string | null;
  createdAt: string;
  decidedAt: string | null;
  business: { id: string; slug: string; name: string; city: string };
  requester?: { name: string | null; email: string };
}
export interface ReportItem {
  id: string;
  status: ReportStatus;
  reason: string;
  details: string | null;
  priority: boolean;
  suspended: boolean;
  decisionReason: string | null;
  createdAt: string;
  decidedAt: string | null;
  business: { id: string; slug: string; name: string; city: string; status: string };
  openForBusiness: number;
  reporter?: { name: string | null; email: string };
}
export interface SuspendedItem {
  slug: string;
  name: string;
  city: string;
  reason: string | null;
  since: string | null;
}

/** "Quem mudou o quê": frase curta para o histórico do perfil. */
export function describeHistory(h: HistoryItem): string {
  const who = h.actor === 'moderacao' ? 'Moderação' : 'Responsável pelo perfil';
  if (h.kind === 'suspensao') return `${who} tirou o perfil do ar`;
  if (h.kind === 'reabertura') return `${who} devolveu o perfil ao ar`;
  const what =
    h.field === 'descricao'
      ? 'a descrição'
      : h.field === 'contatos'
        ? 'os contatos'
        : 'os horários';
  return `${who} alterou ${what}`;
}

/** Valor antigo/novo de um campo do histórico em texto simples (nunca HTML). */
export function describeValue(field: HistoryItem['field'], value: unknown): string {
  if (value === null || value === undefined) return '(vazio)';
  if (field === 'descricao') return String(value);
  if (!Array.isArray(value) || value.length === 0) return '(nenhum)';
  if (field === 'contatos') {
    return (value as ContactRow[])
      .map(
        (c) =>
          `${CHANNEL_NAME[c.channel] ?? c.channel}: ${c.value}${c.visibility === 'privada' ? ' (privado)' : ''}`,
      )
      .join('; ');
  }
  return (value as HourRow[])
    .map((h) => `${WEEKDAYS[h.weekday]} ${h.opens}–${h.closes}`)
    .join('; ');
}
