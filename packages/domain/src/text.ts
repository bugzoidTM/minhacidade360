/** Texto para busca: tolerante a acentos, caixa e pequenos erros de digitação (PRD 2.1). */

/** Minúsculas, sem acentos, espaços colapsados. */
export function foldText(input: string): string {
  return input
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** Distância de Damerau-Levenshtein restrita (transposição conta 1). */
export function editDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > 3) return Math.max(a.length, b.length);
  const prev2: number[] = [];
  let prev: number[] = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row: number[] = [i];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let value = Math.min(
        (prev[j] as number) + 1,
        (row[j - 1] as number) + 1,
        (prev[j - 1] as number) + cost,
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        value = Math.min(value, (prev2[j - 2] as number) + 1);
      }
      row[j] = value;
    }
    prev2.splice(0, prev2.length, ...prev);
    prev = row;
  }
  return prev[b.length] as number;
}

/** Quantos erros de digitação toleramos em um termo (termos curtos não toleram nenhum). */
export function typoTolerance(term: string): number {
  return term.length >= 8 ? 2 : term.length >= 5 ? 1 : 0;
}
