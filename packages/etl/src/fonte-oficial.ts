/**
 * Fontes oficiais de VERIFICAÇÃO (Etapa 2; ADR 0017). Hoje: CNES — Cadastro Nacional de Estabelecimentos de Saúde
 * (Ministério da Saúde, API de dados abertos), coletado só com identificação, endereço e coordenadas (telefone e
 * e-mail descartados na coleta). Um candidato com o MESMO CNPJ num estabelecimento ativo do CNES está verificado
 * por fonte oficial; a coordenada do CNES vira a sugestão de pin (nível "oficial"), salvo quando parece padrão
 * (a mesma coordenada em 3+ estabelecimentos = provavelmente o centro da cidade, não o endereço).
 */
import { readFileSync } from 'node:fs';
import type { Ponto } from './geocodificador';

export interface RegistroOficial {
  fonte: 'cnes';
  /** Código no cadastro de origem (CNES). */
  ref: string;
  /** null quando a fonte não tem coordenada ou ela parece um padrão. */
  ponto: Ponto | null;
}

interface LinhaCnes {
  cnes: number | string;
  cnpj: string | null;
  desabilitado: number | string | null;
  lat: number | null;
  lng: number | null;
}

/** Lê o arquivo da coleta mínima do CNES; chave = CNPJ (14 caracteres) do próprio estabelecimento. */
export function lerCnes(conteudo: { estabelecimentos: LinhaCnes[] }): Map<string, RegistroOficial> {
  const chave = (l: LinhaCnes) => `${l.lat?.toFixed(5)},${l.lng?.toFixed(5)}`;
  const repetidas = new Map<string, number>();
  for (const l of conteudo.estabelecimentos)
    if (l.lat !== null && l.lng !== null)
      repetidas.set(chave(l), (repetidas.get(chave(l)) ?? 0) + 1);
  const mapa = new Map<string, RegistroOficial>();
  for (const l of conteudo.estabelecimentos) {
    // CNPJ alfanumérico (formato novo da Receita) também vale: só tira a pontuação.
    const cnpj = (l.cnpj ?? '').replace(/[^0-9A-Za-z]/g, '').toUpperCase();
    if (cnpj.length !== 14 || l.desabilitado) continue;
    const coordenadaBoa =
      l.lat !== null &&
      l.lng !== null &&
      Number.isFinite(l.lat) &&
      Number.isFinite(l.lng) &&
      Math.abs(l.lat) <= 90 &&
      Math.abs(l.lng) <= 180 &&
      (repetidas.get(chave(l)) ?? 0) < 3;
    mapa.set(cnpj, {
      fonte: 'cnes',
      ref: String(l.cnes),
      ponto: coordenadaBoa ? { lat: l.lat!, lng: l.lng! } : null,
    });
  }
  return mapa;
}

export const carregarCnes = (caminho: string) =>
  lerCnes(JSON.parse(readFileSync(caminho, 'utf8')) as { estabelecimentos: LinhaCnes[] });
