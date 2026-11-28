/**
 * DADOS FICTÍCIOS do protótipo F0-03. Nenhuma empresa real: todo nome contém "Modelo", todo
 * registro carrega `fictitious: true`. As coordenadas são sorteadas (semente fixa) DENTRO do limite
 * oficial do município, para exercitar o mapa de verdade.
 */
import {
  PILOT_CATEGORIES,
  createRng,
  pick,
  pointInArea,
  slugify,
  uniqueSlug,
  type AreaGeometry,
  type LocationPrecision,
} from '@mc360/domain';
import boundaryCollection from './tdf-boundary.json';

export const CITY = { uf: 'BA', slug: 'teixeira-de-freitas', name: 'Teixeira de Freitas' } as const;
export const DATA_DATE = '2026-11-28';
const CENTER: readonly [number, number] = [-39.742, -17.535];

export const boundary = (
  boundaryCollection as unknown as { features: { geometry: AreaGeometry }[] }
).features[0]!.geometry;

export type ClaimState = 'nao_reivindicado' | 'reivindicado' | 'verificado';

export interface DemoBusiness {
  slug: string;
  name: string;
  categorySlug: string;
  categoryName: string;
  description: string;
  address: {
    street: string;
    number: string | null;
    neighborhood: string;
    postalCode: string;
  } | null;
  position: readonly [number, number] | null;
  precision: LocationPrecision;
  claim: ClaimState;
  sourceChecked: boolean;
  updatedAt: string;
  fictitious: true;
}

const TYPES: Record<string, string[]> = {
  alimentacao: ['Padaria', 'Lanchonete', 'Restaurante'],
  supermercados: ['Mercado', 'Supermercado'],
  'farmacias-e-saude': ['Farmácia', 'Clínica', 'Laboratório'],
  'oficinas-e-autopecas': ['Oficina', 'Auto Peças', 'Borracharia'],
  construcao: ['Material de Construção', 'Vidraçaria'],
  'servicos-domesticos-e-tecnicos': ['Eletricista', 'Assistência Técnica'],
  vestuario: ['Boutique', 'Moda'],
  beleza: ['Salão', 'Barbearia'],
  hospedagem: ['Pousada', 'Hotel'],
  'comercio-geral': ['Papelaria', 'Variedades', 'Móveis'],
};
const NAMES = [
  'Modelo Aurora',
  'Modelo Horizonte',
  'Modelo Ipê',
  'Modelo Brisa',
  'Modelo Sol Nascente',
  'Modelo Esperança',
  'Modelo Central',
];
const STREETS = ['Avenida Modelo', 'Rua Exemplo', 'Travessa Teste', 'Praça Fictícia'];
const NEIGHBORHOODS = [
  'Centro',
  'Vila Modelo',
  'Jardim Exemplo',
  'Residencial Teste',
  'Distrito Industrial Modelo',
];

function randomPointInside(rng: () => number): readonly [number, number] {
  for (let i = 0; i < 500; i++) {
    const point: [number, number] = [
      CENTER[0] + (rng() - 0.5) * 0.07,
      CENTER[1] + (rng() - 0.5) * 0.07,
    ];
    if (pointInArea(point, boundary)) return point;
  }
  return CENTER;
}

function build(): DemoBusiness[] {
  const rng = createRng(360);
  const taken = new Set<string>();
  const list: DemoBusiness[] = [];
  for (let i = 0; i < 40; i++) {
    const category = PILOT_CATEGORIES[i % PILOT_CATEGORIES.length]!;
    const name = `${pick(rng, TYPES[category.slug] ?? ['Loja'])} ${pick(rng, NAMES)}`;
    const slug = uniqueSlug(slugify(name), taken);
    taken.add(slug);
    const roll = rng();
    const noAddress = roll < 0.08; // ex.: MEI: endereço residencial não é publicado
    const coarse = !noAddress && roll < 0.18; // só o bairro é conhecido: aparece na lista, sem pin
    const neighborhood = pick(rng, NEIGHBORHOODS);
    const claimRoll = rng();
    list.push({
      slug,
      name,
      categorySlug: category.slug,
      categoryName: category.name,
      description: `${name} é um registro fictício usado para validar o layout do guia. Nenhuma informação aqui é real.`,
      address: noAddress
        ? null
        : {
            street: `${pick(rng, STREETS)} ${Math.floor(rng() * 40) + 1}`,
            number: rng() < 0.12 ? null : String(Math.floor(rng() * 900) + 10),
            neighborhood,
            postalCode: `4599${Math.floor(rng() * 10)}${String(Math.floor(rng() * 1000)).padStart(3, '0')}`,
          },
      position: noAddress || coarse ? null : randomPointInside(rng),
      precision: noAddress
        ? 'desconhecida'
        : coarse
          ? 'bairro'
          : rng() < 0.7
            ? 'exata'
            : 'aproximada',
      claim:
        claimRoll < 0.2 ? 'verificado' : claimRoll < 0.45 ? 'reivindicado' : 'nao_reivindicado',
      sourceChecked: rng() < 0.6,
      updatedAt: DATA_DATE,
      fictitious: true,
    });
  }
  return list;
}

export const DEMO_BUSINESSES: readonly DemoBusiness[] = build();

export function findDemo(slug: string): DemoBusiness | undefined {
  return DEMO_BUSINESSES.find((b) => b.slug === slug);
}
