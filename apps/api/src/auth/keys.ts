/**
 * Segredos da autenticação, todos derivados de UMA chave mestra de 32 bytes (`MC_AUTH_KEY`, fora do Git):
 *  - cifra AES-256-GCM do segredo TOTP guardado no banco;
 *  - HMAC dos códigos de recuperação;
 *  - token de CSRF = HMAC(token da sessão).
 * Chaves diferentes por finalidade (derivação por rótulo), para um uso não servir de oráculo para outro.
 */
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes } from 'node:crypto';

export class AuthKey {
  private readonly master: Buffer;

  constructor(base64: string) {
    const key = Buffer.from(base64, 'base64');
    if (key.length !== 32) throw new Error('MC_AUTH_KEY deve ter 32 bytes em base64.');
    this.master = key;
  }

  static random(): AuthKey {
    return new AuthKey(randomBytes(32).toString('base64'));
  }

  private derive(label: string): Buffer {
    return createHmac('sha256', this.master).update(`mc360:${label}`).digest();
  }

  /** `v1.<iv>.<tag>.<texto cifrado>` em base64url. */
  encrypt(plain: string): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.derive('totp-secret'), iv);
    const ct = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
    return ['v1', iv, cipher.getAuthTag(), ct]
      .map((p) => (typeof p === 'string' ? p : p.toString('base64url')))
      .join('.');
  }

  decrypt(sealed: string): string {
    const [version, iv, tag, ct] = sealed.split('.');
    if (version !== 'v1' || !iv || !tag || !ct) throw new Error('segredo cifrado inválido');
    const decipher = createDecipheriv(
      'aes-256-gcm',
      this.derive('totp-secret'),
      Buffer.from(iv, 'base64url'),
    );
    decipher.setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([
      decipher.update(Buffer.from(ct, 'base64url')),
      decipher.final(),
    ]).toString('utf8');
  }

  /** Documentos de prova: `[1][iv 12][tag 16][cifrado]` (AES-256-GCM, chave própria derivada da mestra). */
  encryptBytes(plain: Buffer): Buffer {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.derive('claim-evidence'), iv);
    const ct = Buffer.concat([cipher.update(plain), cipher.final()]);
    return Buffer.concat([Buffer.from([1]), iv, cipher.getAuthTag(), ct]);
  }

  decryptBytes(sealed: Buffer): Buffer {
    if (sealed.length < 30 || sealed[0] !== 1) throw new Error('documento cifrado inválido');
    const decipher = createDecipheriv(
      'aes-256-gcm',
      this.derive('claim-evidence'),
      sealed.subarray(1, 13),
    );
    decipher.setAuthTag(sealed.subarray(13, 29));
    return Buffer.concat([decipher.update(sealed.subarray(29)), decipher.final()]);
  }

  recoveryHash(code: string): string {
    return createHmac('sha256', this.derive('recovery-code'))
      .update(normalizeRecovery(code))
      .digest('hex');
  }

  csrfFor(sessionToken: string): string {
    return createHmac('sha256', this.derive('csrf')).update(sessionToken).digest('base64url');
  }
}

/** Token opaco da sessão: 256 bits aleatórios. O banco guarda só o SHA-256. */
export const newSessionToken = (): string => randomBytes(32).toString('base64url');
export const hashToken = (token: string): string =>
  createHash('sha256').update(token).digest('hex');

const RECOVERY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // sem 0/O/1/I
export const normalizeRecovery = (code: string): string =>
  code.toUpperCase().replace(/[^A-Z0-9]/g, '');

/** 10 códigos `XXXXX-XXXXX` (≈ 50 bits cada), de uso único. Mostrados uma só vez. */
export function newRecoveryCodes(count = 10): string[] {
  return Array.from({ length: count }, () => {
    const bytes = randomBytes(10);
    const chars = Array.from(bytes, (b) => RECOVERY_ALPHABET[b % RECOVERY_ALPHABET.length]).join(
      '',
    );
    return `${chars.slice(0, 5)}-${chars.slice(5)}`;
  });
}
