import * as maplibregl from 'maplibre-gl';
import type { GeoJSONSource, MapLayerMouseEvent, StyleSpecification } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
// MapLibre 6 runs its tile parsing in a separate worker file; let Vite ship it.
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { useEffect, useRef, useState } from 'react';
import type { Basemap, Bbox, Detection, FireEvent, FireShape, Layer, Mode } from '../data/types';
import { bboxFromCorners } from '../lib/aoi';
import { CONF, TIER } from '../lib/labels';
import { AGE_STOPS, MAX_ZOOM_SCALE, pixelRadiusZ0, spreadArrow, type WindGrid } from '../lib/mapgeo';
import type { Overlay } from '../lib/url';
import { useApp } from '../state/store';
import { WindCanvas } from './WindCanvas';

maplibregl.setWorkerUrl(workerUrl);

export interface ShapeItem { id: string; lat: number; lon: number; tier: number; shape: FireShape }

interface Props {
  events: FireEvent[];
  raw: Detection[];
  /** detections belonging to the fires on screen, drawn as glowing true-size pixels */
  activity: Detection[];
  shapes: ShapeItem[];
  highlight: Detection[];
  layer: Layer;
  basemap: Basemap;
  mode: Mode;
  selected: FireEvent | null;
  aoi: Bbox | null;
  drawing: boolean;
  t0: number;
  /** time the map shows (epoch ms): the timeline playhead, or the latest data */
  until: number;
  overlays: Overlay[];
  smokeHour: number;
  wind: WindGrid | null;
  onSelect: (id: string | null) => void;
  onDrawn: (b: Bbox) => void;
}

const CANADA_WIDE: [[number, number], [number, number]] = [[-140, 42], [-52, 70]];
const CANADA_NARROW: [[number, number], [number, number]] = [[-128, 47], [-75, 62]];
const canada = () => (window.innerWidth > 720 ? CANADA_WIDE : CANADA_NARROW);
// keep fires out from under the floating panels
const framePadding = () =>
  window.innerWidth > 720
    ? { top: 30, bottom: 120, left: 430, right: 60 }
    : { top: 20, bottom: Math.round(window.innerHeight * 0.25), left: 10, right: 10 };

const EMPTY = { type: 'FeatureCollection' as const, features: [] };
const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

const OFM = 'https://tiles.openfreemap.org';
const GLYPHS = `${OFM}/fonts/{fontstack}/{range}.pbf`;
const SATELLITE: StyleSpecification = {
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
const styleKey = (basemap: Basemap, layer: Layer) => (basemap === 'satellite' ? 'satellite' : layer === 'raw' ? 'dark' : 'positron');
const styleFor = (key: string): string | StyleSpecification => (key === 'satellite' ? SATELLITE : `${OFM}/styles/${key}`);

const tierColor: maplibregl.ExpressionSpecification = ['match', ['get', 'tier'], 3, TIER[3].color, 2, TIER[2].color, TIER[1].color];
const confColor: maplibregl.ExpressionSpecification = ['match', ['get', 'conf'], 3, CONF[3].color, 2, CONF[2].color, CONF[1].color];

/** true-size radius: r0 is the pixel radius at zoom 0; the map scales it by 2^zoom */
const trueSize = (minPx: number, k = 1): maplibregl.ExpressionSpecification => [
  'interpolate', ['exponential', 2], ['zoom'],
  0, ['max', minPx, ['*', k, ['get', 'r0']]],
  22, ['max', minPx, ['*', k * MAX_ZOOM_SCALE, ['get', 'r0']]],
];
const ageExpr = (u: number) =>
  ['interpolate', ['linear'], ['-', u, ['get', 'tm']], ...AGE_STOPS.flat()] as unknown as maplibregl.ExpressionSpecification;
const upTo = (u: number): maplibregl.FilterSpecification => ['<=', ['get', 'tm'], u];
const fresh = (u: number): maplibregl.FilterSpecification => ['all', ['<=', ['get', 'tm'], u], ['>=', ['get', 'tm'], u - 360]];

const FIRE_LAYERS = ['heat', 'hull', 'rings', 'pixel-glow', 'pixels', 'arrow-shaft', 'arrow-head', 'clusters', 'cluster-count', 'pulse', 'fires'];

function addLayers(map: maplibregl.Map) {
  for (const id of ['aoi', 'raw', 'activity', 'shapes', 'hulls', 'arrows', 'highlight', 'selected'])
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
    paint: { 'circle-color': confColor, 'circle-radius': trueSize(1.6), 'circle-opacity': 0.85,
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
  map.addLayer({ id: 'selected', type: 'circle', source: 'selected',
    paint: { 'circle-radius': 15, 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': '#1c1514', 'circle-stroke-width': 2.5 } });
}

// ------------------------------------------------------------------ overlays
const WMS = (base: string, layer: string, extra = '') =>
  `${base}?service=WMS&version=1.3.0&request=GetMap&layers=${layer}&styles=&crs=EPSG:3857&bbox={bbox-epsg-3857}&width=256&height=256&format=image/png&transparent=true${extra}`;
const GEOMET = 'https://geo.weather.gc.ca/geomet';
const CWFIS_WMS = 'https://cwfis.cfs.nrcan.gc.ca/geoserver/public/wms';
const GIBS = 'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best';
const OVERLAY_IDS = ['ov-smoke', 'ov-radar', 'ov-danger', 'ov-burned', 'ov-imagery', 'ov-goes-west', 'ov-goes-east'];

export function smokeTime(now: number, hours: number) {
  const d = new Date(now);
  d.setUTCMinutes(0, 0, 0);
  return new Date(d.getTime() + hours * 3_600_000).toISOString().replace('.000Z', 'Z');
}

export interface OverlaySpec { id: string; source: maplibregl.RasterSourceSpecification; opacity: number }

export function overlaySpecs(o: Overlay, mode: Mode, until: number, smokeHour: number, now = Date.now()): OverlaySpec[] {
  const raster = (tiles: string[], attribution: string, extra: Partial<maplibregl.RasterSourceSpecification> = {}) =>
    ({ type: 'raster', tiles, tileSize: 256, attribution, ...extra }) as maplibregl.RasterSourceSpecification;
  if (mode === 'replay' && o !== 'imagery') return [];
  switch (o) {
    case 'smoke':
      return [{ id: 'ov-smoke', opacity: 0.7, source: raster([WMS(GEOMET, 'RAQDPS.Sfc_PM2.5-WildfireSmokePlume', `&time=${smokeTime(now, smokeHour)}`)], 'Smoke: Environment and Climate Change Canada') }];
    case 'radar':
      return [{ id: 'ov-radar', opacity: 0.75, source: raster([WMS(GEOMET, 'RADAR_1KM_RRAI')], 'Radar: Environment and Climate Change Canada') }];
    case 'danger':
      return [{ id: 'ov-danger', opacity: 0.55, source: raster([WMS(CWFIS_WMS, 'public:fdr_current')], 'Fire danger: CWFIS, Natural Resources Canada') }];
    case 'burned':
      return [{ id: 'ov-burned', opacity: 0.8, source: raster([WMS(CWFIS_WMS, 'public:m3_polygons_current')], 'Burned areas: CWFIS, Natural Resources Canada') }];
    case 'imagery': {
      if (mode === 'replay') {
        const day = new Date(until).toISOString().slice(0, 10);
        return [{ id: 'ov-imagery', opacity: 1, source: raster([`${GIBS}/VIIRS_SNPP_CorrectedReflectance_TrueColor/default/${day}/GoogleMapsCompatible_Level9/{z}/{y}/{x}.jpg`], 'Imagery: NASA GIBS', { maxzoom: 9 }) }];
      }
      const goes = (sat: string, bounds: [number, number, number, number]) =>
        raster([`${GIBS}/${sat}_ABI_GeoColor/default/default/GoogleMapsCompatible_Level7/{z}/{y}/{x}.png`], 'Imagery: NASA GIBS / NOAA GOES', { maxzoom: 7, bounds });
      return [
        { id: 'ov-goes-west', opacity: 1, source: goes('GOES-West', [-180, 5, -106, 85]) },
        { id: 'ov-goes-east', opacity: 1, source: goes('GOES-East', [-106, 5, -30, 85]) },
      ];
    }
    default:
      return [];
  }
}

function syncOverlays(map: maplibregl.Map, wanted: OverlaySpec[]) {
  const want = new Map(wanted.map((w) => [w.id, w]));
  const before = map.getLayer('aoi-fill') ? 'aoi-fill' : undefined;
  for (const id of OVERLAY_IDS) {
    const w = want.get(id);
    const src = map.getSource(id) as maplibregl.RasterTileSource | undefined;
    if (!w) {
      if (map.getLayer(id)) map.removeLayer(id);
      if (src) map.removeSource(id);
      continue;
    }
    const url = w.source.tiles![0]!;
    if (src && (src as unknown as { tiles?: string[] }).tiles?.[0] !== url) {
      src.setTiles([url]);
    } else if (!src) {
      map.addSource(id, w.source);
      map.addLayer({ id, type: 'raster', source: id, paint: { 'raster-opacity': w.opacity, 'raster-fade-duration': 200 } }, before);
    }
  }
}

// ------------------------------------------------------------------ helpers
// Sources vanish while a new basemap style loads; effects re-run on style.load.
const source = (map: maplibregl.Map, id: string) => map.getSource(id) as GeoJSONSource | undefined;
const point = (lon: number, lat: number, props: Record<string, unknown> = {}) => ({
  type: 'Feature' as const, geometry: { type: 'Point' as const, coordinates: [lon, lat] }, properties: props,
});
const polygon = (b: Bbox) => ({
  type: 'Feature' as const, properties: {},
  geometry: { type: 'Polygon' as const, coordinates: [[[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]], [b[0], b[1]]]] },
});
type Feature = { type: 'Feature'; properties: Record<string, unknown>; geometry: { type: string; coordinates: unknown } };

export function MapView(p: Props) {
  const el = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const [gen, setGen] = useState(0); // bumps every time a basemap style finishes loading
  const ready = gen > 0;
  const [failed, setFailed] = useState(false);
  const currentKey = useRef(styleKey(p.basemap, p.layer));
  const cb = useRef(p);
  cb.current = p;
  const setBasemap = useApp((s) => s.setBasemap);
  const u = Math.round((p.until - p.t0) / 60_000);

  useEffect(() => {
    if (!el.current) return;
    let map: maplibregl.Map;
    try {
      map = new maplibregl.Map({
        container: el.current, style: styleFor(currentKey.current), bounds: canada(), fitBoundsOptions: { padding: framePadding() },
        attributionControl: { compact: true }, minZoom: 2, maxZoom: 16, dragRotate: false, pitchWithRotate: false,
      });
    } catch {
      setFailed(true);
      return;
    }
    mapRef.current = map;
    map.touchZoomRotate.disableRotation();
    map.on('style.load', () => {
      if (!map.getSource('fires')) addLayers(map);
      setGen((g) => g + 1);
    });

    const hand = (on: boolean) => () => (map.getCanvas().style.cursor = on ? 'pointer' : '');
    for (const id of ['fires', 'clusters']) {
      map.on('mouseenter', id, hand(true));
      map.on('mouseleave', id, hand(false));
    }
    map.on('click', 'clusters', async (e: MapLayerMouseEvent) => {
      const f = e.features?.[0];
      const src = source(map, 'fires');
      if (!f || !src) return;
      const zoom = await src.getClusterExpansionZoom(f.properties.cluster_id as number);
      map.easeTo({ center: (f.geometry as unknown as { coordinates: [number, number] }).coordinates, zoom: zoom + 0.5 });
    });
    map.on('click', 'fires', (e: MapLayerMouseEvent) => {
      const id = e.features?.[0]?.properties?.id as string | undefined;
      if (id) cb.current.onSelect(id);
    });

    // Draw-a-box area of interest
    let start: maplibregl.LngLat | null = null;
    const rect = (a: maplibregl.LngLat, b: maplibregl.LngLat) => bboxFromCorners([a.lng, a.lat], [b.lng, b.lat]);
    map.on('mousedown', (e) => {
      if (!cb.current.drawing) return;
      e.preventDefault();
      start = e.lngLat;
    });
    map.on('mousemove', (e) => {
      if (start) source(map, 'aoi')?.setData(polygon(rect(start, e.lngLat)));
    });
    map.on('mouseup', (e) => {
      if (!start) return;
      const b = rect(start, e.lngLat);
      start = null;
      if (b[2] - b[0] > 0.05 && b[3] - b[1] > 0.05) cb.current.onDrawn(b);
    });

    const ro = new ResizeObserver(() => map.resize());
    ro.observe(el.current);
    return () => {
      ro.disconnect();
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // Basemap: swap the style; overlay layers are re-added on style.load
  useEffect(() => {
    const map = mapRef.current;
    const key = styleKey(p.basemap, p.layer);
    if (!map || !ready || key === currentKey.current) return;
    currentKey.current = key;
    map.setStyle(styleFor(key), { diff: false });
  }, [ready, p.basemap, p.layer]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    const vis = (id: string, on: boolean) => map.getLayer(id) && map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
    for (const id of FIRE_LAYERS) vis(id, p.layer === 'validated');
    vis('raw', p.layer === 'raw');
  }, [gen, ready, p.layer]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    source(map, 'fires')?.setData({
      type: 'FeatureCollection',
      features: p.events.map((e) => point(e.lon, e.lat, { id: e.id, tier: e.tier, score: e.score, persistent: e.persistent ? 1 : 0 })),
    });
  }, [gen, ready, p.events]);

  // detection data: uploaded only when the set changes, never per playback frame
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    const feat = (d: Detection, extra: Record<string, unknown> = {}) =>
      point(d.lon, d.lat, { tm: Math.round((d.t - p.t0) / 60_000), frp: d.frp ?? 5, r0: pixelRadiusZ0(d.lat, d.px), ...extra });
    source(map, 'activity')?.setData({ type: 'FeatureCollection', features: p.activity.map((d) => feat(d)) });
    source(map, 'raw')?.setData({
      type: 'FeatureCollection', features: p.layer === 'raw' ? p.raw.map((d) => feat(d, { conf: d.conf })) : [],
    });
  }, [gen, ready, p.activity, p.raw, p.layer, p.t0]);

  // timeline: cheap filter and colour updates
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready || !map.getLayer('pixels')) return;
    map.setFilter('pixels', upTo(u));
    map.setFilter('pixel-glow', fresh(u));
    map.setFilter('heat', upTo(u));
    map.setFilter('raw', upTo(u));
    map.setPaintProperty('pixels', 'circle-color', ageExpr(u));
  }, [gen, ready, u]);

  const day = new Date(p.until).toISOString().slice(0, 10);
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    const rings: Feature[] = [];
    const hulls: Feature[] = [];
    const arrows: Feature[] = [];
    for (const s of p.shapes) {
      const visible = s.shape.rings.filter((r) => r.day <= day);
      visible.forEach((r, i) =>
        rings.push({ type: 'Feature', properties: { age: visible.length > 1 ? 1 - i / (visible.length - 1) : 0 },
          geometry: { type: 'LineString', coordinates: r.hull } }),
      );
      const last = visible[visible.length - 1];
      if (last) hulls.push({ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [last.hull] } });
      if (s.shape.spread && visible.length > 1) {
        const a = spreadArrow(s.lat, s.lon, s.shape.spread.bearing, s.shape.spread.km_per_day);
        arrows.push({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: a.shaft } });
        arrows.push({ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [a.head] } });
      }
    }
    const fc = (features: Feature[]) => ({ type: 'FeatureCollection', features }) as unknown as Parameters<GeoJSONSource['setData']>[0];
    source(map, 'shapes')?.setData(fc(rings));
    source(map, 'hulls')?.setData(fc(hulls));
    source(map, 'arrows')?.setData(fc(arrows));
  }, [gen, ready, p.shapes, day]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    const specs = p.overlays.flatMap((o) => overlaySpecs(o, p.mode, Date.parse(`${day}T12:00:00Z`), p.smokeHour));
    syncOverlays(map, specs);
  }, [gen, ready, p.overlays, p.mode, p.smokeHour, day]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    source(map, 'highlight')?.setData({
      type: 'FeatureCollection', features: p.highlight.map((d) => point(d.lon, d.lat, { r0: pixelRadiusZ0(d.lat, d.px) })),
    });
    source(map, 'selected')?.setData(p.selected ? point(p.selected.lon, p.selected.lat) : EMPTY);
    if (p.selected) {
      const z = Math.max(map.getZoom(), 8);
      map.easeTo({ center: [p.selected.lon, p.selected.lat], zoom: z, padding: window.innerWidth > 900 ? { left: 420, right: 420, top: 0, bottom: 90 } : { left: 0, right: 0, top: 0, bottom: 0 } });
    }
  }, [gen, ready, p.selected, p.highlight]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    source(map, 'aoi')?.setData(p.aoi ? polygon(p.aoi) : EMPTY);
    if (p.aoi) map.fitBounds([[p.aoi[0], p.aoi[1]], [p.aoi[2], p.aoi[3]]], { padding: framePadding(), maxZoom: 9 });
  }, [gen, ready, p.aoi]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    if (p.drawing) map.dragPan.disable();
    else map.dragPan.enable();
    map.getCanvas().style.cursor = p.drawing ? 'crosshair' : '';
  }, [ready, p.drawing]);

  // One deliberate motion: Confirmed fires pulse. Off for reduced-motion users.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready || reducedMotion() || p.layer !== 'validated' || !p.events.some((e) => e.tier === 3)) return;
    let raf = 0;
    let last = 0;
    const tick = (t: number) => {
      raf = requestAnimationFrame(tick);
      if (t - last < 50) return;
      last = t;
      const phase = (t % 2200) / 2200;
      if (!map.getLayer('pulse')) return;
      map.setPaintProperty('pulse', 'circle-radius', 9 + phase * 16);
      map.setPaintProperty('pulse', 'circle-opacity', 0.35 * (1 - phase));
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [gen, ready, p.layer, p.events]);

  const zoom = (d: number) => mapRef.current?.easeTo({ zoom: (mapRef.current?.getZoom() ?? 4) + d });

  return (
    <div className="map-wrap">
      <div ref={el} className="map" role="region" aria-label="Fire map" />
      {ready && p.overlays.includes('wind') && p.wind && mapRef.current && <WindCanvas map={mapRef.current} grid={p.wind} />}
      {failed && <p className="map-error" role="alert">This browser can't draw the map (WebGL is off or unsupported).</p>}
      <div className="map-controls">
        <div className="seg-vertical" role="radiogroup" aria-label="Basemap">
          {(['map', 'satellite'] as const).map((b) => (
            <label key={b} className="mc-seg">
              <input type="radio" name="basemap" checked={p.basemap === b} onChange={() => setBasemap(b)} />
              <span>{b === 'map' ? 'Map' : 'Satellite'}</span>
            </label>
          ))}
        </div>
        <div className="zoom">
          <button aria-label="Zoom in" onClick={() => zoom(1)}>+</button>
          <button aria-label="Zoom out" onClick={() => zoom(-1)}>−</button>
          <button aria-label="Show all of Canada" onClick={() => mapRef.current?.fitBounds(canada(), { padding: framePadding() })}>
            <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
          </button>
        </div>
      </div>
    </div>
  );
}
