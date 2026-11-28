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
