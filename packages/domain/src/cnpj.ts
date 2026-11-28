/**
 * CNPJ: validação, formatação e mascaramento.
 *
 * Suporta o CNPJ numérico tradicional e o alfanumérico (12 posições base [0-9A-Z] + 2 dígitos
 * verificadores numéricos). O cálculo do DV é o mesmo módulo 11 com pesos 2..9, usando como valor
 * do caractere (código ASCII − 48), o que mantém os CNPJ numéricos antigos válidos.
 */

const BASE_RE = /^[0-9A-Z]{12}$/;
const DV_RE = /^[0-9]{2}$/;

/** Remove pontuação e coloca em maiúsculas. Não valida. */
export function normalizeCnpj(input: string): string {
  return input.toUpperCase().replace(/[^0-9A-Z]/g, '');
}

function charValue(char: string): number {
  return char.charCodeAt(0) - 48;
}

function checkDigit(chars: string): number {
  let sum = 0;
  let weight = 2;
  for (let i = chars.length - 1; i >= 0; i--) {
    sum += charValue(chars.charAt(i)) * weight;
    weight = weight === 9 ? 2 : weight + 1;
  }
  const rest = sum % 11;
  return rest < 2 ? 0 : 11 - rest;
}

/** Calcula os dois dígitos verificadores a partir dos 12 primeiros caracteres. */
export function computeCnpjCheckDigits(base12: string): string {
  if (!BASE_RE.test(base12)) {
    throw new Error('A base do CNPJ precisa ter 12 caracteres [0-9A-Z].');
  }
  const d1 = checkDigit(base12);
  const d2 = checkDigit(`${base12}${d1}`);
  return `${d1}${d2}`;
}

export function isValidCnpj(input: string): boolean {
  const normalized = normalizeCnpj(input);
  if (normalized.length !== 14) return false;
  const base = normalized.slice(0, 12);
  const dv = normalized.slice(12);
  if (!BASE_RE.test(base) || !DV_RE.test(dv)) return false;
  if (/^(.)\1{13}$/.test(normalized)) return false; // sequência repetida é inválida por convenção
  return computeCnpjCheckDigits(base) === dv;
}

/** Monta o CNPJ completo a partir dos campos da Receita (básico 8 + ordem 4 + DV 2). */
export function buildCnpj(basico: string, ordem: string, dv: string): string {
  return `${basico}${ordem}${dv}`.toUpperCase();
}

/** Em CNPJ, a ordem 0001 é a matriz; as demais são filiais (e são entidades distintas). */
export function isMatrizByOrdem(ordem: string): boolean {
  return ordem === '0001';
}

export function cnpjBasico(cnpj: string): string {
  return normalizeCnpj(cnpj).slice(0, 8);
}

/** 12.345.678/0001-95 */
export function formatCnpj(cnpj: string): string {
  const n = normalizeCnpj(cnpj);
  if (n.length !== 14) return cnpj;
  return `${n.slice(0, 2)}.${n.slice(2, 5)}.${n.slice(5, 8)}/${n.slice(8, 12)}-${n.slice(12)}`;
}

// Para logs e telas restritas: esconde a base e deixa só ordem + DV (resultado: asteriscos/0001-95).
export function maskCnpj(cnpj: string): string {
  const n = normalizeCnpj(cnpj);
  if (n.length !== 14) return '**.***.***/****-**';
  return `**.***.***/${n.slice(8, 12)}-${n.slice(12)}`;
}
