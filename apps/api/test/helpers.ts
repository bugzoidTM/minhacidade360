/** Apoio dos testes de API: um "navegador" mínimo (guarda cookie e token de CSRF) e atalhos de conta. */
import type { BuiltApp } from '../src/app';
import type { AuthKey } from '../src/auth/keys';
import type { AuthDeps } from '../src/auth/routes';
import { codeAt, stepOf } from '../src/auth/totp';

export const PASSWORD = 'cavalo bateria grampo certo';

export const authDeps = (key: AuthKey, over: Partial<AuthDeps> = {}): AuthDeps => ({
  key,
  cookieSecure: false,
  allowedOrigins: [],
  sessionTtlHours: 168,
  sessionIdleHours: 24,
  registrationOpen: true,
  issuer: 'MinhaCidade360',
  entryRateMax: 10_000,
  ...over,
});

export interface Reply {
  status: number;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  body: Record<string, any>;
  headers: Record<string, string | string[] | number | undefined>;
  text: string;
  raw: Buffer;
}

export class Browser {
  cookie = '';
  csrf = '';
  constructor(private readonly target: () => BuiltApp) {}

  async call(
    method: 'GET' | 'POST',
    url: string,
    body?: unknown,
    headers: Record<string, string> = {},
  ): Promise<Reply> {
    const res = await this.target().inject({
      method,
      url,
      payload: body as object | undefined,
      headers: {
        ...(this.cookie ? { cookie: this.cookie } : {}),
        ...(this.csrf ? { 'x-csrf-token': this.csrf } : {}),
        ...headers,
      },
    });
    const raw = res.headers['set-cookie'];
    const setCookie = Array.isArray(raw) ? raw[0] : raw;
    if (setCookie) {
      const [pair = ''] = setCookie.split(';');
      this.cookie = pair.endsWith('=') ? '' : pair;
    }
    let json: Reply['body'] = {};
    try {
      json = res.body ? (JSON.parse(res.body) as Reply['body']) : {};
    } catch {
      /* corpo não é JSON (ex.: arquivo baixado) */
    }
    if (typeof json.csrfToken === 'string') this.csrf = json.csrfToken;
    return {
      status: res.statusCode,
      body: json,
      headers: res.headers,
      text: res.body,
      raw: res.rawPayload,
    };
  }
  post = (url: string, body?: unknown, headers?: Record<string, string>) =>
    this.call('POST', url, body, headers);
  get = (url: string) => this.call('GET', url);
}

let counter = 0;
export const newEmail = () => `pessoa${++counter}-${Date.now()}@exemplo.test`;

export async function signUp(app: () => BuiltApp, name = 'Ana Souza', email = newEmail()) {
  const b = new Browser(app);
  const res = await b.post('/v1/auth/register', { email, name, password: PASSWORD });
  if (res.status !== 201) throw new Error(`cadastro falhou: ${res.status} ${res.text}`);
  return { b, email, userId: res.body.user.id as string };
}

export async function enrollMfa(b: Browser) {
  const enroll = await b.post('/v1/auth/mfa/enroll');
  const secret = enroll.body.secret as string;
  const confirm = await b.post('/v1/auth/mfa/confirm', {
    code: codeAt(secret, stepOf(Date.now())),
  });
  if (confirm.status !== 200) throw new Error('confirmação do 2º fator falhou');
  return { secret, recoveryCodes: confirm.body.recoveryCodes as string[] };
}
