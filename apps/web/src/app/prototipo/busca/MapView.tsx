'use client';

/**
 * Mapa 2D (F0-06). MapLibre GL JS com ZERO serviço de mapa de terceiros: fundo liso, limite
 * municipal oficial (IBGE) e pontos próprios agrupados em cluster. Um mapa-base (PMTiles próprio)
 * é decisão pendente (docs/adr/0003). Sem WebGL, avisa e a lista continua completa (F1-04).
 */
import { bboxOfArea } from '@mc360/domain';
import { StateBlock } from '@mc360/ui';
import * as maplibregl from 'maplibre-gl';
import type { GeoJSONSource, Map as MapLibreMap } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { useEffect, useRef, useState } from 'react';
import { boundary } from '../../../prototype/data';

export interface Pin {
  slug: string;
  name: string;
  lon: number;
  lat: number;
}

// O worker é servido da nossa origem (ver scripts/copy-maplibre-worker.mjs e a CSP em next.config.ts).
maplibregl.setWorkerUrl('/vendor/maplibre/maplibre-gl-worker.mjs');

const STYLE: maplibregl.StyleSpecification = {
  version: 8,
  sources: {},
  layers: [{ id: 'fundo', type: 'background', paint: { 'background-color': '#eaf0f4' } }],
};

const toCollection = (pins: readonly Pin[]) => ({
  type: 'FeatureCollection' as const,
  features: pins.map((p) => ({
    type: 'Feature' as const,
    properties: { slug: p.slug, name: p.name },
    geometry: { type: 'Point' as const, coordinates: [p.lon, p.lat] },
  })),
});

export interface MapViewProps {
  pins: readonly Pin[];
  selected: string | null;
  onSelect: (slug: string | null) => void;
}

export default function MapView({ pins, selected, onSelect }: MapViewProps) {
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const onSelectRef = useRef(onSelect);
  const [ready, setReady] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  useEffect(() => {
    onSelectRef.current = onSelect;
  }, [onSelect]);

  useEffect(() => {
    if (!container.current) return;
    let map: MapLibreMap;
    try {
      const [w, s, e, n] = bboxOfArea(boundary);
      map = new maplibregl.Map({
        container: container.current,
        style: STYLE,
        bounds: [w, s, e, n],
        fitBoundsOptions: { padding: 24 },
        attributionControl: false,
        cooperativeGestures: true,
      });
    } catch (error) {
      setFailure(error instanceof Error ? error.message : 'falha ao iniciar o mapa');
      return;
    }
    mapRef.current = map;
    map.addControl(
      new maplibregl.AttributionControl({
        compact: true,
        customAttribution: 'Limite municipal: IBGE · Pontos fictícios',
      }),
    );
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');

    map.on('load', () => {
      map.addSource('cidade', {
        type: 'geojson',
        data: { type: 'Feature', properties: {}, geometry: boundary },
      });
      map.addLayer({
        id: 'cidade-area',
        type: 'fill',
        source: 'cidade',
        paint: { 'fill-color': '#0a4c8c', 'fill-opacity': 0.07 },
      });
      map.addLayer({
        id: 'cidade-limite',
        type: 'line',
        source: 'cidade',
        paint: { 'line-color': '#0a4c8c', 'line-width': 2 },
      });
      map.addSource('empresas', {
        type: 'geojson',
        data: toCollection([]),
        cluster: true,
        clusterRadius: 42,
        clusterMaxZoom: 14,
      });
      map.addLayer({
        id: 'grupos',
        type: 'circle',
        source: 'empresas',
        filter: ['has', 'point_count'],
        paint: {
          'circle-color': ['step', ['get', 'point_count'], '#0a4c8c', 6, '#073461'],
          'circle-radius': ['step', ['get', 'point_count'], 16, 6, 22, 14, 28],
          'circle-stroke-color': '#ffffff',
          'circle-stroke-width': 3,
        },
      });
      map.addLayer({
        id: 'pontos',
        type: 'circle',
        source: 'empresas',
        filter: ['!', ['has', 'point_count']],
        paint: {
          'circle-color': '#f2b705',
          'circle-radius': 9,
          'circle-stroke-color': '#14202b',
          'circle-stroke-width': 2.5,
        },
      });
      map.addLayer({
        id: 'ponto-selecionado',
        type: 'circle',
        source: 'empresas',
        filter: ['==', ['get', 'slug'], ''],
        paint: {
          'circle-color': 'rgba(0,0,0,0)',
          'circle-radius': 15,
          'circle-stroke-color': '#14202b',
          'circle-stroke-width': 4,
        },
      });

      map.on('click', 'pontos', (event) => {
        const slug = event.features?.[0]?.properties?.slug as string | undefined;
        if (slug) onSelectRef.current(slug);
      });
      map.on('click', 'grupos', async (event) => {
        const feature = event.features?.[0];
        if (!feature) return;
        const source = map.getSource('empresas') as GeoJSONSource;
        const zoom = await source.getClusterExpansionZoom(feature.properties?.cluster_id as number);
        map.easeTo({
          center: (feature.geometry as unknown as { coordinates: [number, number] }).coordinates,
          zoom,
        });
      });
      for (const layer of ['pontos', 'grupos']) {
        map.on('mouseenter', layer, () => (map.getCanvas().style.cursor = 'pointer'));
        map.on('mouseleave', layer, () => (map.getCanvas().style.cursor = ''));
      }
      setReady(true);
    });
    map.on('error', (event) => {
      if (/webgl/i.test(String(event.error?.message))) setFailure(String(event.error.message));
    });

    return () => {
      setReady(false);
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // Carrega os pontos do resultado atual.
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    (map.getSource('empresas') as GeoJSONSource).setData(toCollection(pins));
  }, [ready, pins]);

  // Destaca e centraliza o ponto escolhido.
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    map.setFilter('ponto-selecionado', ['==', ['get', 'slug'], selected ?? '']);
    const pin = pins.find((p) => p.slug === selected);
    if (pin) map.easeTo({ center: [pin.lon, pin.lat], zoom: Math.max(map.getZoom(), 14.5) });
  }, [ready, selected, pins]);

  if (failure) {
    return (
      <StateBlock kind="error" title="O mapa não está disponível neste aparelho">
        Seu navegador não conseguiu iniciar o mapa. A lista de empresas continua completa e funciona
        normalmente.
      </StateBlock>
    );
  }
  return <div ref={container} className="map-canvas" data-ready={ready} />;
}
