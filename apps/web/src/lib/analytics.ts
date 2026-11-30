/**
 * Métricas de uso SEM dado pessoal (F1-07c, ADR 0015) — lado do navegador.
 * Manda só o tipo do evento e os slugs públicos (cidade, empresa, canal). Nada de cookie novo, identificador, texto
 * de busca ou endereço da página. Quem liga "não me acompanhe" (Global Privacy Control ou Do Not Track) não manda nada.
 * Falha de rede é ignorada: métrica nunca atrapalha a página.
 */
import type { AnalyticsEvent } from '@mc360/contracts';

interface PrivacyNavigator {
  globalPrivacyControl?: boolean;
  doNotTrack?: string | null;
}

export function trackingAllowed(nav: PrivacyNavigator = navigator as PrivacyNavigator): boolean {
  return nav.globalPrivacyControl !== true && nav.doNotTrack !== '1';
}

export function track(event: AnalyticsEvent, fetchImpl: typeof fetch = fetch): void {
  if (typeof window === 'undefined' || !trackingAllowed()) return;
  try {
    void fetchImpl('/api/v1/eventos', {
      method: 'POST',
      keepalive: true, // sobrevive à saída da página (o clique no WhatsApp abre outro app)
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(event),
    }).catch(() => undefined);
  } catch {
    /* navegador sem fetch/keepalive: deixa para lá */
  }
}
