/**
 * Destino depois do login. Só aceita caminho do PRÓPRIO site: `//outro.site`, `/\outro.site`, `https://…`,
 * `javascript:` e caminhos da API viram o padrão (redirecionamento aberto é como se rouba login em phishing).
 */
export function safeNext(raw: string | string[] | undefined | null, fallback = '/conta'): string {
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (typeof value !== 'string' || value.length === 0 || value.length > 300) return fallback;
  if (!value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\')) return fallback;
  for (const ch of value) {
    const code = ch.charCodeAt(0);
    if (code < 32 || code === 127 || ch === '\\') return fallback;
  }
  if (value === '/api' || value.startsWith('/api/')) return fallback;
  return value;
}
