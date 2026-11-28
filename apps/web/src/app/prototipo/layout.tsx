import { PrototypeBanner } from '@mc360/ui';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { isPrototypeEnabled } from '../../prototype/flags';

export const dynamic = 'force-dynamic';

export default function PrototypeLayout({ children }: { children: ReactNode }) {
  if (!isPrototypeEnabled()) notFound();
  return (
    <>
      <PrototypeBanner>
        Protótipo de interface · todos os dados são fictícios · não é um serviço real
      </PrototypeBanner>
      <nav aria-label="Telas do protótipo" className="mc-container">
        <ul className="site-nav" style={{ paddingBlock: '0.5rem' }}>
          <li>
            <a href="/prototipo/busca">Busca</a>
          </li>
          <li>
            <a href="/prototipo/painel">Painel do comerciante</a>
          </li>
          <li>
            <a href="/prototipo">Estados das telas</a>
          </li>
        </ul>
      </nav>
      {children}
    </>
  );
}
