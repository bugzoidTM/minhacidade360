'use client';
/**
 * Pontos de métrica nas páginas públicas (F1-07c): uma visita/perfil/busca ao abrir a página e o "contato iniciado"
 * (métrica norte) no clique em um canal de contato do perfil. Deduplicação, filtro de robôs e de equipe: na API.
 */
import type { AnalyticsEvent } from '@mc360/contracts';
import { CONTACT_CHANNELS } from '@mc360/contracts';
import { useEffect, useRef } from 'react';
import { track } from '../lib/analytics';

/** Manda o evento uma vez quando a página abre. */
export function TrackView({ event }: { event: AnalyticsEvent }) {
  const sent = useRef(false);
  const key = JSON.stringify(event);
  useEffect(() => {
    if (sent.current) return;
    sent.current = true;
    track(JSON.parse(key) as AnalyticsEvent);
  }, [key]);
  return null;
}

type Channel = (typeof CONTACT_CHANNELS)[number];
const isChannel = (v: string | undefined): v is Channel =>
  (CONTACT_CHANNELS as readonly string[]).includes(v ?? '');

/**
 * Escuta cliques em links marcados com `data-mc-contato="<canal>"` (o perfil continua renderizado no servidor; aqui só
 * se observa o clique, sem mudar o link).
 */
export function ContactTracker({ city, business }: { city: string; business: string }) {
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const link = (e.target as Element | null)?.closest?.('a[data-mc-contato]');
      const canal = link?.getAttribute('data-mc-contato') ?? undefined;
      if (isChannel(canal)) track({ tipo: 'contato', cidade: city, empresa: business, canal });
    };
    document.addEventListener('click', onClick);
    return () => document.removeEventListener('click', onClick);
  }, [city, business]);
  return null;
}
