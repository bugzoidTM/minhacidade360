/** Cidade (tenant territorial). Tudo é multicidade desde o dia zero. */

export const UF_CODES = {
  RO: '11',
  AC: '12',
  AM: '13',
  RR: '14',
  PA: '15',
  AP: '16',
  TO: '17',
  MA: '21',
  PI: '22',
  CE: '23',
  RN: '24',
  PB: '25',
  PE: '26',
  AL: '27',
  SE: '28',
  BA: '29',
  MG: '31',
  ES: '32',
  RJ: '33',
  SP: '35',
  PR: '41',
  SC: '42',
  RS: '43',
  MS: '50',
  MT: '51',
  GO: '52',
  DF: '53',
} as const;

export type Uf = keyof typeof UF_CODES;

export function isUf(value: string): value is Uf {
  return Object.hasOwn(UF_CODES, value);
}

/**
 * Valida o código IBGE de município (7 dígitos). O último é dígito verificador: soma dos
 * produtos dos 6 primeiros por pesos 1,2,1,2,1,2 (somando os algarismos de cada produto);
 * DV = (10 − soma mod 10) mod 10.
 */
export function isValidIbgeMunicipalityCode(code: string): boolean {
  if (!/^\d{7}$/.test(code)) return false;
  let sum = 0;
  for (let i = 0; i < 6; i++) {
    const product = Number(code.charAt(i)) * (i % 2 === 0 ? 1 : 2);
    sum += product > 9 ? product - 9 : product;
  }
  return (10 - (sum % 10)) % 10 === Number(code.charAt(6));
}

/** O prefixo de 2 dígitos do código IBGE identifica a UF. */
export function ufFromIbgeCode(code: string): Uf | null {
  const prefix = code.slice(0, 2);
  for (const [uf, ufCode] of Object.entries(UF_CODES)) {
    if (ufCode === prefix) return uf as Uf;
  }
  return null;
}

export const CITY_STATUSES = ['preparacao', 'publica', 'suspensa', 'arquivada', 'teste'] as const;
export type CityStatus = (typeof CITY_STATUSES)[number];

/** Prefixo reservado para cidades fictícias de teste: não existe UF 99, logo não colide com o IBGE. */
export const TEST_CITY_CODE_PREFIX = '99';

export function isPublicCity(status: CityStatus): boolean {
  return status === 'publica';
}

/** Cidade de teste NUNCA é pública (mesma regra aplicada por CHECK no banco). */
export function cityInvariantProblems(city: {
  ibgeCode: string;
  status: CityStatus;
  isTest: boolean;
}): string[] {
  const problems: string[] = [];
  if (city.isTest && city.status !== 'teste')
    problems.push('cidade de teste precisa ter status "teste"');
  if (!city.isTest && city.status === 'teste') problems.push('status "teste" exige is_test');
  if (city.isTest !== city.ibgeCode.startsWith(TEST_CITY_CODE_PREFIX)) {
    problems.push(
      `cidade de teste usa código IBGE com prefixo ${TEST_CITY_CODE_PREFIX} (e só ela)`,
    );
  }
  if (!city.isTest && !isValidIbgeMunicipalityCode(city.ibgeCode)) {
    problems.push('código IBGE inválido');
  }
  return problems;
}

export interface CityRef {
  uf: Uf;
  slug: string;
}

/** Rotas públicas do PRD (seção 2.2). */
export const routes = {
  city: (c: CityRef) => `/${c.uf.toLowerCase()}/${c.slug}`,
  category: (c: CityRef, categorySlug: string) =>
    `/${c.uf.toLowerCase()}/${c.slug}/categorias/${categorySlug}`,
  business: (c: CityRef, businessSlug: string) =>
    `/${c.uf.toLowerCase()}/${c.slug}/empresas/${businessSlug}`,
  search: (c: CityRef, q: string) =>
    `/${c.uf.toLowerCase()}/${c.slug}/busca?q=${encodeURIComponent(q)}`,
} as const;
