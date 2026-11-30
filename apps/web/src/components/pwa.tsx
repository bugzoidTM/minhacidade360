'use client';
/**
 * PWA (F1-07b): registra o service worker (`public/sw.js`) só no build de produção — no desenvolvimento ele
 * atrapalharia o recarregamento automático — e o botão "Tentar de novo" da página offline.
 */
import { Button } from '@mc360/ui';
import { useEffect } from 'react';

export function ServiceWorkerRegister() {
  useEffect(() => {
    if (process.env.NODE_ENV !== 'production' || !('serviceWorker' in navigator)) return;
    navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {
      // Sem service worker o site funciona igual (só não fica instalável/offline): nada a fazer.
    });
  }, []);
  return null;
}

export function RetryButton() {
  return <Button onClick={() => window.location.reload()}>Tentar de novo</Button>;
}
