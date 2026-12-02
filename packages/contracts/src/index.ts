/** Contratos compartilhados entre API, web e workers (fonte única de formato). */
import { z } from 'zod';

export const HealthResponse = z.object({
  status: z.literal('ok'),
  service: z.string().min(1),
  version: z.string().min(1),
  uptimeSeconds: z.number().nonnegative(),
});
export type HealthResponse = z.infer<typeof HealthResponse>;

export const CheckStatus = z.enum(['ok', 'fail']);

export const ReadyResponse = z.object({
  status: z.enum(['ready', 'not_ready']),
  checks: z.record(z.string(), CheckStatus),
  schemaVersion: z.string().nullable(),
  /** Motivos legíveis quando algo falha (nunca inclui segredos). */
  problems: z.array(z.string()),
});
export type ReadyResponse = z.infer<typeof ReadyResponse>;

export const ErrorResponse = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    requestId: z.string(),
  }),
});
export type ErrorResponse = z.infer<typeof ErrorResponse>;

/* ------------------------------------------------------------------------------------------------
 * Leitura pública do diretório (F1-02/03/04). Estes formatos são o que o visitante PODE ver: campo
 * que não está aqui nunca sai da API (a filtragem é por contrato, não por boa vontade da tela).
 * ---------------------------------------------------------------------------------------------- */

export const SourceLabel = z.enum([
  'receita_federal',
  'openstreetmap',
  'comerciante',
  'manual',
  'sintetico',
]);
export type SourceLabel = z.infer<typeof SourceLabel>;

/** Selo público: "pendente" e "rejeitado" aparecem como não reivindicado. */
export const ClaimBadge = z.enum(['nao_reivindicado', 'reivindicado', 'verificado']);
export type ClaimBadge = z.infer<typeof ClaimBadge>;

export const CategoryRef = z.object({ slug: z.string(), name: z.string() });
export type CategoryRef = z.infer<typeof CategoryRef>;

/** Só existe pin quando a precisão é exata ou aproximada (o resto fica só na lista). */
export const PublicLocation = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  precision: z.enum(['exata', 'aproximada']),
});
export type PublicLocation = z.infer<typeof PublicLocation>;

export const BusinessSummary = z.object({
  id: z.string().uuid(),
  slug: z.string(),
  name: z.string(),
  category: CategoryRef.nullable(),
  /** Só aparece se o endereço foi autorizado a ser público. */
  neighborhood: z.string().nullable(),
  location: PublicLocation.nullable(),
  claim: ClaimBadge,
  source: SourceLabel,
  updatedAt: z.string(),
});
export type BusinessSummary = z.infer<typeof BusinessSummary>;

export const BusinessListResponse = z.object({
  items: z.array(BusinessSummary),
  /** null = não há mais páginas. Opaco para o cliente. */
  nextCursor: z.string().nullable(),
});
export type BusinessListResponse = z.infer<typeof BusinessListResponse>;

export const PublicAddress = z.object({
  street: z.string().nullable(),
  number: z.string().nullable(),
  complement: z.string().nullable(),
  neighborhood: z.string().nullable(),
  postalCode: z.string().nullable(),
});
export type PublicAddress = z.infer<typeof PublicAddress>;

export const BusinessProfile = BusinessSummary.extend({
  description: z.string().nullable(),
  categories: z.array(CategoryRef),
  address: PublicAddress.nullable(),
  /** Só contatos marcados como públicos. */
  contacts: z.array(
    z.object({
      channel: z.enum(['telefone', 'whatsapp', 'email', 'site', 'instagram', 'facebook']),
      value: z.string(),
    }),
  ),
  hours: z.array(
    z.object({
      weekday: z.number().int().min(0).max(6),
      opens: z.string(),
      closes: z.string(),
    }),
  ),
  city: z.object({ slug: z.string(), name: z.string(), uf: z.string() }),
  sourceUpdatedAt: z.string().nullable(),
  /**
   * Conferência em fonte oficial gravada quando a moderação aprovou (0026): mesmo CNPJ com cadastro ativo na fonte.
   * Status distinto de "verificado" (que é o dono que reivindicou). Nada da fonte além do fato e da data.
   */
  officialCheck: z.object({ source: z.enum(['cnes']), checkedAt: z.string() }).nullable(),
});
export type BusinessProfile = z.infer<typeof BusinessProfile>;

export const MapPin = z.object({
  id: z.string().uuid(),
  slug: z.string(),
  name: z.string(),
  lat: z.number(),
  lng: z.number(),
  precision: z.enum(['exata', 'aproximada']),
  category: z.string().nullable(),
});
export const MapPinsResponse = z.object({
  pins: z.array(MapPin),
  /** true = havia mais pontos na janela do que o limite devolvido (aproxime o mapa). */
  truncated: z.boolean(),
});
export type MapPinsResponse = z.infer<typeof MapPinsResponse>;

export const PublicCity = z.object({
  slug: z.string(),
  name: z.string(),
  uf: z.string(),
  /** [oeste, sul, leste, norte] do limite oficial do município. */
  bbox: z.tuple([z.number(), z.number(), z.number(), z.number()]),
});
export type PublicCity = z.infer<typeof PublicCity>;

/** Limite oficial do município (IBGE), simplificado para desenhar no mapa (F1-03a). */
export const CityBoundaryResponse = z.object({
  geometry: z.object({
    type: z.enum(['Polygon', 'MultiPolygon']),
    coordinates: z.array(z.array(z.unknown())),
  }),
  attribution: z.string(),
});
export type CityBoundaryResponse = z.infer<typeof CityBoundaryResponse>;

export const CityListResponse = z.object({ items: z.array(PublicCity) });
export type CityListResponse = z.infer<typeof CityListResponse>;

/** Perfis que merecem entrar no índice: público + com endereço ou contato público (sem "página fraca"). */
export const SitemapResponse = z.object({
  items: z.array(z.object({ slug: z.string(), updatedAt: z.string() })),
  nextCursor: z.string().nullable(),
});
export type SitemapResponse = z.infer<typeof SitemapResponse>;

export const CategoryListResponse = z.object({
  items: z.array(CategoryRef.extend({ count: z.number().int().nonnegative() })),
});
export type CategoryListResponse = z.infer<typeof CategoryListResponse>;

/** Configuração por município (coluna `cities.config`). Chaves desconhecidas são preservadas. */
export const CityConfig = z
  .object({
    /** Código do município na tabela da Receita Federal (≠ IBGE). null até a 1ª carga real. */
    rfb_municipality_code: z
      .string()
      .regex(/^\d{3,5}$/)
      .nullable()
      .optional(),
    boundary_source: z.string().optional(),
    ibge: z
      .object({
        microrregiao: z.string().optional(),
        mesorregiao: z.string().optional(),
        regiao_imediata: z.string().optional(),
      })
      .optional(),
    /** Recursos ligados nesta cidade; ausente = desligado (nada vai ao ar "pela metade"). */
    features: z.record(z.string(), z.boolean()).optional(),
  })
  .passthrough();
export type CityConfig = z.infer<typeof CityConfig>;

// ---------------------------------------------------------------------------------------------------
// Métricas de uso SEM dado pessoal (F1-07c, ADR 0015): o navegador manda o evento; o banco só guarda contadores.
// ---------------------------------------------------------------------------------------------------
const slugField = z
  .string()
  .max(120)
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/);
export const CONTACT_CHANNELS = [
  'telefone',
  'whatsapp',
  'email',
  'site',
  'instagram',
  'facebook',
  // "Traçar rota" até a empresa também é intenção de contato (PRD F2-04: telefone/WhatsApp/rotas).
  'rota',
] as const;
export const AnalyticsEvent = z.discriminatedUnion('tipo', [
  z.object({ tipo: z.literal('visita'), cidade: slugField, pagina: z.enum(['cidade', 'mapa']) }),
  z.object({ tipo: z.literal('perfil'), cidade: slugField, empresa: slugField }),
  z.object({
    tipo: z.literal('contato'),
    cidade: slugField,
    empresa: slugField,
    canal: z.enum(CONTACT_CHANNELS),
  }),
  z.object({ tipo: z.literal('busca'), cidade: slugField, resultado: z.enum(['com', 'sem']) }),
  // Explorer 3D (0025): abriu, mudou camada, voou até uma empresa, foi do Explorer ao perfil no guia.
  z.object({
    tipo: z.literal('explorer'),
    cidade: slugField,
    acao: z.enum(['aberto', 'camada', 'voo', 'perfil']),
  }),
]);
export type AnalyticsEvent = z.infer<typeof AnalyticsEvent>;

/** Resumo da cidade para a moderação (aba "Números"). */
export const CityNumbersResponse = z.object({
  from: z.string(),
  to: z.string(),
  days: z.array(
    z.object({
      day: z.string(),
      visits: z.number().int(),
      profiles: z.number().int(),
      contacts: z.number().int(),
      searchesWithResults: z.number().int(),
      searchesWithoutResults: z.number().int(),
      /** Explorer 3D (0025): pessoas por dia que abriram, mudaram camada, voaram até empresa, foram ao perfil. */
      explorerOpens: z.number().int(),
      explorerLayers: z.number().int(),
      explorerFlights: z.number().int(),
      explorerProfiles: z.number().int(),
    }),
  ),
  contactsByChannel: z.record(z.string(), z.number().int()),
  businesses: z.array(
    z.object({
      slug: z.string(),
      name: z.string(),
      profiles: z.number().int(),
      contacts: z.number().int(),
    }),
  ),
});
export type CityNumbersResponse = z.infer<typeof CityNumbersResponse>;
