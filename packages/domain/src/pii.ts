/**
 * Detecção e remoção de dados pessoais que aparecem em campos "empresariais".
 *
 * Caso real e frequente na base do CNPJ: a razão social de MEI/empresário individual é o nome
 * da pessoa seguido do CPF com 11 dígitos ("MARIA DA SILVA 12345678901"). Esse texto jamais pode
 * ser publicado.
 */

const CPF_FORMATTED = /\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/g;
const CPF_ISOLATED = /(?<!\d)\d{11}(?!\d)/g;
/** Forma descaracterizada usada pela Receita nos sócios: ***.123.456-** */
const CPF_MASKED = /\*{3}\.\d{3}\.\d{3}-\*{2}/g;

export function containsCpfLike(text: string): boolean {
  return (
    new RegExp(CPF_FORMATTED.source).test(text) ||
    new RegExp(CPF_ISOLATED.source).test(text) ||
    new RegExp(CPF_MASKED.source).test(text)
  );
}

/** Remove sequências com formato de CPF e normaliza os espaços. */
export function stripCpfLike(text: string): string {
  return text
    .replace(CPF_FORMATTED, ' ')
    .replace(CPF_MASKED, ' ')
    .replace(CPF_ISOLATED, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;

/** Para logs: troca e-mails por [email]. */
export function redactEmails(text: string): string {
  return text.replace(EMAIL_RE, '[email]');
}

/** Telefone brasileiro só com dígitos (DDD + número). Devolve null se não parecer válido. */
export function normalizeBrPhone(ddd: string | null, number: string | null): string | null {
  const d = (ddd ?? '').replace(/\D/g, '');
  const n = (number ?? '').replace(/\D/g, '');
  if (d.length !== 2 || (n.length !== 8 && n.length !== 9)) return null;
  if (/^(\d)\1+$/.test(n)) return null; // 00000000, 99999999…
  return `${d}${n}`;
}
