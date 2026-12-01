import { z } from 'zod';
import { AuthKey } from './auth/keys';
import type { MailDeps } from './auth/email-routes';
import type { AuthDeps } from './auth/routes';
import { consoleMailer, smtpMailer } from './mail/mailer';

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
  /** Último id de migração que a API exige no banco (ex.: 0017). Ausente = só informa. */
  MC_EXPECTED_SCHEMA: z
    .string()
    .regex(/^\d{4}$/)
    .optional(),
  RATE_LIMIT_MAX: z.coerce.number().int().positive().default(300),
  /** Chave mestra da autenticação: 32 bytes em base64 (`openssl rand -base64 32`). Obrigatória em staging/produção. */
  MC_AUTH_KEY: z.string().min(1).optional(),
  /** Cookie `Secure`/`__Host-`: padrão ligado fora de local/test (exige HTTPS). */
  MC_COOKIE_SECURE: z.enum(['true', 'false']).optional(),
  /** Origens aceitas em login/cadastro, separadas por vírgula. Obrigatória em produção. */
  MC_ALLOWED_ORIGINS: z.string().default(''),
  /** Redes do próprio stack (CIDR IPv4, vírgula): únicas confiáveis para X-Forwarded-For e isenção do limite. */
  MC_INTERNAL_NETS: z.string().default(''),
  MC_SESSION_TTL_HOURS: z.coerce.number().int().min(1).max(720).default(168),
  MC_SESSION_IDLE_HOURS: z.coerce.number().int().min(1).max(168).default(24),
  MC_REGISTRATION_OPEN: z.enum(['true', 'false']).default('true'),
  MC_AUTH_ISSUER: z.string().min(1).max(40).default('MinhaCidade360'),
  MC_AUTH_RATE_MAX: z.coerce.number().int().positive().default(10),
  /** Endereço público do site (base dos links nos e-mails), ex.: https://minhacidade360.nutef.com */
  MC_SITE_URL: z
    .string()
    .regex(/^https?:\/\/[^\s/]+$/, 'MC_SITE_URL: só esquema e host, sem barra no fim')
    .optional(),
  /** E-mail do sistema (0019). Sem MC_SMTP_HOST: desligado (local: mostra no terminal). */
  MC_SMTP_HOST: z.string().min(1).optional(),
  MC_SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(587),
  MC_SMTP_USER: z.string().min(1).optional(),
  /** Senha do SMTP: vem de MC_SMTP_PASSWORD_FILE (Docker secret), lida no server.ts. */
  MC_SMTP_PASSWORD: z.string().min(1).optional(),
  /** Nome conferido no certificado do servidor de e-mail (ex.: mx.nutef.com). */
  MC_SMTP_TLS_SERVERNAME: z.string().min(1).optional(),
  MC_MAIL_FROM: z.string().min(3).max(120).default('MinhaCidade360 <nao-responda@nutef.com>'),
});

export type ApiConfig = z.infer<typeof Env>;

export function loadConfig(env: Record<string, string | undefined> = process.env): ApiConfig {
  const parsed = Env.safeParse(env);
  if (parsed.success) {
    const p = parsed.data;
    const problems: string[] = [];
    if ((p.MC_ENV === 'staging' || p.MC_ENV === 'production') && !p.MC_AUTH_KEY)
      problems.push('- MC_AUTH_KEY: obrigatória em staging/produção');
    if (p.MC_ENV === 'production' && p.MC_ALLOWED_ORIGINS.trim() === '')
      problems.push('- MC_ALLOWED_ORIGINS: obrigatória em produção');
    if (p.MC_ENV === 'production' && p.MC_COOKIE_SECURE === 'false')
      problems.push('- MC_COOKIE_SECURE: não pode ser false em produção');
    if (p.MC_SMTP_HOST && !p.MC_SITE_URL)
      problems.push('- MC_SITE_URL: obrigatória com e-mail ligado (base dos links)');
    if (
      (p.MC_ENV === 'staging' || p.MC_ENV === 'production') &&
      p.MC_SITE_URL?.startsWith('http://')
    )
      problems.push('- MC_SITE_URL: precisa ser https fora do ambiente local');
    if (p.MC_SMTP_HOST && p.MC_SMTP_USER && !p.MC_SMTP_PASSWORD)
      problems.push('- MC_SMTP_PASSWORD_FILE: obrigatória com MC_SMTP_USER');
    if (problems.length > 0) throw new Error(`Configuração inválida:\n${problems.join('\n')}`);
  }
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
    internalNets: config.MC_INTERNAL_NETS || 'qualquer endereço privado',
    mail: config.MC_SMTP_HOST
      ? `smtp ${config.MC_SMTP_HOST}:${config.MC_SMTP_PORT}`
      : config.MC_ENV === 'local'
        ? 'terminal (local)'
        : 'desligado',
  };
}

/** E-mail do sistema: SMTP quando configurado; no ambiente local, mostra no terminal; senão desligado. */
export function mailFromConfig(config: ApiConfig): MailDeps | undefined {
  if (config.MC_SMTP_HOST) {
    return {
      mailer: smtpMailer({
        host: config.MC_SMTP_HOST,
        port: config.MC_SMTP_PORT,
        user: config.MC_SMTP_USER,
        password: config.MC_SMTP_PASSWORD,
        tlsServername: config.MC_SMTP_TLS_SERVERNAME,
        from: config.MC_MAIL_FROM,
      }),
      siteUrl: config.MC_SITE_URL!,
    };
  }
  if (config.MC_ENV === 'local')
    return { mailer: consoleMailer(), siteUrl: config.MC_SITE_URL ?? 'http://localhost:3000' };
  return undefined;
}

/** Monta a configuração de autenticação (ou null quando não há chave: só local/test, com chave efêmera). */
export function authFromConfig(config: ApiConfig): AuthDeps {
  return {
    key: config.MC_AUTH_KEY ? new AuthKey(config.MC_AUTH_KEY) : AuthKey.random(),
    cookieSecure:
      (config.MC_COOKIE_SECURE ??
        (config.MC_ENV === 'local' || config.MC_ENV === 'test' ? 'false' : 'true')) === 'true',
    allowedOrigins: config.MC_ALLOWED_ORIGINS.split(',')
      .map((o) => o.trim())
      .filter(Boolean),
    sessionTtlHours: config.MC_SESSION_TTL_HOURS,
    sessionIdleHours: config.MC_SESSION_IDLE_HOURS,
    registrationOpen: config.MC_REGISTRATION_OPEN === 'true',
    issuer: config.MC_AUTH_ISSUER,
    entryRateMax: config.MC_AUTH_RATE_MAX,
    mail: mailFromConfig(config),
  };
}
