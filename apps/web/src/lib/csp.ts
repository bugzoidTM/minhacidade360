/**
 * Política de segurança de conteúdo (CSP) do site (F1-07e, pendência da ADR 0001).
 *
 * Scripts: SÓ com o nonce da requisição + 'strict-dynamic' (o que um script confiável carregar também é confiável:
 * os pedaços do Next e o MapLibre sob demanda). Nada de 'unsafe-inline' em script: um <script> injetado por XSS não
 * tem o nonce e não roda. 'self' fica para navegadores antigos (CSP 2), que ignoram 'strict-dynamic'.
 *
 * Estilos: 'unsafe-inline' CONTINUA (risco aceito, registrado na ADR 0013): atributos `style` do React e do MapLibre e
 * os <style> que o modo de desenvolvimento injeta. Estilo injetado não executa código; o ganho de segurança está nos
 * scripts.
 *
 * Nenhum host de terceiros em nenhuma diretiva.
 */

export interface CspOptions {
  /** Desenvolvimento: o React usa `eval` para pilhas de erro e o Next abre WebSocket do recarregamento. */
  dev: boolean;
}

const NONCE = /^[A-Za-z0-9+/]{22}==$/;

/** Nonce novo por requisição: 128 bits aleatórios em base64 (imprevisível; nunca reaproveitado). */
export function newNonce(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return btoa(String.fromCharCode(...bytes));
}

/** Política das PÁGINAS (documentos HTML), com o nonce da requisição. */
export function pageCsp(nonce: string, { dev }: CspOptions): string {
  if (!NONCE.test(nonce)) throw new Error('nonce inválido');
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ''}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    `connect-src 'self'${dev ? ' ws: wss:' : ''}`,
    "worker-src 'self' blob:",
    "child-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
}

/**
 * Política dos arquivos estáticos que viram contexto próprio (o worker do MapLibre em /vendor): sem inline nenhum,
 * só a própria origem.
 */
export const STATIC_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "worker-src 'self' blob:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
].join('; ');
