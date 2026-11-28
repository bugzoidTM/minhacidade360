import { z } from 'zod';

const Env = z.object({
  MC_ENV: z.enum(['local', 'test', 'staging', 'production']).default('local'),
  API_HOST: z.string().min(1).default('127.0.0.1'),
  API_PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  DATABASE_URL: z
    .string()
    .min(1, 'DATABASE_URL é obrigatória')
    .refine((v) => /^postgres(ql)?:\/\//.test(v), {
      message: 'DATABASE_URL deve começar com postgres://',
    }),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  /** Último id de migração que a API exige no banco (ex.: 0012). Ausente = só informa. */
  MC_EXPECTED_SCHEMA: z
    .string()
    .regex(/^\d{4}$/)
    .optional(),
  RATE_LIMIT_MAX: z.coerce.number().int().positive().default(300),
});

export type ApiConfig = z.infer<typeof Env>;

export function loadConfig(env: Record<string, string | undefined> = process.env): ApiConfig {
  const parsed = Env.safeParse(env);
  if (!parsed.success) {
    // Mensagem sem valores: só o nome da variável e o motivo (nunca ecoa segredos).
    const lines = parsed.error.issues.map((i) => `- ${i.path.join('.') || '(env)'}: ${i.message}`);
    throw new Error(`Configuração inválida:\n${lines.join('\n')}`);
  }
  return parsed.data;
}

/** Versão para logs: nunca contém a URL do banco. */
export function describeConfig(config: ApiConfig): Record<string, string | number> {
  return {
    env: config.MC_ENV,
    host: config.API_HOST,
    port: config.API_PORT,
    logLevel: config.LOG_LEVEL,
    expectedSchema: config.MC_EXPECTED_SCHEMA ?? 'não exigido',
  };
}
