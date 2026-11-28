/** "2026-11-28" → "28/11/2026" (sem fuso: é uma data de calendário, não um instante). */
export function formatDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
}

export function plural(n: number, one: string, many: string): string {
  return n === 1 ? one : many;
}
