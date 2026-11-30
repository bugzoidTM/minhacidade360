import '@fontsource-variable/overpass';
import '@fontsource/atkinson-hyperlegible/400.css';
import '@fontsource/atkinson-hyperlegible/700.css';
import '@mc360/ui/styles.css';
import './site.css';
import { Logo, SkipLink } from '@mc360/ui';
import type { Metadata, Viewport } from 'next';
import { connection } from 'next/server';
import type { ReactNode } from 'react';
import { ServiceWorkerRegister } from '../components/pwa';
import { AccountNav } from '../components/session';
import { environmentNotice, indexingAllowed } from '../lib/site';

/** Indexação só em produção autorizada (lib/site.ts); o padrão em qualquer outro caso é NÃO indexar. */
export function generateMetadata(): Metadata {
  return {
    title: { default: 'MinhaCidade360', template: '%s · MinhaCidade360' },
    description: 'Tudo o que você procura, na sua cidade.',
    robots: indexingAllowed() ? { index: true, follow: true } : { index: false, follow: false },
    // PWA (F1-07b): o manifesto vem de app/manifest.ts; ícones gerados de public/icons/*.svg.
    icons: { icon: '/icons/icone-192.png', apple: '/icons/apple-touch-icon.png' },
    appleWebApp: { capable: true, title: 'MinhaCidade360', statusBarStyle: 'default' },
  };
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#0a4c8c',
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  // CSP com nonce (src/proxy.ts): o nonce é de cada requisição, então nenhuma página pode ser pré-gerada no build.
  await connection();
  const notice = environmentNotice();
  return (
    <html lang="pt-BR">
      <body>
        <SkipLink />
        <ServiceWorkerRegister />
        {notice && (
          <aside className="mc-proto-banner env-banner" role="note" aria-label="Ambiente de teste">
            {notice}
          </aside>
        )}
        <header className="site-header">
          <div className="mc-container site-header__row">
            <Logo href="/" />
            <p className="mc-small mc-muted">Teixeira de Freitas · BA</p>
            <AccountNav />
          </div>
        </header>
        <div id="conteudo" tabIndex={-1}>
          {children}
        </div>
        <footer className="site-footer">
          <div className="mc-container mc-cluster">
            <span>MinhaCidade360 é um produto NUTEF. Em construção.</span>
            <a href="/para-empresas">Para empresas</a>
          </div>
        </footer>
      </body>
    </html>
  );
}
