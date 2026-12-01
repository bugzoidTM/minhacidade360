/**
 * Configuração do Explorer (prova de conceito, F1B). Nada aqui é segredo.
 */

/** Cidade aberta quando o endereço não traz uma (dev/demonstração). */
export const CIDADE_PADRAO = {
  // Vazio = a primeira cidade aberta ao público (API). No desenvolvimento local, a cidade fictícia do Explorer.
  cidade: import.meta.env.VITE_MC_CIDADE ?? (import.meta.env.DEV ? 'explorer-demo' : ''),
};

/**
 * Cidades FICTÍCIAS de demonstração: todo marcador delas é "DADO DE TESTE" (PRD: nenhum dado sintético aparece como
 * real). Além disso, o cartão confere a fonte do perfil (`sintetico`).
 */
export const CIDADES_DE_DEMONSTRACAO = new Set([
  'explorer-demo',
  'mapa-local',
  'cidade-demo',
  // staging público (dados sintéticos)
  'cidade-sintetica',
]);

/** Recorte de ruas (PMTiles próprio, ADR 0003) que cobre cada cidade. Cidade fora da lista = sem ruas. */
export const RECORTE_DA_CIDADE: Record<string, string> = {
  'teixeira-de-freitas': 'teixeira-de-freitas',
  'explorer-demo': 'teixeira-de-freitas',
  'mapa-local': 'teixeira-de-freitas',
};

/** Cores das camadas por categoria (paleta própria, contraste ≥ 3:1 sobre o fundo escuro). */
export const COR_DA_CATEGORIA: Record<string, string> = {
  alimentacao: '#ffb347',
  supermercados: '#7bd88f',
  'farmacias-e-saude': '#ff6b81',
  'oficinas-e-autopecas': '#9aa5ff',
  construcao: '#f9d65c',
  'servicos-domesticos-e-tecnicos': '#5fd3e0',
  vestuario: '#e08cff',
  beleza: '#ff9ecb',
  hospedagem: '#8fd3ff',
  'comercio-geral': '#d0d6e0',
};
export const COR_SEM_CATEGORIA = '#c8ced8';

export const ATRIBUICAO = {
  ruas: '© OpenStreetMap (ODbL) · recorte Protomaps',
  limite: 'Limite municipal: IBGE',
  ceu: 'Céu: Yale Bright Star Catalogue (CDS) · Via Láctea: ESO/S. Brunier (CC BY 4.0)',
  globo: 'Globo: Natural Earth II (domínio público), via CesiumJS',
  gev: "Inclui código do God's Eye View © 2026 Bilawal Sidhu (licença MIT)",
};
