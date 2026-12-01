/**
 * Taxonomia do piloto (PRD 2.1: 10 categorias prioritárias) e mapeamento CNAE → categoria.
 *
 * ⚠️ O mapeamento CNAE é PROVISÓRIO: CNAE é indício, não confirmação (PRD 4.1). Será validado
 * contra a tabela oficial de CNAE na primeira carga real (docs/qa/amostra-100-registros.md).
 * Regra de resolução: vence o prefixo MAIS LONGO que casar (ex.: 4321 → serviços, não "43" → construção).
 */
export interface CategorySeed {
  slug: string;
  name: string;
  searchTerms: string[];
  cnaePrefixes: string[];
}

export const PILOT_CATEGORIES: readonly CategorySeed[] = [
  {
    slug: 'alimentacao',
    name: 'Alimentação',
    searchTerms: [
      'restaurante',
      'lanchonete',
      'padaria',
      'pizzaria',
      'açaí',
      'marmita',
      'hamburgueria',
      'sorveteria',
      'doceria',
      'bar',
      'açougue',
      'hortifruti',
    ],
    cnaePrefixes: ['5611', '5612', '5620', '1091', '4721', '4722', '4723', '4724'],
  },
  {
    slug: 'supermercados',
    name: 'Supermercados',
    searchTerms: ['supermercado', 'mercado', 'mercearia', 'minimercado', 'atacado', 'atacarejo'],
    cnaePrefixes: ['4711', '4712'],
  },
  {
    slug: 'farmacias-e-saude',
    name: 'Farmácias e saúde',
    searchTerms: [
      'farmácia',
      'drogaria',
      'clínica',
      'laboratório',
      'consultório',
      'dentista',
      'fisioterapia',
      'exame',
    ],
    cnaePrefixes: ['4771', '86'],
  },
  {
    slug: 'oficinas-e-autopecas',
    name: 'Oficinas e autopeças',
    searchTerms: [
      'oficina',
      'mecânico',
      'autopeças',
      'borracharia',
      'auto elétrica',
      'funilaria',
      'moto peças',
      'pneus',
    ],
    cnaePrefixes: ['4520', '4530', '4541', '4543'],
  },
  {
    slug: 'construcao',
    name: 'Construção',
    searchTerms: [
      'material de construção',
      'ferragens',
      'tintas',
      'madeireira',
      'pedreiro',
      'construtora',
      'vidraçaria',
      'elétrico',
    ],
    cnaePrefixes: ['4741', '4742', '4743', '4744', '41', '42', '43'],
  },
  {
    slug: 'servicos-domesticos-e-tecnicos',
    name: 'Serviços domésticos e técnicos',
    searchTerms: [
      'eletricista',
      'encanador',
      'conserto',
      'assistência técnica',
      'ar-condicionado',
      'diarista',
      'limpeza',
      'jardinagem',
      'celular',
      'computador',
    ],
    cnaePrefixes: ['4321', '4322', '4329', '9511', '9512', '9521', '9529', '8121', '8122', '8130'],
  },
  {
    slug: 'vestuario',
    name: 'Vestuário',
    searchTerms: [
      'roupa',
      'moda',
      'calçado',
      'sapato',
      'boutique',
      'confecção',
      'camiseta',
      'infantil',
    ],
    cnaePrefixes: ['4781', '4782'],
  },
  {
    slug: 'beleza',
    name: 'Beleza',
    searchTerms: [
      'salão',
      'cabeleireiro',
      'barbearia',
      'manicure',
      'estética',
      'maquiagem',
      'cosméticos',
      'perfumaria',
    ],
    cnaePrefixes: ['9602', '4772'],
  },
  {
    slug: 'hospedagem',
    name: 'Hospedagem',
    searchTerms: ['hotel', 'pousada', 'hospedagem', 'hostel', 'alojamento'],
    cnaePrefixes: ['55'],
  },
  {
    slug: 'comercio-geral',
    name: 'Comércio geral',
    searchTerms: [
      'loja',
      'variedades',
      'papelaria',
      'móveis',
      'eletrodomésticos',
      'informática',
      'brinquedos',
      'livraria',
      'presentes',
    ],
    // 4771704 (medicamento veterinário): na cidade são as lojas agropecuárias/pet, não farmácias (auditoria de
    // 01/12/2026). O prefixo mais longo vence o "4771" de Farmácias e saúde.
    cnaePrefixes: ['4713', '475', '476', '4783', '4789', '4771704'],
  },
];

/** Resolve a categoria de um CNAE (7 dígitos ou prefixo) pelo prefixo mais longo. */
export function categoryForCnae(
  cnae: string,
  categories: readonly CategorySeed[] = PILOT_CATEGORIES,
): string | null {
  const digits = cnae.replace(/\D/g, '');
  let best: { slug: string; length: number } | null = null;
  for (const category of categories) {
    for (const prefix of category.cnaePrefixes) {
      if (digits.startsWith(prefix) && (best === null || prefix.length > best.length)) {
        best = { slug: category.slug, length: prefix.length };
      }
    }
  }
  return best?.slug ?? null;
}
