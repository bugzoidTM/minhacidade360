'use client';

/**
 * Mapa para marcar o pin (moderação, missão de lançamento — Etapa 2): a pessoa clica no lugar da porta e as
 * coordenadas vão para o campo de texto do editor — que continua valendo sozinho para quem não usa o mapa.
 * Mostra a sugestão do enriquecimento (ponto + círculo do erro provável): é ponto de partida, não resposta.
 *
 * Mapa-base: o recorte próprio da cidade em /tiles quando ele existe; senão, fundo liso. Nenhum serviço de terceiros.
 * Carregado só quando a pessoa escolhe "Marcar um ponto" (next/dynamic: o MapLibre tem ~1 MB).
 */
import * as maplibregl from 'maplibre-gl';
import type { GeoJSONSource, Map as MapLibreMap } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { Protocol } from 'pmtiles';
import { useEffect, useRef, useState } from 'react';
import { basemapStyle } from '../lib/basemap';

let pmtilesReady = false;
function ensurePmtiles() {
  if (pmtilesReady) return;
  maplibregl.addProtocol('pmtiles', new Protocol().tile);
  pmtilesReady = true;
}
maplibregl.setWorkerUrl('/vendor/maplibre/maplibre-gl-worker.mjs');

const LISO: maplibregl.StyleSpecification = {
  version: 8,
  sources: {},
  layers: [{ id: 'fundo', type: 'background', paint: { 'background-color': '#eaf0f4' } }],
};

export interface PinPickerProps {
  city: string;
  /** Ponto marcado agora (o do campo de texto). */
  point: { lat: number; lng: number } | null;
  /** Sugestão do enriquecimento: ponto e raio provável do erro, em metros. */
  suggestion: { lat: number; lng: number; radiusM: number } | null;
  onPick: (p: { lat: number; lng: number }) => void;
  /** Sem WebGL ou sem ponto de partida: o editor fica só com o campo de texto. */
  onFailure: () => void;
}

const arred = (v: number) => Math.round(v * 1e6) / 1e6;

/** Círculo (polígono de 48 lados) com o raio em metros. */
export function circle(c: { lat: number; lng: number }, radiusM: number) {
  const coords: [number, number][] = [];
  for (let i = 0; i <= 48; i++) {
    const a = (i / 48) * 2 * Math.PI;
    coords.push([
      c.lng + (radiusM * Math.cos(a)) / (111_320 * Math.cos((c.lat * Math.PI) / 180)),
      c.lat + (radiusM * Math.sin(a)) / 110_540,
    ]);
  }
  return {
    type: 'Feature' as const,
    properties: {},
    geometry: { type: 'Polygon' as const, coordinates: [coords] },
  };
}

const pointFeature = (p: { lat: number; lng: number } | null) => ({
  type: 'FeatureCollection' as const,
  features: p
    ? [
        {
          type: 'Feature' as const,
          properties: {},
          geometry: { type: 'Point' as const, coordinates: [p.lng, p.lat] },
        },
      ]
    : [],
});

export default function PinPicker({ city, point, suggestion, onPick, onFailure }: PinPickerProps) {
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const handlers = useRef({ onPick, onFailure });
  const [ready, setReady] = useState(false);
  const start = point ?? suggestion;

  useEffect(() => {
    handlers.current = { onPick, onFailure };
  }, [onPick, onFailure]);

  useEffect(() => {
    if (!container.current || !start) {
      if (!start) handlers.current.onFailure();
      return;
    }
    let map: MapLibreMap | null = null;
    let cancelled = false;
    const tiles = `/tiles/${city}.pmtiles`;
    (async () => {
      // O recorte existe para esta cidade? (HEAD na mesma origem; sem recorte, fundo liso.)
      const hasTiles = await fetch(tiles, { method: 'HEAD' })
        .then((r) => r.ok)
        .catch(() => false);
      if (cancelled || !container.current) return;
      try {
        map = new maplibregl.Map({
          container: container.current,
          style: hasTiles
            ? (ensurePmtiles(), basemapStyle({ tiles, assets: '/tiles' }, window.location.origin))
            : LISO,
          center: [start.lng, start.lat],
          zoom: suggestion && suggestion.radiusM > 500 && !point ? 15 : 16.5,
          attributionControl: false,
        });
      } catch {
        handlers.current.onFailure();
        return;
      }
      mapRef.current = map;
      map.addControl(new maplibregl.AttributionControl({ compact: true }));
      map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
      map.on('load', () => {
        const m = map!;
        if (suggestion) {
          m.addSource('sugestao-raio', {
            type: 'geojson',
            data: circle(suggestion, suggestion.radiusM),
          });
          m.addLayer({
            id: 'sugestao-raio',
            type: 'fill',
            source: 'sugestao-raio',
            paint: { 'fill-color': '#0a4c8c', 'fill-opacity': 0.08 },
          });
          m.addLayer({
            id: 'sugestao-borda',
            type: 'line',
            source: 'sugestao-raio',
            paint: { 'line-color': '#0a4c8c', 'line-width': 1.5, 'line-dasharray': [2, 2] },
          });
          m.addSource('sugestao', { type: 'geojson', data: pointFeature(suggestion) });
          m.addLayer({
            id: 'sugestao',
            type: 'circle',
            source: 'sugestao',
            paint: {
              'circle-color': '#ffffff',
              'circle-radius': 6,
              'circle-stroke-color': '#0a4c8c',
              'circle-stroke-width': 2.5,
            },
          });
        }
        m.addSource('pin', { type: 'geojson', data: pointFeature(point) });
        m.addLayer({
          id: 'pin',
          type: 'circle',
          source: 'pin',
          paint: {
            'circle-color': '#f2b705',
            'circle-radius': 10,
            'circle-stroke-color': '#14202b',
            'circle-stroke-width': 3,
          },
        });
        m.on('click', (e) =>
          handlers.current.onPick({ lat: arred(e.lngLat.lat), lng: arred(e.lngLat.lng) }),
        );
        m.getCanvas().style.cursor = 'crosshair';
        setReady(true);
      });
      map.on('error', (event) => {
        if (/webgl/i.test(String(event.error?.message))) handlers.current.onFailure();
      });
    })();
    return () => {
      cancelled = true;
      setReady(false);
      map?.remove();
      mapRef.current = null;
    };
    // O mapa nasce uma vez; o pin entra pelo efeito abaixo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [city]);

  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    (map.getSource('pin') as GeoJSONSource).setData(pointFeature(point));
    if (point && !map.getBounds().contains([point.lng, point.lat]))
      map.easeTo({ center: [point.lng, point.lat] });
  }, [ready, point?.lat, point?.lng]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div
      ref={container}
      className="map-canvas pin-picker"
      data-ready={ready}
      role="region"
      aria-label="Mapa para marcar o pin: clique no lugar da porta da empresa. As coordenadas aparecem no campo abaixo, que também pode ser preenchido à mão."
    />
  );
}
