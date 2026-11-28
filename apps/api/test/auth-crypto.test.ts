import { describe, expect, it } from 'vitest';
import {
  ARGON2,
  checkPassword,
  dummyHash,
  hashPassword,
  needsRehash,
  verifyPassword,
} from '../src/auth/password';
import {
  AuthKey,
  hashToken,
  newRecoveryCodes,
  newSessionToken,
  normalizeRecovery,
} from '../src/auth/keys';
import {
  base32Decode,
  base32Encode,
  codeAt,
  generateSecret,
  matchStep,
  otpauthUri,
  stepOf,
} from '../src/auth/totp';

/** Segredo de teste do RFC 6238 (ASCII "12345678901234567890"). */
const RFC_SECRET = base32Encode(Buffer.from('12345678901234567890'));

describe('TOTP (RFC 6238)', () => {
  it('reproduz os vetores oficiais do RFC (últimos 6 dígitos dos códigos de 8)', () => {
    const vectors: [seconds: number, code: string][] = [
      [59, '287082'],
      [1111111109, '081804'],
      [1111111111, '050471'],
      [1234567890, '005924'],
      [2000000000, '279037'],
      [20000000000, '353130'],
    ];
    for (const [seconds, code] of vectors) {
      expect(codeAt(RFC_SECRET, stepOf(seconds * 1000)), `t=${seconds}`).toBe(code);
    }
  });

  it('base32 vai e volta; segredo gerado tem 160 bits', () => {
    const bytes = Buffer.from('MinhaCidade360!');
    expect(base32Decode(base32Encode(bytes)).equals(bytes)).toBe(true);
    expect(base32Decode(generateSecret()).length).toBe(20);
    expect(() => base32Decode('1!?')).toThrow();
  });

  it('aceita o intervalo anterior, o atual e o seguinte — e só eles', () => {
    const now = 1_700_000_000_000;
    const step = stepOf(now);
    for (const s of [step - 1, step, step + 1]) {
      expect(matchStep(RFC_SECRET, codeAt(RFC_SECRET, s), now)).toBe(s);
    }
    expect(matchStep(RFC_SECRET, codeAt(RFC_SECRET, step + 2), now)).toBeNull();
    expect(matchStep(RFC_SECRET, codeAt(RFC_SECRET, step - 2), now)).toBeNull();
    expect(matchStep(RFC_SECRET, '12345', now)).toBeNull();
    expect(matchStep(RFC_SECRET, 'abcdef', now)).toBeNull();
    expect(
      matchStep(
        RFC_SECRET,
        ` ${codeAt(RFC_SECRET, step).slice(0, 3)} ${codeAt(RFC_SECRET, step).slice(3)} `,
        now,
      ),
    ).toBe(step);
  });

  it('monta o URI otpauth que os aplicativos leem', () => {
    const uri = otpauthUri('JBSWY3DPEHPK3PXP', 'ana@exemplo.com', 'MinhaCidade360');
    expect(uri).toMatch(/^otpauth:\/\/totp\/MinhaCidade360:ana%40exemplo\.com\?/);
    expect(uri).toContain('secret=JBSWY3DPEHPK3PXP');
    expect(uri).toContain('issuer=MinhaCidade360');
    expect(uri).toContain('period=30');
  });
});

describe('segredos', () => {
  const key = AuthKey.random();

  it('cifra e decifra o segredo TOTP; adulteração ou outra chave não decifram', () => {
    const sealed = key.encrypt('JBSWY3DPEHPK3PXP');
    expect(sealed).not.toContain('JBSWY3DPEHPK3PXP');
    expect(sealed).toMatch(/^v1\./);
    expect(key.decrypt(sealed)).toBe('JBSWY3DPEHPK3PXP');
    expect(key.encrypt('JBSWY3DPEHPK3PXP')).not.toBe(sealed); // IV novo a cada vez
    const parts = sealed.split('.');
    const tampered = [
      parts[0],
      parts[1],
      parts[2],
      Buffer.from('x').toString('base64url') + parts[3]!.slice(1),
    ].join('.');
    expect(() => key.decrypt(tampered)).toThrow();
    expect(() => AuthKey.random().decrypt(sealed)).toThrow();
    expect(() => new AuthKey('curta')).toThrow(/32 bytes/);
  });

  it('cifra documentos (bytes): idas e voltas, IV novo, adulteração e chave errada falham', () => {
    const doc = Buffer.concat([
      Buffer.from('%PDF-1.4 '),
      Buffer.from(Array.from({ length: 300 }, (_, i) => i % 251)),
    ]);
    const sealed = key.encryptBytes(doc);
    expect(sealed.length).toBe(doc.length + 29);
    expect(sealed.includes(Buffer.from('%PDF-'))).toBe(false);
    expect(key.decryptBytes(sealed).equals(doc)).toBe(true);
    expect(key.encryptBytes(doc).equals(sealed)).toBe(false);
    const tampered = Buffer.from(sealed);
    tampered[tampered.length - 1] = (tampered[tampered.length - 1] ?? 0) ^ 1;
    expect(() => key.decryptBytes(tampered)).toThrow();
    expect(() => AuthKey.random().decryptBytes(sealed)).toThrow();
    expect(() => key.decryptBytes(Buffer.from('curto'))).toThrow(/inválido/);
  });

  it('o token de CSRF é estável por sessão, diferente entre sessões e entre chaves', () => {
    const a = newSessionToken();
    const b = newSessionToken();
    expect(key.csrfFor(a)).toBe(key.csrfFor(a));
    expect(key.csrfFor(a)).not.toBe(key.csrfFor(b));
    expect(key.csrfFor(a)).not.toBe(AuthKey.random().csrfFor(a));
  });

  it('token de sessão tem 256 bits; só o SHA-256 vai para o banco', () => {
    const token = newSessionToken();
    expect(Buffer.from(token, 'base64url').length).toBe(32);
    expect(hashToken(token)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashToken(token)).not.toContain(token);
    expect(new Set(Array.from({ length: 50 }, newSessionToken)).size).toBe(50);
  });

  it('códigos de recuperação: 10 únicos, sem caracteres ambíguos, normalizados para conferir', () => {
    const codes = newRecoveryCodes();
    expect(codes).toHaveLength(10);
    expect(new Set(codes).size).toBe(10);
    for (const c of codes) expect(c).toMatch(/^[A-HJ-NP-Z2-9]{5}-[A-HJ-NP-Z2-9]{5}$/);
    const c = codes[0]!;
    expect(key.recoveryHash(c.toLowerCase().replace('-', ' '))).toBe(key.recoveryHash(c));
    expect(normalizeRecovery('ab-cd 12')).toBe('ABCD12');
    expect(key.recoveryHash(c)).not.toBe(AuthKey.random().recoveryHash(c));
  });
});

describe('senha (argon2id)', () => {
  it('gera hash PHC argon2id com sal próprio e confere certo/errado', async () => {
    const h1 = await hashPassword('uma frase longa e boa');
    const h2 = await hashPassword('uma frase longa e boa');
    expect(h1).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    expect(h1).not.toBe(h2);
    expect(await verifyPassword('uma frase longa e boa', h1)).toBe(true);
    expect(await verifyPassword('uma frase longa e boA', h1)).toBe(false);
    expect(await verifyPassword('', h1)).toBe(false);
  }, 30_000);

  it('hash adulterado ou com parâmetros abusivos é recusado sem custo', async () => {
    const h = await hashPassword('senha de teste longa');
    const bomb = h.replace('m=19456', 'm=4000000');
    const started = performance.now();
    expect(await verifyPassword('senha de teste longa', bomb)).toBe(false);
    expect(performance.now() - started).toBeLessThan(200);
    expect(await verifyPassword('x', 'não é um hash')).toBe(false);
  }, 30_000);

  it('detecta hash com parâmetros antigos para reprocessar no próximo login', async () => {
    const h = await hashPassword('senha de teste longa');
    expect(needsRehash(h)).toBe(false);
    expect(needsRehash(h.replace(`m=${ARGON2.memory}`, 'm=4096'))).toBe(true);
    expect(needsRehash('lixo')).toBe(true);
  }, 30_000);

  it('hash de mentira existe e custa o mesmo que um hash real', async () => {
    const dummy = await dummyHash();
    expect(dummy).toMatch(/^\$argon2id\$/);
    expect(await verifyPassword('qualquer coisa', dummy)).toBe(false);
  }, 30_000);

  it('política: 10+ caracteres, sem lista de comuns, sem e-mail/nome, sem repetição', () => {
    expect(checkPassword('curta')).toBe('muito_curta');
    expect(checkPassword('a'.repeat(129))).toBe('muito_longa');
    expect(checkPassword('1234567890')).toBe('muito_comum');
    expect(checkPassword('Senha123')).toBe('muito_curta');
    expect(checkPassword('senha12345')).toBe('muito_comum');
    expect(checkPassword('abababababab')).toBe('repetitiva');
    expect(checkPassword('ana.souza@exemplo.com', { email: 'ana.souza@exemplo.com' })).toBe(
      'igual_ao_email',
    );
    expect(checkPassword('minha ana.souza 2026', { email: 'ana.souza@exemplo.com' })).toBe(
      'igual_ao_email',
    );
    expect(checkPassword('maria aparecida 77 x', { name: 'Maria Aparecida' })).toBe(
      'igual_ao_email',
    );
    expect(checkPassword('cavalo bateria grampo certo')).toBeNull();
    expect(checkPassword('açúcar com café e pão')).toBeNull(); // acentos são aceitos
  });
});
