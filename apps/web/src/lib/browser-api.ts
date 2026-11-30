/**
 * Cliente da API para o NAVEGADOR (componentes cliente). Chama o mesmo domínio em `/api/v1/*`: em produção o
 * Traefik leva isso à API; sem ele (dev/teste interno) o proxy em `app/api/v1/[...path]` faz o mesmo. O cookie de
 * sessão é HttpOnly (o JavaScript nunca o lê); o token de CSRF vem na resposta de login/cadastro//me e vai no
 * cabeçalho `x-csrf-token` de toda chamada que altera estado.
 */

export interface ApiError {
  code: string;
  message: string;
  /** Endereço do perfil quando o erro aponta para ele (ex.: `inclusao_ja_no_guia`, F1-08a). */
  businessSlug?: string;
}

export interface ApiResult<T> {
  ok: boolean;
  /** 0 = sem resposta (rede caiu). */
  status: number;
  data: T | null;
  error: ApiError | null;
}

export type MfaState = 'nao_exigido' | 'verificado' | 'pendente' | 'cadastro_obrigatorio';

export interface SessionPayload {
  user: { id: string; email: string; name: string | null };
  mfa: { state: MfaState; complete: boolean };
  csrfToken: string;
}

const NETWORK_ERROR: ApiError = {
  code: 'rede',
  message: 'Não foi possível falar com o servidor. Confira sua conexão e tente de novo.',
};
const RATE_LIMIT_ERROR: ApiError = {
  code: 'muitas_tentativas',
  message: 'Muitas tentativas em pouco tempo. Espere um minuto e tente de novo.',
};

let csrf = '';
export const setCsrf = (token: string): void => {
  csrf = token;
};

export async function api<T = unknown>(
  method: 'GET' | 'POST',
  path: string,
  body?: unknown,
  fetchImpl: typeof fetch = fetch,
): Promise<ApiResult<T>> {
  let res: Response;
  try {
    res = await fetchImpl(`/api${path}`, {
      method,
      credentials: 'same-origin',
      cache: 'no-store',
      headers: {
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(method !== 'GET' && csrf ? { 'x-csrf-token': csrf } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    return { ok: false, status: 0, data: null, error: NETWORK_ERROR };
  }
  let data: unknown = null;
  try {
    const text = await res.text();
    data = text ? JSON.parse(text) : null;
  } catch {
    /* corpo que não é JSON */
  }
  const token = (data as { csrfToken?: unknown } | null)?.csrfToken;
  if (typeof token === 'string') csrf = token;
  if (res.ok) return { ok: true, status: res.status, data: data as T, error: null };
  const raw = (data as { error?: Partial<ApiError> } | null)?.error;
  const error: ApiError =
    res.status === 429 && !/^(claim|correcao|denuncia|inclusao)_/.test(raw?.code ?? '')
      ? RATE_LIMIT_ERROR
      : {
          code: raw?.code ?? `http_${res.status}`,
          message: raw?.message ?? 'Algo deu errado. Tente de novo em instantes.',
          ...(typeof raw?.businessSlug === 'string' ? { businessSlug: raw.businessSlug } : {}),
        };
  return { ok: false, status: res.status, data: null, error };
}

/** Sessão atual: `payload` (ativa), `anonimo` (sem sessão válida) ou `erro` (servidor/rede fora). */
export type SessionResult =
  | { status: 'ativa'; session: SessionPayload }
  | { status: 'anonimo' }
  | { status: 'erro'; error: ApiError };

export async function loadSession(fetchImpl: typeof fetch = fetch): Promise<SessionResult> {
  const r = await api<SessionPayload>('GET', '/v1/auth/me', undefined, fetchImpl);
  if (r.ok && r.data) {
    setCsrf(r.data.csrfToken);
    return { status: 'ativa', session: r.data };
  }
  if (r.status === 401) return { status: 'anonimo' };
  return { status: 'erro', error: r.error ?? NETWORK_ERROR };
}

/** Arquivo → base64 (sem o prefixo `data:`), para o envio das provas em JSON. */
export function fileToBase64(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Não foi possível ler o arquivo.'));
    reader.onload = () => {
      const result = String(reader.result ?? '');
      resolve(result.slice(result.indexOf(',') + 1));
    };
    reader.readAsDataURL(file);
  });
}

export const go = (path: string): void => {
  window.location.assign(path);
};
