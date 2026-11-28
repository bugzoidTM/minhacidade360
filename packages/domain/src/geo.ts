/** Geometria mínima em WGS84 (lon, lat), sem dependências. A verdade espacial fica no PostGIS. */

export type Position = readonly [number, number];
export type Ring = readonly Position[];
export type PolygonCoords = readonly Ring[];
export type MultiPolygonCoords = readonly PolygonCoords[];

export type PolygonGeometry = { type: 'Polygon'; coordinates: PolygonCoords };
export type MultiPolygonGeometry = { type: 'MultiPolygon'; coordinates: MultiPolygonCoords };
export type AreaGeometry = PolygonGeometry | MultiPolygonGeometry;

export type BBox = readonly [minLon: number, minLat: number, maxLon: number, maxLat: number];

function inRing(point: Position, ring: Ring): boolean {
  const [x, y] = point;
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i] as Position;
    const [xj, yj] = ring[j] as Position;
    const crosses = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi;
    if (crosses) inside = !inside;
  }
  return inside;
}

/** Primeiro anel = contorno externo; demais = buracos. */
export function pointInPolygon(point: Position, polygon: PolygonCoords): boolean {
  const [outer, ...holes] = polygon;
  if (!outer || !inRing(point, outer)) return false;
  return !holes.some((hole) => inRing(point, hole));
}

export function pointInArea(point: Position, area: AreaGeometry): boolean {
  if (area.type === 'Polygon') return pointInPolygon(point, area.coordinates);
  return area.coordinates.some((polygon) => pointInPolygon(point, polygon));
}

export function bboxOfArea(area: AreaGeometry): BBox {
  const polygons = area.type === 'Polygon' ? [area.coordinates] : area.coordinates;
  let minLon = Infinity;
  let minLat = Infinity;
  let maxLon = -Infinity;
  let maxLat = -Infinity;
  for (const polygon of polygons) {
    for (const ring of polygon) {
      for (const [lon, lat] of ring) {
        if (lon < minLon) minLon = lon;
        if (lon > maxLon) maxLon = lon;
        if (lat < minLat) minLat = lat;
        if (lat > maxLat) maxLat = lat;
      }
    }
  }
  return [minLon, minLat, maxLon, maxLat];
}

export function isValidLonLat(lon: number, lat: number): boolean {
  return (
    Number.isFinite(lon) &&
    Number.isFinite(lat) &&
    lon >= -180 &&
    lon <= 180 &&
    lat >= -90 &&
    lat <= 90
  );
}

const EARTH_RADIUS_M = 6_371_008.8;

export function haversineMeters(a: Position, b: Position): number {
  const rad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = rad(b[1] - a[1]);
  const dLon = rad(b[0] - a[0]);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[1])) * Math.cos(rad(b[1])) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(h));
}

/** Classes de precisão de uma coordenada (PRD F1-03: "coordenada aproximada identificada"). */
export const LOCATION_PRECISIONS = [
  'exata',
  'aproximada',
  'bairro',
  'cidade',
  'desconhecida',
] as const;
export type LocationPrecision = (typeof LOCATION_PRECISIONS)[number];

/** Só `exata` e `aproximada` merecem pin no mapa; o resto fica apenas na lista. */
export function canShowPin(precision: LocationPrecision): boolean {
  return precision === 'exata' || precision === 'aproximada';
}
