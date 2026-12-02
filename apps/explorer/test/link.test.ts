import { describe, expect, it } from 'vitest';
import { codificarVisao, decodificarVisao, type Visao } from '../src/link';
import { cidadeNoGuia, lerRota, linkDaEmpresa, linkDaVisao, perfilNoGuia } from '../src/rota';

const visao: Visao = {
  lat: -17.53857,
  lon: -39.72925,
  alt: 300,
  heading: 12.3,
  pitch: -35,
  modo: '3d',
  ocultas: ['beleza', 'hospedagem'],
  empresa: 'demo-9-farmacia-ficticia-vida',
};

describe('link compacto da visão (protocolo wire.js do God’s Eye View, tabela nossa)', () => {
  it('ida e volta preserva a visão (lat/lon em 1e-5 grau ≈ 1 m)', () => {
    const v = decodificarVisao(codificarVisao(visao));
    expect(v).not.toBeNull();
    expect(v!.lat).toBeCloseTo(visao.lat, 5);
    expect(v!.lon).toBeCloseTo(visao.lon, 5);
    expect(v!.alt).toBe(300);
    expect(v!.heading).toBeCloseTo(12.3, 1);
    expect(v!.pitch).toBe(-35);
    expect(v!.modo).toBe('3d');
    expect(v!.ocultas).toEqual(['beleza', 'hospedagem']);
    expect(v!.empresa).toBe(visao.empresa);
  });

  it('modo 2D, sem camadas ocultas e sem empresa', () => {
    const v = decodificarVisao(
      codificarVisao({ ...visao, modo: '2d', ocultas: [], empresa: null }),
    );
    expect(v).toMatchObject({ modo: '2d', ocultas: [], empresa: null });
  });

  it('código curto (cabe num QR e numa mensagem)', () => {
    expect(codificarVisao({ ...visao, ocultas: [], empresa: null }).length).toBeLessThan(40);
  });

  it('link adulterado, truncado ou de outra versão cai na visão padrão (null)', () => {
    const codigo = codificarVisao(visao);
    const trocado = codigo[5] === 'A' ? 'B' : 'A';
    expect(decodificarVisao(codigo.slice(0, 5) + trocado + codigo.slice(6))).toBeNull();
    expect(decodificarVisao(codigo.slice(0, -3))).toBeNull();
    expect(decodificarVisao('')).toBeNull();
    expect(decodificarVisao('não é base64!')).toBeNull();
    expect(decodificarVisao('A'.repeat(500))).toBeNull();
  });

  it('valores fora de faixa são limitados na ida (nunca geram link inválido)', () => {
    const v = decodificarVisao(
      codificarVisao({ ...visao, lat: 123, alt: 5, pitch: 20, heading: -30 }),
    );
    expect(v).toMatchObject({ lat: 90, alt: 10, pitch: 0 });
    expect(v!.heading).toBeCloseTo(330, 1);
  });

  it('slug inválido nunca entra no link', () => {
    const v = decodificarVisao(
      codificarVisao({ ...visao, empresa: '<script>', ocultas: ['ok', 'Não Pode', '../x'] }),
    );
    expect(v!.empresa).toBeNull();
    expect(v!.ocultas).toEqual(['ok']);
  });
});

describe('rota do Explorer (mesmo padrão do guia: /{cidade})', () => {
  const padrao = { cidade: 'explorer-demo' };
  it('lê cidade, visão, empresa e modo leve', () => {
    const codigo = codificarVisao(visao);
    const r = lerRota(
      new URL(`https://x/explorar/teixeira-de-freitas?v=${codigo}&e=padaria-sol&leve=1`),
      padrao,
    );
    expect(r).toMatchObject({ cidade: 'teixeira-de-freitas', empresa: 'padaria-sol', leve: true });
    expect(r.visao?.empresa).toBe(visao.empresa);
  });
  it('endereço inválido abre a cidade padrão; empresa inválida é ignorada', () => {
    const r = lerRota(new URL('https://x/explorar/BAHIA/../../etc?e=<x>&v=lixo'), padrao);
    expect(r).toMatchObject({ cidade: 'explorer-demo', empresa: null, visao: null, leve: false });
  });
  it('links para o guia seguem as rotas dele', () => {
    expect(perfilNoGuia('teixeira-de-freitas', 'padaria-sol')).toBe(
      '/teixeira-de-freitas/empresas/padaria-sol',
    );
    expect(cidadeNoGuia('teixeira-de-freitas')).toBe('/teixeira-de-freitas/mapa');
    expect(linkDaVisao('https://a.b', 'teixeira-de-freitas', 'XYZ')).toBe(
      'https://a.b/explorar/teixeira-de-freitas?v=XYZ',
    );
    // compartilhar a empresa: o link estável que o guia também usa, e que o Explorer lê de volta
    const daEmpresa = linkDaEmpresa('https://a.b', 'teixeira-de-freitas', 'padaria-sol');
    expect(daEmpresa).toBe('https://a.b/explorar/teixeira-de-freitas?e=padaria-sol');
    expect(lerRota(new URL(daEmpresa), { cidade: 'outra' })).toMatchObject({
      cidade: 'teixeira-de-freitas',
      empresa: 'padaria-sol',
      visao: null,
    });
  });
});
