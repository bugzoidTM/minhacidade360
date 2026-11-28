/** Validação dos campos do painel do comerciante (a mesma que valerá na F1-05/F1-06). */
import { containsCpfLike, normalizeBrPhone } from '@mc360/domain';
import type { DemoBusiness } from './data';

export interface PanelValues {
  name: string;
  phone: string;
  description: string;
}
export type PanelErrors = Partial<Record<keyof PanelValues, string>>;

export function validatePanel(values: PanelValues): PanelErrors {
  const errors: PanelErrors = {};
  const name = values.name.trim();
  if (name.length < 2) errors.name = 'Informe o nome da empresa (mínimo de 2 letras).';
  else if (containsCpfLike(name)) errors.name = 'O nome não pode conter CPF. Use o nome fantasia.';

  const digits = values.phone.replace(/\D/g, '');
  if (digits !== '') {
    const normalized =
      digits.length >= 10 ? normalizeBrPhone(digits.slice(0, 2), digits.slice(2)) : null;
    if (normalized === null)
      errors.phone = 'Informe o telefone com DDD, por exemplo (73) 3000-0000.';
  }

  if (values.description.length > 600)
    errors.description = 'A descrição pode ter até 600 caracteres.';
  else if (containsCpfLike(values.description))
    errors.description = 'A descrição não pode conter CPF.';
  return errors;
}

export interface Completeness {
  items: { key: string; label: string; done: boolean; hint?: string }[];
  percent: number;
}

/** Quanto do perfil está preenchido (só campos que existem hoje; foto e ofertas chegam na Fase 2). */
export function completenessOf(b: DemoBusiness): Completeness {
  const items = [
    { key: 'nome', label: 'Nome da empresa', done: b.name.trim().length >= 2 },
    { key: 'categoria', label: 'Categoria', done: b.categorySlug !== '' },
    {
      key: 'endereco',
      label: 'Endereço comercial publicado',
      done: b.address !== null,
      hint: 'Sem endereço publicado, o perfil aparece só na lista, sem pin no mapa.',
    },
    {
      key: 'mapa',
      label: 'Localização precisa no mapa',
      done: b.position !== null,
      hint: 'Confirme o endereço completo, com número e CEP.',
    },
    {
      key: 'contato',
      label: 'Canal de contato confirmado',
      done: false,
      hint: 'Informe um telefone ou WhatsApp para os clientes falarem com você.',
    },
    {
      key: 'horario',
      label: 'Horário de funcionamento',
      done: false,
      hint: 'Sem horário confirmado não mostramos "aberto agora".',
    },
    { key: 'descricao', label: 'Descrição', done: b.description.trim().length >= 20 },
  ];
  return { items, percent: Math.round((items.filter((i) => i.done).length / items.length) * 100) };
}
