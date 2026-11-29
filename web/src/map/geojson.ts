import type { GeoJSONSource, Map as MapLibreMap } from 'maplibre-gl';
import type { Bbox } from '../data/types';

// ------------------------------------------------------------------ helpers
// Sources vanish while a new basemap style loads; effects re-run on style.load.
export const source = (map: MapLibreMap, id: string) => map.getSource(id) as GeoJSONSource | undefined;
export const point = (lon: number, lat: number, props: Record<string, unknown> = {}) => ({
  type: 'Feature' as const, geometry: { type: 'Point' as const, coordinates: [lon, lat] }, properties: props,
});
export const polygon = (b: Bbox) => ({
  type: 'Feature' as const, properties: {},
  geometry: { type: 'Polygon' as const, coordinates: [[[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]], [b[0], b[1]]]] },
});
export type Feature = { type: 'Feature'; properties: Record<string, unknown>; geometry: { type: string; coordinates: unknown } };
