'use client';

import { Badge, BusinessCard, Button, Chip, LoadingList } from '@mc360/ui';
import dynamic from 'next/dynamic';
import { useCallback, useEffect, useRef, useState } from 'react';
import { claimBadge } from '../../../prototype/badges';
import type { DemoBusiness } from '../../../prototype/data';
import { formatDate } from '../../../prototype/format';
import type { Pin } from './MapView';

// O mapa (MapLibre) só é baixado quando a pessoa chega a vê-lo.
const MapView = dynamic(() => import('./MapView'), {
  ssr: false,
  loading: () => <LoadingList count={1} label="Carregando o mapa" />,
});

export function ResultsPane({ items }: { items: readonly DemoBusiness[] }) {
  const [selected, setSelected] = useState<string | null>(null);
  const [view, setView] = useState<'lista' | 'mapa'>('lista');
  const cards = useRef(new Map<string, HTMLLIElement>());

  const pins: Pin[] = items.flatMap((b) =>
    b.position ? [{ slug: b.slug, name: b.name, lon: b.position[0], lat: b.position[1] }] : [],
  );

  const select = useCallback((slug: string | null) => setSelected(slug), []);

  // Escolher um pin no mapa destaca e rola até o cartão correspondente na lista.
  useEffect(() => {
    if (selected && view === 'lista')
      cards.current.get(selected)?.scrollIntoView({ block: 'nearest' });
  }, [selected, view]);

  const selectedName = items.find((b) => b.slug === selected)?.name;

  return (
    <div className="results" data-view={view}>
      <div className="results__tabs" role="group" aria-label="Alternar entre lista e mapa">
        <Chip pressed={view === 'lista'} onClick={() => setView('lista')}>
          Lista
        </Chip>
        <Chip pressed={view === 'mapa'} onClick={() => setView('mapa')}>
          Mapa
        </Chip>
      </div>

      <div className="results__list-wrap">
        <ol className="mc-list">
          {items.map((b) => (
            <li
              key={b.slug}
              ref={(el) => {
                if (el) cards.current.set(b.slug, el);
                else cards.current.delete(b.slug);
              }}
            >
              <BusinessCard
                name={b.name}
                href={`/prototipo/empresa/${b.slug}`}
                categoryName={b.categoryName}
                address={b.address}
                badges={
                  <>
                    <Badge tone="warning">Fictício</Badge>
                    {claimBadge(b.claim)}
                  </>
                }
                freshness={`Atualizado em ${formatDate(b.updatedAt)} · Fonte: dados fictícios`}
                selected={selected === b.slug}
                mapAction={
                  b.position ? (
                    <div>
                      <Button
                        variant="secondary"
                        onClick={() => {
                          select(b.slug);
                          setView('mapa');
                        }}
                      >
                        Ver no mapa
                      </Button>
                    </div>
                  ) : (
                    <p className="mc-hint">Sem localização precisa: aparece só na lista.</p>
                  )
                }
              />
            </li>
          ))}
        </ol>
      </div>

      <div className="results__map-wrap">
        <div className="results__map" role="region" aria-label="Mapa das empresas">
          <MapView pins={pins} selected={selected} onSelect={select} />
        </div>
        <p className="results__map-note" aria-live="polite">
          {selectedName
            ? `Selecionado: ${selectedName}.`
            : `${pins.length} de ${items.length} resultados têm localização precisa.`}{' '}
          Tudo o que o mapa mostra também está na lista.
        </p>
      </div>
    </div>
  );
}
