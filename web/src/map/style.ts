import type * as maplibregl from 'maplibre-gl';
import type { StyleSpecification } from 'maplibre-gl';
import type { Basemap, Layer } from '../data/types';
import { CONF, TIER } from '../lib/labels';
import { AGE_STOPS, MAX_ZOOM_SCALE } from '../lib/mapgeo';

/** Map framing, basemap styles, data expressions and the fire layer stack. */

export const CANADA_WIDE: [[number, number], [number, number]] = [[-140, 42], [-52, 70]];
export const CANADA_NARROW: [[number, number], [number, number]] = [[-128, 47], [-75, 62]];
export const canada = () => (window.innerWidth > 720 ? CANADA_WIDE : CANADA_NARROW);
// keep fires out from under the floating panels
export const framePadding = () =>
  window.innerWidth > 720
    ? { top: 30, bottom: 120, left: 430, right: 60 }
    : { top: 20, bottom: Math.round(window.innerHeight * 0.25), left: 10, right: 10 };

export const EMPTY = { type: 'FeatureCollection' as const, features: [] };
export const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

export const OFM = 'https://tiles.openfreemap.org';
export const GLYPHS = `${OFM}/fonts/{fontstack}/{range}.pbf`;
export const SATELLITE: StyleSpecification = {
  version: 8,
  glyphs: GLYPHS,
  sources: {
    imagery: { type: 'raster', tileSize: 256, maxzoom: 19, attribution: 'Imagery © Esri, Maxar, Earthstar Geographics',
      tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'] },
    labels: { type: 'raster', tileSize: 256, maxzoom: 19,
      tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}'] },
  },
  layers: [
    { id: 'imagery', type: 'raster', source: 'imagery' },
    { id: 'labels', type: 'raster', source: 'labels', paint: { 'raster-opacity': 0.9 } },
  ],
};
// Free, keyless vector basemaps (OpenFreeMap, OpenStreetMap data). Light for validated, dark for raw.
export const styleKey = (basemap: Basemap, layer: Layer) => (basemap === 'satellite' ? 'satellite' : layer === 'raw' ? 'dark' : 'positron');
export const styleFor = (key: string): string | StyleSpecification => (key === 'satellite' ? SATELLITE : `${OFM}/styles/${key}`);

export const tierColor: maplibregl.ExpressionSpecification = ['match', ['get', 'tier'], 3, TIER[3].color, 2, TIER[2].color, TIER[1].color];
export const confColor: maplibregl.ExpressionSpecification = ['match', ['get', 'conf'], 3, CONF[3].color, 2, CONF[2].color, CONF[1].color];

/** true-size radius: r0 is the pixel radius at zoom 0; the map scales it by 2^zoom */
export const trueSize = (minPx: number, k = 1): maplibregl.ExpressionSpecification => [
  'interpolate', ['exponential', 2], ['zoom'],
  0, ['max', minPx, ['*', k, ['get', 'r0']]],
  22, ['max', minPx, ['*', k * MAX_ZOOM_SCALE, ['get', 'r0']]],
];
export const ageExpr = (u: number) =>
  ['interpolate', ['linear'], ['-', u, ['get', 'tm']], ...AGE_STOPS.flat()] as unknown as maplibregl.ExpressionSpecification;
export const upTo = (u: number): maplibregl.FilterSpecification => ['<=', ['get', 'tm'], u];
export const fresh = (u: number): maplibregl.FilterSpecification => ['all', ['<=', ['get', 'tm'], u], ['>=', ['get', 'tm'], u - 360]];

export const FIRE_LAYERS = ['heat', 'hull', 'rings', 'pixel-glow', 'pixels', 'arrow-shaft', 'arrow-head', 'clusters', 'cluster-count', 'pulse', 'fires'];

export function addLayers(map: maplibregl.Map) {
  for (const id of ['aoi', 'raw', 'activity', 'shapes', 'hulls', 'arrows', 'highlight', 'selected', 'season', 'season-selected'])
    map.addSource(id, { type: 'geojson', data: EMPTY });
  map.addSource('fires', {
    type: 'geojson', data: EMPTY, cluster: true, clusterRadius: 44, clusterMaxZoom: 7,
    clusterProperties: { maxTier: ['max', ['get', 'tier']] },
  });

  map.addLayer({ id: 'aoi-fill', type: 'fill', source: 'aoi', paint: { 'fill-color': '#a02019', 'fill-opacity': 0.04 } });
  map.addLayer({ id: 'aoi-line', type: 'line', source: 'aoi', paint: { 'line-color': '#a02019', 'line-width': 1.5, 'line-dasharray': [3, 2] } });

  // country zoom: a glow where fires are burning hardest
  map.addLayer({
    id: 'heat', type: 'heatmap', source: 'activity', maxzoom: 8,
    paint: {
      'heatmap-weight': ['interpolate', ['linear'], ['coalesce', ['get', 'frp'], 5], 0, 0.15, 50, 0.6, 300, 1],
      'heatmap-intensity': ['interpolate', ['linear'], ['zoom'], 2, 0.7, 7, 1.6],
      'heatmap-radius': ['interpolate', ['linear'], ['zoom'], 2, 10, 7, 22],
      'heatmap-color': ['interpolate', ['linear'], ['heatmap-density'],
        0, 'rgba(255,120,30,0)', 0.2, 'rgba(255,120,30,0.25)', 0.45, 'rgba(240,80,30,0.55)', 0.7, 'rgba(255,170,60,0.75)', 1, 'rgba(255,240,190,0.9)'],
      'heatmap-opacity': ['interpolate', ['linear'], ['zoom'], 5, 0.85, 8, 0],
    },
  });

  // mid zoom: each fire's outline and daily growth rings (oldest faint, newest strong)
  map.addLayer({ id: 'hull', type: 'fill', source: 'hulls', minzoom: 6,
    paint: { 'fill-color': '#dc452a', 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 6, 0, 8, 0.07] } });
  map.addLayer({
    id: 'rings', type: 'line', source: 'shapes', minzoom: 5.5,
    paint: {
      'line-color': ['interpolate', ['linear'], ['get', 'age'], 0, '#ff9a3c', 1, '#7a1f16'],
      'line-width': ['interpolate', ['linear'], ['zoom'], 6, 0.8, 11, 1.8],
      'line-opacity': ['interpolate', ['linear'], ['get', 'age'], 0, 0.95, 1, 0.35],
    },
  });

  // close up: every satellite pixel at its real size, coloured by age; fresh ones glow
  map.addLayer({
    id: 'pixel-glow', type: 'circle', source: 'activity', minzoom: 6, filter: fresh(0),
    paint: { 'circle-radius': trueSize(5, 2.2), 'circle-color': '#ffb347', 'circle-blur': 1, 'circle-opacity': 0.35, 'circle-pitch-alignment': 'map' },
  });
  map.addLayer({
    id: 'pixels', type: 'circle', source: 'activity', minzoom: 6, filter: upTo(0),
    paint: {
      'circle-radius': trueSize(1.6), 'circle-color': ageExpr(0), 'circle-opacity': 0.9,
      'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 9, 0, 12, 0.5], 'circle-stroke-color': 'rgba(60,15,10,0.6)',
      'circle-pitch-alignment': 'map',
    },
  });

  map.addLayer({
    id: 'raw', type: 'circle', source: 'raw', layout: { visibility: 'none' }, filter: upTo(0),
    paint: { 'circle-color': confColor, 'circle-radius': trueSize(1.6), 'circle-opacity': ['case', ['==', ['get', 'm'], 1], 0.3, 0.85],
      'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 3, 0, 8, 0.6], 'circle-stroke-color': '#1c1514' },
  });

  map.addLayer({ id: 'arrow-shaft', type: 'line', source: 'arrows', minzoom: 5, filter: ['==', ['geometry-type'], 'LineString'],
    paint: { 'line-color': '#231b1a', 'line-width': 2.2, 'line-opacity': 0.8 } });
  map.addLayer({ id: 'arrow-head', type: 'fill', source: 'arrows', minzoom: 5, filter: ['==', ['geometry-type'], 'Polygon'],
    paint: { 'fill-color': '#231b1a', 'fill-opacity': 0.85 } });

  map.addLayer({
    id: 'clusters', type: 'circle', source: 'fires', filter: ['has', 'point_count'],
    paint: {
      'circle-color': ['match', ['get', 'maxTier'], 3, TIER[3].color, 2, TIER[2].color, TIER[1].color],
      'circle-radius': ['step', ['get', 'point_count'], 13, 10, 17, 50, 22, 200, 28],
      'circle-opacity': 0.92, 'circle-stroke-width': 3, 'circle-stroke-color': 'rgba(255,255,255,0.85)',
    },
  });
  map.addLayer({
    id: 'cluster-count', type: 'symbol', source: 'fires', filter: ['has', 'point_count'],
    layout: { 'text-field': ['get', 'point_count_abbreviated'], 'text-font': ['Noto Sans Bold'], 'text-size': 12, 'text-allow-overlap': true },
    paint: { 'text-color': '#ffffff' },
  });
  map.addLayer({
    id: 'pulse', type: 'circle', source: 'fires', filter: ['all', ['!', ['has', 'point_count']], ['==', ['get', 'tier'], 3]],
    paint: { 'circle-color': TIER[3].color, 'circle-radius': 10, 'circle-opacity': 0, 'circle-stroke-width': 0 },
  });
  map.addLayer({
    id: 'fires', type: 'circle', source: 'fires', filter: ['!', ['has', 'point_count']],
    paint: {
      'circle-color': tierColor,
      'circle-radius': ['interpolate', ['linear'], ['get', 'score'], 40, 5, 100, 9],
      'circle-opacity': ['interpolate', ['linear'], ['zoom'], 8, 1, 11, 0.8],
      'circle-stroke-width': ['case', ['==', ['get', 'persistent'], 1], 2.5, 2],
      'circle-stroke-color': ['case', ['==', ['get', 'persistent'], 1], '#3a302e', '#ffffff'],
    },
  });
  map.addLayer({ id: 'highlight', type: 'circle', source: 'highlight',
    minzoom: 8,
    paint: { 'circle-radius': trueSize(2), 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': 'rgba(35,27,26,0.45)', 'circle-stroke-width': 0.6 } });
  // "This season": one dot per fire of the year, sized by pixel area, coloured by highest tier
  map.addLayer({
    id: 'season', type: 'circle', source: 'season',
    paint: {
      'circle-color': tierColor,
      'circle-radius': ['interpolate', ['linear'], ['sqrt', ['get', 'area']], 0, 3, 30, 6, 300, 14],
      'circle-opacity': 0.82,
      'circle-stroke-width': 1,
      'circle-stroke-color': '#ffffff',
    },
  });
  map.addLayer({ id: 'season-selected', type: 'circle', source: 'season-selected',
    paint: { 'circle-radius': 16, 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': '#1c1514', 'circle-stroke-width': 2.5 } });
  map.addLayer({ id: 'selected', type: 'circle', source: 'selected',
    paint: { 'circle-radius': 15, 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': '#1c1514', 'circle-stroke-width': 2.5 } });
}
