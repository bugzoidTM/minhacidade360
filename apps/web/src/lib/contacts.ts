/**
 * Links de contato (somente os que o comerciante autorizou a publicar). Nada de formulário nem
 * rastreador: é um link direto, que o visitante decide abrir.
 */
export type ContactChannel = 'telefone' | 'whatsapp' | 'email' | 'site' | 'instagram' | 'facebook';

const digits = (v: string) => v.replace(/\D/g, '');

export const CHANNEL_LABEL: Record<ContactChannel, string> = {
  telefone: 'Ligar',
  whatsapp: 'Chamar no WhatsApp',
  email: 'Enviar e-mail',
  site: 'Abrir o site',
  instagram: 'Instagram',
  facebook: 'Facebook',
};

/** Devolve o href seguro do contato, ou null quando o valor não é utilizável (aí mostramos só o texto). */
export function contactHref(channel: ContactChannel, value: string): string | null {
  const v = value.trim();
  switch (channel) {
    case 'telefone': {
      const d = digits(v);
      return d.length >= 8 && d.length <= 13 ? `tel:+${d.startsWith('55') ? d : `55${d}`}` : null;
    }
    case 'whatsapp': {
      const d = digits(v);
      return d.length >= 10 && d.length <= 13
        ? `https://wa.me/${d.startsWith('55') ? d : `55${d}`}`
        : null;
    }
    case 'email':
      return /^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']+$/.test(v) ? `mailto:${v}` : null;
    case 'site':
    case 'instagram':
    case 'facebook': {
      try {
        const u = new URL(/^https?:\/\//i.test(v) ? v : `https://${v}`);
        return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : null;
      } catch {
        return null;
      }
    }
  }
}
