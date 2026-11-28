import * as maplibregl from 'maplibre-gl';
import type { GeoJSONSource, MapLayerMouseEvent, StyleSpecification } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
// MapLibre 6 runs its tile parsing in a separate worker file; let Vite ship it.
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { useEffect, useRef, useState } from 'react';
import type { Basemap, Bbox, Detection, FireEvent, Layer } from '../data/types';
import { bboxFromCorners } from '../lib/aoi';
import { CONF, TIER } from '../lib/labels';
import { useApp } from '../state/store';

interface Props {
  events: FireEvent[];
  raw: Detection[];
  highlight: Detection[];
  layer: Layer;
  basemap: Basemap;
  selected: FireEvent | null;
  aoi: Bbox | null;
  drawing: boolean;
  onSelect: (id: string | null) => void;
  onDrawn: (b: Bbox) => void;
}

const CANADA_WIDE: [[number, number], [number, number]] = [[-140, 42], [-52, 70]];
const CANADA_NARROW: [[number, number], [number, number]] = [[-128, 47], [-75, 62]];
const canada = () => (window.innerWidth > 720 ? CANADA_WIDE : CANADA_NARROW);
// keep fires out from under the floating panels
const framePadding = () =>
  window.innerWidth > 720
    ? { top: 30, bottom: 40, left: 370, right: 60 }
    : { top: 20, bottom: Math.round(window.innerHeight * 0.18), left: 10, right: 10 };
const EMPTY = { type: 'FeatureCollection' as const, features: [] };
const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

maplibregl.setWorkerUrl(workerUrl);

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

function addLayers(map: maplibregl.Map) {
  map.addSource('aoi', { type: 'geojson', data: EMPTY });
  map.addSource('raw', { type: 'geojson', data: EMPTY });
  map.addSource('highlight', { type: 'geojson', data: EMPTY });
  map.addSource('fires', {
    type: 'geojson', data: EMPTY, cluster: true, clusterRadius: 44, clusterMaxZoom: 9,
    clusterProperties: { maxTier: ['max', ['get', 'tier']] },
  });
  map.addSource('selected', { type: 'geojson', data: EMPTY });

  map.addLayer({ id: 'aoi-fill', type: 'fill', source: 'aoi', paint: { 'fill-color': '#a02019', 'fill-opacity': 0.04 } });
  map.addLayer({ id: 'aoi-line', type: 'line', source: 'aoi', paint: { 'line-color': '#a02019', 'line-width': 1.5, 'line-dasharray': [3, 2] } });

  map.addLayer({
    id: 'raw', type: 'circle', source: 'raw', layout: { visibility: 'none' },
    paint: {
      'circle-color': confColor,
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 3, 1.6, 7, 3, 11, 5],
      'circle-opacity': 0.85,
      'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 3, 0, 8, 0.6],
      'circle-stroke-color': '#1c1514',
    },
  });

  map.addLayer({
    id: 'clusters', type: 'circle', source: 'fires', filter: ['has', 'point_count'],
    paint: {
      'circle-color': ['match', ['get', 'maxTier'], 3, TIER[3].color, 2, TIER[2].color, TIER[1].color],
      'circle-radius': ['step', ['get', 'point_count'], 13, 10, 17, 50, 22, 200, 28],
      'circle-opacity': 0.9,
      'circle-stroke-width': 3,
      'circle-stroke-color': 'rgba(255,255,255,0.85)',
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
      'circle-stroke-width': ['case', ['==', ['get', 'persistent'], 1], 2.5, 2],
      'circle-stroke-color': ['case', ['==', ['get', 'persistent'], 1], '#3a302e', '#ffffff'],
    },
  });
  map.addLayer({
    id: 'highlight', type: 'circle', source: 'highlight',
    paint: { 'circle-radius': 3.2, 'circle-color': '#ffecc8', 'circle-stroke-color': '#a02019', 'circle-stroke-width': 1.2 },
  });
  map.addLayer({
    id: 'selected', type: 'circle', source: 'selected',
    paint: { 'circle-radius': 15, 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': '#1c1514', 'circle-stroke-width': 2.5 },
  });
}

// Sources vanish while a new basemap style loads; effects re-run on style.load.
const source = (map: maplibregl.Map, id: string) => map.getSource(id) as GeoJSONSource | undefined;

const point = (lon: number, lat: number, props: Record<string, unknown> = {}) => ({
  type: 'Feature' as const, geometry: { type: 'Point' as const, coordinates: [lon, lat] }, properties: props,
});

const polygon = (b: Bbox) => ({
  type: 'Feature' as const, properties: {},
  geometry: { type: 'Polygon' as const, coordinates: [[[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]], [b[0], b[1]]]] },
});

export function MapView(p: Props) {
  const el = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const [gen, setGen] = useState(0); // bumps every time a basemap style finishes loading
  const ready = gen > 0;
  const currentKey = useRef(styleKey(p.basemap, p.layer));
  const [failed, setFailed] = useState(false);
  const cb = useRef(p);
  cb.current = p;
  const setBasemap = useApp((s) => s.setBasemap);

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
      if (!f) return;
      const src = source(map, 'fires');
      if (!src) return;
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
      if (!start) return;
      source(map, 'aoi')?.setData(polygon(rect(start, e.lngLat)));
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
    for (const id of ['clusters', 'cluster-count', 'fires', 'pulse']) vis(id, p.layer === 'validated');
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

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    source(map, 'raw')?.setData({
      type: 'FeatureCollection', features: p.layer === 'raw' ? p.raw.map((d) => point(d.lon, d.lat, { conf: d.conf })) : [],
    });
  }, [gen, ready, p.raw, p.layer]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    source(map, 'highlight')?.setData({ type: 'FeatureCollection', features: p.highlight.map((d) => point(d.lon, d.lat)) });
    source(map, 'selected')?.setData(p.selected ? point(p.selected.lon, p.selected.lat) : EMPTY);
    if (p.selected) {
      const z = Math.max(map.getZoom(), 8);
      map.easeTo({ center: [p.selected.lon, p.selected.lat], zoom: z, padding: { left: 0, right: window.innerWidth > 900 ? 380 : 0, top: 0, bottom: 0 } });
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
