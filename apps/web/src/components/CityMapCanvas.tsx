'use client';

/**
 * Desenho do mapa público (F1-03a) com MapLibre GL JS e ZERO serviço de mapa de terceiros: fundo liso, limite oficial do
 * município (IBGE) e os pins da janela visível, agrupados no próprio navegador. O mapa-base com ruas (PMTiles próprio,
 * ADR 0003) depende do parecer jurídico. Carregado só quando a pessoa abre o mapa (next/dynamic, ~1 MB).
 */
import type { CityBoundaryResponse } from '@mc360/contracts';
import * as maplibregl from 'maplibre-gl';
import type { GeoJSONSource, Map as MapLibreMap } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { Protocol } from 'pmtiles';
import { useEffect, useRef, useState } from 'react';
import { basemapStyle, type Basemap } from '../lib/basemap';
import { pinsToCollection, type Bbox, type MapPin } from '../lib/map';

// Leitor de PMTiles (BSD-3): o MapLibre pede "pmtiles://..." e o arquivo é lido em pedaços (Range) da nossa origem.
let pmtilesReady = false;
function ensurePmtiles() {
  if (pmtilesReady) return;
  maplibregl.addProtocol('pmtiles', new Protocol().tile);
  pmtilesReady = true;
}

// O worker é servido da nossa origem (scripts/copy-maplibre-worker.mjs; CSP worker-src 'self').
maplibregl.setWorkerUrl('/vendor/maplibre/maplibre-gl-worker.mjs');

const STYLE: maplibregl.StyleSpecification = {
  version: 8,
  sources: {},
  layers: [{ id: 'fundo', type: 'background', paint: { 'background-color': '#eaf0f4' } }],
};

export interface CityMapCanvasProps {
  /** Limites da cidade [oeste, sul, leste, norte]: enquadramento inicial. */
  bbox: Bbox;
  boundary: CityBoundaryResponse | null;
  /** Mapa-base com ruas (recorte do OpenStreetMap servido em /tiles). Ausente = fundo liso de antes. */
  basemap?: Basemap | null;
  pins: readonly MapPin[];
  selected: string | null;
  onSelect: (slug: string) => void;
  /** Janela visível depois de cada movimento (o pai consulta os pins). */
  onBoundsChange: (bbox: Bbox) => void;
  /** O navegador não consegue desenhar (sem WebGL): o pai mostra a lista sozinha. */
  onFailure: () => void;
}

export default function CityMapCanvas({
  bbox,
  boundary,
  basemap,
  pins,
  selected,
  onSelect,
  onBoundsChange,
  onFailure,
}: CityMapCanvasProps) {
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const handlers = useRef({ onSelect, onBoundsChange, onFailure });
  const [ready, setReady] = useState(false);

  useEffect(() => {
    handlers.current = { onSelect, onBoundsChange, onFailure };
  }, [onSelect, onBoundsChange, onFailure]);

  useEffect(() => {
    if (!container.current) return;
    let map: MapLibreMap;
    try {
      map = new maplibregl.Map({
        container: container.current,
        style: basemap ? (ensurePmtiles(), basemapStyle(basemap, window.location.origin)) : STYLE,
        bounds: bbox,
        fitBoundsOptions: { padding: 24 },
        attributionControl: false,
        cooperativeGestures: true,
      });
    } catch {
      handlers.current.onFailure();
      return;
    }
    mapRef.current = map;
    map.addControl(
      new maplibregl.AttributionControl({
        compact: true,
        customAttribution: boundary?.attribution ?? 'Limite municipal: IBGE',
      }),
    );
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');

    const report = () => {
      const b = map.getBounds();
      handlers.current.onBoundsChange([b.getWest(), b.getSouth(), b.getEast(), b.getNorth()]);
    };

    map.on('load', () => {
      if (boundary) {
        map.addSource('cidade', {
          type: 'geojson',
          data: { type: 'Feature', properties: {}, geometry: boundary.geometry as never },
        });
        map.addLayer({
          id: 'cidade-area',
          type: 'fill',
          source: 'cidade',
          paint: { 'fill-color': '#0a4c8c', 'fill-opacity': 0.06 },
        });
        map.addLayer({
          id: 'cidade-limite',
          type: 'line',
          source: 'cidade',
          paint: { 'line-color': '#0a4c8c', 'line-width': 2 },
        });
      }
      map.addSource('empresas', {
        type: 'geojson',
        data: pinsToCollection([]),
        cluster: true,
        clusterRadius: 42,
        clusterMaxZoom: 15,
      });
      map.addLayer({
        id: 'grupos',
        type: 'circle',
        source: 'empresas',
        filter: ['has', 'point_count'],
        paint: {
          'circle-color': ['step', ['get', 'point_count'], '#0a4c8c', 10, '#073461'],
          'circle-radius': ['step', ['get', 'point_count'], 16, 10, 22, 50, 28],
          'circle-stroke-color': '#ffffff',
          'circle-stroke-width': 3,
        },
      });
      // Sem número escrito no grupo: texto no MapLibre exige servidor de fontes (glyphs) — nada de terceiros aqui.
      // O tamanho do círculo indica a quantidade, e a lista ao lado traz os nomes.
      // Pin exato: amarelo. Aproximado (quarteirão): branco, para não prometer a porta da empresa.
      map.addLayer({
        id: 'pontos',
        type: 'circle',
        source: 'empresas',
        filter: ['!', ['has', 'point_count']],
        paint: {
          'circle-color': ['case', ['get', 'aproximada'], '#ffffff', '#f2b705'],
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
        if (slug) handlers.current.onSelect(slug);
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
      report();
    });
    map.on('moveend', report);
    map.on('error', (event) => {
      if (/webgl/i.test(String(event.error?.message))) handlers.current.onFailure();
    });

    return () => {
      setReady(false);
      map.remove();
      mapRef.current = null;
    };
    // O mapa nasce uma vez por cidade; pins e seleção entram pelos efeitos abaixo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bbox.join(','), boundary, basemap?.tiles]);

  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    (map.getSource('empresas') as GeoJSONSource).setData(pinsToCollection(pins));
  }, [ready, pins]);

  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    map.setFilter('ponto-selecionado', ['==', ['get', 'slug'], selected ?? '']);
    const pin = pins.find((p) => p.slug === selected);
    if (pin) map.easeTo({ center: [pin.lng, pin.lat], zoom: Math.max(map.getZoom(), 15.5) });
    // Só ao trocar a seleção (recarregar os pins não pode puxar o mapa de volta).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, selected]);

  return (
    <div
      ref={container}
      className="map-canvas"
      data-ready={ready}
      role="region"
      aria-label="Mapa das empresas. A mesma informação está na lista abaixo do mapa."
    />
  );
}
