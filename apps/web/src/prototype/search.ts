/**
 * Busca do protótipo: sobre os dados fictícios, com as mesmas regras que o PRD pede para o guia
 * (tolerante a acentos e erros de digitação, sinônimos de categoria). Sem IA, sem afirmar estoque.
 */
import { PILOT_CATEGORIES, editDistance, foldText, typoTolerance } from '@mc360/domain';
import type { DemoBusiness } from './data';

export interface SearchParams {
  q?: string;
  categoria?: string;
  bairro?: string;
}

const CATEGORY_TERMS = new Map(
  PILOT_CATEGORIES.map((c) => [c.slug, [c.name, ...c.searchTerms].map(foldText)] as const),
);

function matchTerm(token: string, candidates: readonly string[]): number {
  let best = 0;
  for (const candidate of candidates) {
    for (const word of candidate.split(' ')) {
      if (word === token) best = Math.max(best, 4);
      else if (word.startsWith(token) && token.length >= 2) best = Math.max(best, 3);
      else if (token.length >= 3 && word.includes(token)) best = Math.max(best, 2);
      else if (typoTolerance(token) > 0 && editDistance(token, word) <= typoTolerance(token))
        best = Math.max(best, 1);
    }
  }
  return best;
}

/** Cada palavra da consulta precisa casar com nome, categoria ou sinônimo (E). Ranking por qualidade. */
export function searchDemo(items: readonly DemoBusiness[], params: SearchParams): DemoBusiness[] {
  const tokens = foldText(params.q ?? '')
    .split(' ')
    .filter(Boolean);
  const scored: { item: DemoBusiness; score: number }[] = [];
  for (const item of items) {
    if (params.categoria && item.categorySlug !== params.categoria) continue;
    if (params.bairro && item.address?.neighborhood !== params.bairro) continue;
    let score = 0;
    let ok = true;
    const nameWords = [foldText(item.name)];
    const terms = CATEGORY_TERMS.get(item.categorySlug) ?? [];
    for (const token of tokens) {
      const inName = matchTerm(token, nameWords);
      const inCategory = matchTerm(token, terms);
      if (inName === 0 && inCategory === 0) {
        ok = false;
        break;
      }
      score += inName * 2 + inCategory;
    }
    if (ok) scored.push({ item, score });
  }
  return scored
    .sort((a, b) => b.score - a.score || a.item.name.localeCompare(b.item.name, 'pt-BR'))
    .map((s) => s.item);
}

export function neighborhoodsOf(items: readonly DemoBusiness[]): string[] {
  return [...new Set(items.flatMap((i) => (i.address ? [i.address.neighborhood] : [])))].sort(
    (a, b) => a.localeCompare(b, 'pt-BR'),
  );
}

/** Estados de tela para revisão de design: ?estado=carregando|vazio|erro. */
export type ScreenState = 'ok' | 'carregando' | 'vazio' | 'erro';
export function parseScreenState(value: string | string[] | undefined): ScreenState {
  const v = Array.isArray(value) ? value[0] : value;
  return v === 'carregando' || v === 'vazio' || v === 'erro' ? v : 'ok';
}
