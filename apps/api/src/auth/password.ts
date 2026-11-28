/**
 * Senhas: argon2id nativo do Node (`crypto.argon2`, sem dependência). Parâmetros no mínimo recomendado pela
 * OWASP (m = 19 MiB, t = 2, p = 1); o hash é guardado no formato PHC, com os parâmetros dentro, então
 * dá para subi-los depois e reprocessar o hash no próximo login (`needsRehash`).
 */
import { argon2, randomBytes, timingSafeEqual } from 'node:crypto';

export const ARGON2 = { memory: 19_456, passes: 2, parallelism: 1, tagLength: 32 } as const;

const derive = (
  password: string,
  salt: Buffer,
  p: { memory: number; passes: number; parallelism: number; tagLength: number },
): Promise<Buffer> =>
  new Promise((resolve, reject) => {
    argon2(
      'argon2id',
      {
        message: Buffer.from(password.normalize('NFKC'), 'utf8'),
        nonce: salt,
        parallelism: p.parallelism,
        tagLength: p.tagLength,
        memory: p.memory,
        passes: p.passes,
      },
      (err, key) => (err ? reject(err) : resolve(key)),
    );
  });

const b64 = (b: Buffer) => b.toString('base64').replace(/=+$/, '');

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await derive(password, salt, ARGON2);
  return `$argon2id$v=19$m=${ARGON2.memory},t=${ARGON2.passes},p=${ARGON2.parallelism}$${b64(salt)}$${b64(key)}`;
}

interface Phc {
  memory: number;
  passes: number;
  parallelism: number;
  salt: Buffer;
  key: Buffer;
}

function parsePhc(phc: string): Phc | null {
  const m = /^\$argon2id\$v=19\$m=(\d+),t=(\d+),p=(\d+)\$([A-Za-z0-9+/]+)\$([A-Za-z0-9+/]+)$/.exec(
    phc,
  );
  if (!m) return null;
  const memory = Number(m[1]);
  const passes = Number(m[2]);
  const parallelism = Number(m[3]);
  // Limites defensivos: um hash adulterado não pode pedir gigabytes nem horas de CPU.
  if (
    memory < 8 ||
    memory > 262_144 ||
    passes < 1 ||
    passes > 10 ||
    parallelism < 1 ||
    parallelism > 8
  )
    return null;
  return {
    memory,
    passes,
    parallelism,
    salt: Buffer.from(m[4]!, 'base64'),
    key: Buffer.from(m[5]!, 'base64'),
  };
}

export async function verifyPassword(password: string, phc: string): Promise<boolean> {
  const p = parsePhc(phc);
  if (!p) return false;
  const key = await derive(password, p.salt, { ...p, tagLength: p.key.length });
  return key.length === p.key.length && timingSafeEqual(key, p.key);
}

export function needsRehash(phc: string): boolean {
  const p = parsePhc(phc);
  return !p || p.memory < ARGON2.memory || p.passes < ARGON2.passes;
}

let dummy: Promise<string> | null = null;
/**
 * Hash de mentira para gastar o MESMO tempo quando o e-mail não existe: sem isso, "e-mail desconhecido"
 * responderia visivelmente mais rápido que "senha errada" e revelaria quais e-mails têm conta.
 */
export function dummyHash(): Promise<string> {
  dummy ??= hashPassword(randomBytes(18).toString('base64'));
  return dummy;
}

// ---- política de senha --------------------------------------------------------------------------

const COMMON = new Set(
  (
    '123456 1234567 12345678 123456789 1234567890 12345678910 0123456789 111111 11111111 1111111111 ' +
    '000000 00000000 0000000000 123123 123123123 654321 987654321 abc123 abcd1234 abcdef123 qwerty ' +
    'qwerty123 qwertyuiop qwerty12345 asdfghjkl 1q2w3e4r 1q2w3e4r5t zxcvbnm password password1 ' +
    'password123 passw0rd senha senha123 senha1234 senha12345 minhasenha minhasenha123 mudar123 ' +
    'brasil brasil123 brasileiro flamengo corinthians palmeiras saopaulo gabriel123 iloveyou ' +
    'teste123 teste1234 admin admin123 administrador letmein welcome welcome1 trocar123'
  ).split(' '),
);

export type PasswordProblem =
  'muito_curta' | 'muito_longa' | 'muito_comum' | 'igual_ao_email' | 'repetitiva';

/** Mínimo de 10 caracteres (o que mais pesa na segurança) sem exigir símbolos; recusa as senhas mais comuns. */
export function checkPassword(
  password: string,
  ctx: { email?: string; name?: string } = {},
): PasswordProblem | null {
  const chars = [...password.normalize('NFKC')];
  if (chars.length < 10) return 'muito_curta';
  if (chars.length > 128) return 'muito_longa';
  const lower = password.normalize('NFKC').toLowerCase();
  if (COMMON.has(lower)) return 'muito_comum';
  if (new Set(chars).size <= 3) return 'repetitiva';
  const local = ctx.email?.split('@')[0]?.toLowerCase();
  if (
    ctx.email &&
    (lower === ctx.email.toLowerCase() || (local && local.length >= 6 && lower.includes(local)))
  )
    return 'igual_ao_email';
  const name = ctx.name?.toLowerCase().replace(/\s+/g, '');
  if (name && name.length >= 6 && lower.replace(/\s+/g, '').includes(name)) return 'igual_ao_email';
  return null;
}

export const PASSWORD_MESSAGES: Record<PasswordProblem, string> = {
  muito_curta: 'A senha precisa ter pelo menos 10 caracteres.',
  muito_longa: 'A senha pode ter no máximo 128 caracteres.',
  muito_comum: 'Essa senha é muito comum. Escolha uma frase ou palavras que só você conhece.',
  igual_ao_email: 'A senha não pode conter o seu e-mail nem o seu nome.',
  repetitiva: 'A senha não pode repetir poucos caracteres.',
};
