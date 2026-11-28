import { describe, expect, it } from 'vitest';
import {
  buildCnpj,
  cnpjBasico,
  computeCnpjCheckDigits,
  containsCpfLike,
  formatCnpj,
  isMatrizByOrdem,
  isValidCnpj,
  isValidSlug,
  maskCnpj,
  normalizeBrPhone,
  normalizeCnpj,
  redactEmails,
  slugify,
  stripCpfLike,
  uniqueSlug,
} from '../src';

describe('CNPJ', () => {
  it('valida CNPJ numérico conhecido, com ou sem pontuação', () => {
    expect(isValidCnpj('11.222.333/0001-81')).toBe(true);
    expect(isValidCnpj('11222333000181')).toBe(true);
  });

  it('rejeita dígito verificador errado, tamanho errado e sequências repetidas', () => {
    expect(isValidCnpj('11.222.333/0001-82')).toBe(false);
    expect(isValidCnpj('1122233300018')).toBe(false);
    expect(isValidCnpj('00000000000000')).toBe(false);
    expect(isValidCnpj('11111111111111')).toBe(false);
    expect(isValidCnpj('')).toBe(false);
  });

  it('calcula o DV do CNPJ alfanumérico (mesma regra, valor = ASCII − 48)', () => {
    expect(computeCnpjCheckDigits('12ABC34501DE')).toBe('35');
    expect(isValidCnpj('12.ABC.345/01DE-35')).toBe(true);
    expect(isValidCnpj('12ABC34501DE36')).toBe(false);
    // DV nunca pode ser letra
    expect(isValidCnpj('12ABC34501DEAB')).toBe(false);
  });

  it('continua aceitando minúsculas e rejeita caracteres fora de [0-9A-Z]', () => {
    expect(isValidCnpj('12abc34501de35')).toBe(true);
    expect(isValidCnpj('12ABC34501D!35')).toBe(false);
  });

  it('formata, mascara e decompõe', () => {
    expect(formatCnpj('11222333000181')).toBe('11.222.333/0001-81');
    expect(maskCnpj('11222333000181')).toBe('**.***.***/0001-81');
    expect(maskCnpj('lixo')).toBe('**.***.***/****-**');
    expect(cnpjBasico('11.222.333/0001-81')).toBe('11222333');
    expect(buildCnpj('11222333', '0001', '81')).toBe('11222333000181');
    expect(normalizeCnpj(' 11.222.333/0001-81 ')).toBe('11222333000181');
  });

  it('matriz é ordem 0001; filial é outra entidade', () => {
    expect(isMatrizByOrdem('0001')).toBe(true);
    expect(isMatrizByOrdem('0002')).toBe(false);
    expect(computeCnpjCheckDigits('112223330001')).not.toBe(computeCnpjCheckDigits('112223330002'));
  });
});

describe('slug', () => {
  it('remove acentos, pontuação e normaliza hifens', () => {
    expect(slugify('Padaria São José & Filhos Ltda.')).toBe('padaria-sao-jose-e-filhos-ltda');
    expect(slugify('  Açaí   do  Zé!!  ')).toBe('acai-do-ze');
    expect(slugify('???')).toBe('');
  });

  it('respeita o tamanho máximo sem terminar em hífen', () => {
    const slug = slugify('a'.repeat(40) + ' ' + 'b'.repeat(60), 50);
    expect(slug.length).toBeLessThanOrEqual(50);
    expect(slug.endsWith('-')).toBe(false);
  });

  it('gera slug único com sufixo numérico', () => {
    expect(uniqueSlug('loja', new Set())).toBe('loja');
    expect(uniqueSlug('loja', new Set(['loja']))).toBe('loja-2');
    expect(uniqueSlug('loja', new Set(['loja', 'loja-2']))).toBe('loja-3');
    expect(uniqueSlug('', new Set())).toBe('item');
  });

  it('valida o formato do slug', () => {
    expect(isValidSlug('teixeira-de-freitas')).toBe(true);
    expect(isValidSlug('Teixeira')).toBe(false);
    expect(isValidSlug('a--b')).toBe(false);
    expect(isValidSlug('')).toBe(false);
  });
});

describe('dados pessoais em campos empresariais', () => {
  it('detecta CPF em 11 dígitos, formatado e descaracterizado', () => {
    expect(containsCpfLike('MARIA DA SILVA 12345678901')).toBe(true);
    expect(containsCpfLike('Maria 123.456.789-01')).toBe(true);
    expect(containsCpfLike('Sócio ***.456.789-**')).toBe(true);
    expect(containsCpfLike('Mercado 24 Horas')).toBe(false);
    // CNPJ (14 dígitos) e CEP (8) não são CPF
    expect(containsCpfLike('11222333000181')).toBe(false);
    expect(containsCpfLike('45995-000')).toBe(false);
  });

  it('remove o CPF e deixa o resto do texto', () => {
    expect(stripCpfLike('MARIA DA SILVA 12345678901')).toBe('MARIA DA SILVA');
    expect(stripCpfLike('12345678901 JOSE')).toBe('JOSE');
  });

  it('normaliza telefone brasileiro e descarta lixo', () => {
    expect(normalizeBrPhone('73', '3011-1234')).toBe('7330111234');
    expect(normalizeBrPhone('73', '99991-2345')).toBe('73999912345');
    expect(normalizeBrPhone('7', '30111234')).toBeNull();
    expect(normalizeBrPhone('73', '00000000')).toBeNull();
    expect(normalizeBrPhone(null, null)).toBeNull();
  });

  it('redige e-mails para logs', () => {
    expect(redactEmails('contato: fulano@exemplo.com.br, ok')).toBe('contato: [email], ok');
  });
});
