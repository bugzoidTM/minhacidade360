const WEEKDAYS = [
  'Domingo',
  'Segunda-feira',
  'Terça-feira',
  'Quarta-feira',
  'Quinta-feira',
  'Sexta-feira',
  'Sábado',
] as const;

export const weekdayName = (n: number): string => WEEKDAYS[n] ?? '';

/** Instante ISO → "28/11/2026" no fuso de Teixeira de Freitas (America/Bahia, UTC−3 sem horário de verão). */
export function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Bahia' }).format(d);
}

export const SOURCE_TEXT: Record<string, string> = {
  receita_federal: 'Cadastro público de CNPJ (Receita Federal)',
  openstreetmap: 'OpenStreetMap',
  comerciante: 'Informado pelo próprio comerciante',
  manual: 'Cadastro manual da equipe',
  sintetico: 'Dados sintéticos de teste (não são empresas reais)',
};

export const CLAIM_TEXT = {
  nao_reivindicado: 'Ninguém assumiu este perfil ainda.',
  reivindicado: 'O comerciante assumiu o perfil; a verificação ainda está em análise.',
  verificado: 'O comerciante comprovou o vínculo com a empresa.',
} as const;
