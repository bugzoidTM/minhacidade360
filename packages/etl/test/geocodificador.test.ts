import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { carregarIndiceDoRecorte, distanciaM, IndiceGeo } from '../src/geocodificador';

/** Cidade inventada: a rua "Avenida Brasil" atravessa Centro e Jardim Norte; há duas "Rua das Flores". */
function cidade(): IndiceGeo {
  const i = new IndiceGeo();
  // Avenida Brasil: 3 km de leste a oeste, com vértices só nas pontas (a densificação junta o trecho).
  i.adicionarRua('Avenida Brasil', [
    { lat: -17.5, lng: -39.75 },
    { lat: -17.5, lng: -39.72 },
  ]);
  // Rua das Flores em dois loteamentos distantes (homônimas).
  i.adicionarRua('Rua das Flores', [
    { lat: -17.48, lng: -39.75 },
    { lat: -17.48, lng: -39.749 },
  ]);
  i.adicionarRua('Rua das Flores', [
    { lat: -17.53, lng: -39.71 },
    { lat: -17.53, lng: -39.709 },
  ]);
  // Rua curta e única.
  i.adicionarRua('Travessa Presidente Getúlio Vargas', [
    { lat: -17.51, lng: -39.74 },
    { lat: -17.511, lng: -39.74 },
  ]);
  i.adicionarBairro('Centro', { lat: -17.501, lng: -39.745 });
  i.adicionarBairro('Centro', { lat: -17.5011, lng: -39.7451 }); // repetido na borda do ladrilho
  i.adicionarBairro('Jardim Norte', { lat: -17.481, lng: -39.7495 });
  i.adicionarBairro('Liberdade Dois', { lat: -17.529, lng: -39.7095 });
  i.adicionarPoi('Supermercado Bom Preço', { lat: -17.5002, lng: -39.7452 });
  return i;
}

describe('geocodificador pelo recorte próprio', () => {
  it('rua + bairro: ponto da rua mais perto do bairro, com raio de erro', () => {
    const s = cidade().geocodificar({ logradouro: 'Av. Brasil', bairro: 'Centro' });
    expect(s).toMatchObject({ nivel: 'rua_bairro', confianca: 'media', fonte: 'osm-recorte' });
    expect(distanciaM(s!, { lat: -17.5, lng: -39.745 })).toBeLessThan(60);
    expect(s!.raioM).toBeGreaterThanOrEqual(150);
  });

  it('o bairro escolhe entre ruas homônimas; sem bairro, homônima não vira pin', () => {
    const i = cidade();
    const norte = i.geocodificar({ logradouro: 'Rua das Flores', bairro: 'Jd. Norte' });
    expect(norte?.nivel).toBe('rua_bairro');
    expect(norte!.lat).toBeCloseTo(-17.48, 3);
    const sul = i.geocodificar({ logradouro: 'Rua das Flores', bairro: 'Liberdade II' });
    expect(sul!.lat).toBeCloseTo(-17.53, 3);
    expect(i.geocodificar({ logradouro: 'Rua das Flores', bairro: null })).toBeNull();
  });

  it('rua única sem bairro conhecido: meio da rua, confiança pela extensão', () => {
    const s = cidade().geocodificar({
      logradouro: 'Travessa Pres. Getulio Vargas',
      bairro: 'Inexistente',
    });
    expect(s).toMatchObject({ nivel: 'rua', confianca: 'media' });
    const longa = cidade().geocodificar({ logradouro: 'Avenida Brasil', bairro: null });
    expect(longa).toMatchObject({ nivel: 'rua', confianca: 'baixa' });
    expect(longa!.raioM).toBeGreaterThan(1000);
  });

  it('nome parcial e erro de digitação só valem quando um único nome casa', () => {
    const parcial = cidade().geocodificar({ logradouro: 'Rua Getulio Vargas', bairro: null });
    expect(parcial?.metodo).toBe('rua_parcial');
    const digitado = cidade().geocodificar({ logradouro: 'Avenida Brazil', bairro: 'Centro' });
    expect(digitado?.metodo).toBe('rua_aproximada+bairro');
    expect(digitado?.confianca).toBe('baixa');
  });

  it('só o bairro: centro do bairro, confiança baixa; nada casou: sem sugestão', () => {
    const s = cidade().geocodificar({ logradouro: 'Rua Que Nao Existe', bairro: 'Centro' });
    expect(s).toMatchObject({ nivel: 'bairro', confianca: 'baixa', raioM: 700 });
    expect(cidade().geocodificar({ logradouro: null, bairro: null })).toBeNull();
  });

  it('bairro homônimo de outra localidade do recorte: desempata pela rua e, sem rua, pelo miolo', () => {
    const i = cidade();
    // Outro "Centro", 20 km a leste (o recorte é um retângulo e pega localidades vizinhas).
    i.adicionarBairro('Centro', { lat: -17.5, lng: -39.56 });
    const comRua = i.geocodificar({ logradouro: 'Avenida Brasil', bairro: 'CENTRO' });
    expect(comRua?.nivel).toBe('rua_bairro');
    const semRua = i.geocodificar({ logradouro: 'Rua Que Nao Existe', bairro: 'Centro' });
    expect(semRua?.nivel).toBe('bairro');
    expect(semRua!.lng).toBeCloseTo(-39.745, 2);
  });

  it('bairro com palavra a mais na Receita casa pelo nome parcial, se for o único', () => {
    const i = cidade();
    i.adicionarBairro('Wilson Guimarães', { lat: -17.49, lng: -39.73 });
    const s = i.geocodificar({ logradouro: null, bairro: 'WILSON GUIMARAES SOARES' });
    expect(s).toMatchObject({ nivel: 'bairro', metodo: 'bairro_aproximado' });
  });

  it('ponto de interesse do OSM com o mesmo nome perto da rua: confiança alta', () => {
    const s = cidade().geocodificar({
      logradouro: 'Avenida Brasil',
      bairro: 'Centro',
      nome: 'Supermercado Bom Preco Ltda',
    });
    expect(s).toMatchObject({ nivel: 'poi', confianca: 'alta', raioM: 50 });
    // Mesmo nome, mas a rua informada fica longe do ponto: não casa.
    const longe = cidade().geocodificar({
      logradouro: 'Rua das Flores',
      bairro: 'Jardim Norte',
      nome: 'Supermercado Bom Preço',
    });
    expect(longe?.nivel).toBe('rua_bairro');
  });

  const recorte = resolve(
    __dirname,
    '../../../apps/explorer/.cache/tiles/teixeira-de-freitas.pmtiles',
  );
  it.skipIf(!existsSync(recorte))(
    'lê o recorte real de Teixeira de Freitas (ruas, bairros e pontos de interesse)',
    async () => {
      const indice = await carregarIndiceDoRecorte(recorte);
      const e = indice.estatisticas();
      expect(e.ruas).toBeGreaterThan(500);
      expect(e.bairros).toBeGreaterThan(30);
      const s = indice.geocodificar({
        logradouro: 'Avenida Presidente Getulio Vargas',
        bairro: 'Centro',
      });
      expect(s?.nivel).toMatch(/rua/);
      expect(s!.lat).toBeGreaterThan(-17.66);
      expect(s!.lat).toBeLessThan(-17.2);
      expect(s!.lng).toBeGreaterThan(-40.095);
      expect(s!.lng).toBeLessThan(-39.575);
    },
    60_000,
  );
});
