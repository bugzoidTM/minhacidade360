'use client';

/**
 * Mapa público da cidade (F1-03a). Carrega os pins da JANELA VISÍVEL pela API (`/map/pins?bbox=`), com os mesmos filtros
 * da lista, e mostra ao lado a lista das empresas dessa área — tudo o que o mapa faz também se faz pela lista
 * (acessibilidade). Empresa sem localização confirmada não vira pin: continua na lista completa da cidade.
 * Sem WebGL o mapa avisa e a lista da cidade inteira continua funcionando.
 */
import type { CityBoundaryResponse, MapPinsResponse } from '@mc360/contracts';
import { Alert, Button, LoadingList, StateBlock } from '@mc360/ui';
import dynamic from 'next/dynamic';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../lib/browser-api';
import type { Basemap } from '../lib/basemap';
import { filtersHref, pinsQuery, sortForList, type Bbox, type MapPin } from '../lib/map';

const CityMapCanvas = dynamic(() => import('./CityMapCanvas'), {
  ssr: false,
  loading: () => <p className="city-map__loading">Carregando o mapa…</p>,
});

/** Espera o mapa parar antes de consultar (arrastar dispara muitos movimentos). */
const SETTLE_MS = 250;

export function MapAreaList({
  city,
  pins,
  truncated,
  selected,
  onShow,
  listHref,
}: {
  city: string;
  pins: readonly MapPin[];
  truncated: boolean;
  selected: string | null;
  onShow?: (slug: string) => void;
  listHref: string;
}) {
  const ordered = sortForList(pins);
  const refs = useRef(new Map<string, HTMLLIElement>());
  useEffect(() => {
    if (selected) refs.current.get(selected)?.scrollIntoView?.({ block: 'nearest' });
  }, [selected]);
  return (
    <section className="mc-stack city-map__list" aria-labelledby="area-titulo">
      <h2 id="area-titulo">
        {pins.length === 0
          ? 'Nenhuma empresa nesta área do mapa'
          : pins.length === 1
            ? '1 empresa nesta área do mapa'
            : `${pins.length} empresas nesta área do mapa`}
      </h2>
      {truncated && (
        <Alert kind="aviso">
          Há mais empresas nesta área do que o mapa mostra de uma vez. Aproxime o mapa ou use a{' '}
          <a href={listHref}>lista completa</a>.
        </Alert>
      )}
      <p className="mc-small mc-muted">
        Só aparecem no mapa as empresas com endereço confirmado. As demais estão na{' '}
        <a href={listHref}>lista da cidade</a>.
      </p>
      {ordered.length > 0 && (
        <ul className="map-list">
          {ordered.map((p) => (
            <li
              key={p.id}
              ref={(el) => {
                if (el) refs.current.set(p.slug, el);
                else refs.current.delete(p.slug);
              }}
              aria-current={selected === p.slug ? 'true' : undefined}
            >
              <a href={`/${city}/empresas/${p.slug}`}>{p.name}</a>
              <span className="mc-small mc-muted">
                {p.category ?? 'Sem categoria'}
                {p.precision === 'aproximada' ? ' · localização aproximada' : ''}
              </span>
              {onShow && (
                <Button variant="ghost" onClick={() => onShow(p.slug)}>
                  Mostrar no mapa<span className="mc-sr-only">: {p.name}</span>
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function CityMap({
  city,
  bbox,
  boundary,
  basemap,
  q,
  category,
}: {
  city: string;
  bbox: Bbox;
  boundary: CityBoundaryResponse | null;
  basemap?: Basemap | null;
  q?: string;
  category?: string;
}) {
  const [view, setView] = useState<Bbox | null>(null);
  const [data, setData] = useState<MapPinsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [mapFailed, setMapFailed] = useState(false);
  const latest = useRef(0);
  const listHref = filtersHref(`/${city}`, q, category);

  const load = useCallback(
    async (window: Bbox) => {
      const id = ++latest.current;
      const r = await api<MapPinsResponse>(
        'GET',
        `/v1/cities/${city}/map/pins?${pinsQuery(window, q, category)}`,
      );
      if (id !== latest.current) return; // chegou uma janela mais nova enquanto esta respondia
      if (r.ok && r.data) {
        setError(null);
        setData(r.data);
      } else setError(r.error?.message ?? 'Não foi possível carregar as empresas desta área.');
    },
    [city, q, category],
  );

  useEffect(() => {
    if (!view) return;
    const t = setTimeout(() => void load(view), SETTLE_MS);
    return () => clearTimeout(t);
  }, [view, load]);

  const onBoundsChange = useCallback((b: Bbox) => setView(b), []);
  const onFailure = useCallback(() => {
    setMapFailed(true);
    setView(bbox); // sem mapa: a lista mostra a cidade inteira
  }, [bbox]);

  return (
    <div className="city-map">
      <div className="city-map__map">
        {mapFailed ? (
          <StateBlock kind="error" title="O mapa não está disponível neste aparelho">
            Seu navegador não conseguiu desenhar o mapa. As empresas da cidade estão na lista ao
            lado e na <a href={listHref}>lista completa</a>.
          </StateBlock>
        ) : (
          <div className="city-map__frame">
            <CityMapCanvas
              bbox={bbox}
              boundary={boundary}
              basemap={basemap}
              pins={data?.pins ?? []}
              selected={selected}
              onSelect={setSelected}
              onBoundsChange={onBoundsChange}
              onFailure={onFailure}
            />
          </div>
        )}
        <p className="results__map-note">
          {basemap ? (
            <>
              Ruas: © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> (recorte
              livre sob a ODbL: <a href="/tiles/LEIAME.txt">baixar</a>). As empresas são do guia.
            </>
          ) : (
            'Mapa simplificado: limite oficial do município e as empresas com endereço confirmado.'
          )}{' '}
          Pin amarelo = endereço exato; pin branco = localização aproximada.
        </p>
      </div>
      <div className="city-map__side">
        {error ? (
          <StateBlock
            kind="error"
            title="Não foi possível carregar as empresas"
            action={
              <Button variant="secondary" onClick={() => view && void load(view)}>
                Tentar de novo
              </Button>
            }
          >
            {error}
          </StateBlock>
        ) : !data ? (
          <LoadingList count={3} label="Carregando as empresas desta área" />
        ) : (
          <MapAreaList
            city={city}
            pins={data.pins}
            truncated={data.truncated}
            selected={selected}
            onShow={mapFailed ? undefined : setSelected}
            listHref={listHref}
          />
        )}
      </div>
    </div>
  );
}
