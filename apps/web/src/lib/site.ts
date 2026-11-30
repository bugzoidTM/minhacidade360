/** Configuração de ambiente do site (lida no servidor, nunca enviada ao navegador). */

/** Endereço INTERNO da API (rede do stack). O navegador usa o caminho público /api/v1 pelo Traefik. */
export const apiBase = (): string => process.env.MC_API_URL ?? 'http://127.0.0.1:4000';

/** URL pública do site, sem barra final (ex.: https://minhacidade360.exemplo). Vazia = desconhecida. */
export const siteUrl = (): string => (process.env.MC_SITE_URL ?? '').replace(/\/+$/, '');

/**
 * Indexação por buscadores: só em PRODUÇÃO, com autorização explícita e URL pública conhecida.
 * Teste, staging e local NUNCA são indexáveis, mesmo que a variável esteja ligada por engano.
 * (Nenhuma cidade está pública ainda: a decisão de abrir é do dono — F1-08.)
 */
export const indexingAllowed = (): boolean =>
  process.env.MC_ENV === 'production' &&
  process.env.MC_ALLOW_INDEXING === 'true' &&
  siteUrl() !== '';

/**
 * Aviso de ambiente: fora de produção (staging público, teste interno, local) toda página mostra que os dados são
 * fictícios — ninguém pode tomar uma empresa de teste por real (PRD: "nenhum fixture deve aparecer como real").
 */
export const environmentNotice = (): string | null =>
  process.env.MC_ENV === 'production'
    ? null
    : 'Ambiente de teste do MinhaCidade360: as empresas mostradas aqui são fictícias. Não informe dados reais.';

/**
 * Canal de suporte (F1-08): e-mail definido pelo dono em `MC_SUPPORT_EMAIL`. Sem ele, as páginas apontam para os
 * canais que já existem (correção, denúncia e o próprio pedido).
 */
export const supportEmail = (): string | null => {
  const v = (process.env.MC_SUPPORT_EMAIL ?? '').trim();
  return /^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']+$/.test(v) ? v : null;
};
