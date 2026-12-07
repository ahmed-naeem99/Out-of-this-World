import * as maplibregl from 'maplibre-gl';
import type { GeoJSONSource, MapLayerMouseEvent } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
// MapLibre 6 runs its tile parsing in a separate worker file; let Vite ship it.
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { useEffect, useRef, useState } from 'react';
import type { SeasonFire } from '../data/season';
import type { Basemap, Bbox, Detection, FireEvent, FireShape, Layer, Mode } from '../data/types';
import { bboxFromCorners } from '../lib/aoi';
import { pixelRadiusZ0, spreadArrow, type WindGrid } from '../lib/mapgeo';
import type { Overlay } from '../lib/url';
import { useApp } from '../state/store';
import { source, point, polygon, type Feature } from '../map/geojson';
import { overlaySpecs, syncOverlays } from '../map/overlays';
import { canada, framePadding, EMPTY, reducedMotion, styleKey, styleFor, ageExpr, upTo, fresh, FIRE_LAYERS, addLayers } from '../map/style';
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
  /** "This season" view: every fire of the year, and the one being shown */
  season?: SeasonFire[];
  seasonSelected?: SeasonFire | null;
  onSelectSeason?: (id: string) => void;
}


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
    map.on('click', 'season', (e: MapLayerMouseEvent) => {
      const id = e.features?.[0]?.properties?.id as string | undefined;
      if (id) cb.current.onSelectSeason?.(id);
    });
    for (const layer of ['fires', 'clusters', 'season']) {
      map.on('mouseenter', layer, () => (map.getCanvas().style.cursor = 'pointer'));
      map.on('mouseleave', layer, () => (map.getCanvas().style.cursor = ''));
    }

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
      type: 'FeatureCollection', features: p.layer === 'raw' ? p.raw.map((d) => feat(d, { conf: d.conf, m: d.masked ? 1 : 0 })) : [],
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

  // season view: dots for the year, and a ring on the fire being shown
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    source(map, 'season')?.setData({
      type: 'FeatureCollection',
      features: (p.season ?? []).map((f) => point(f.lon, f.lat, { id: f.id, tier: f.tier, area: f.areaHa })),
    });
  }, [gen, ready, p.season]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    const f = p.seasonSelected;
    source(map, 'season-selected')?.setData(f ? point(f.lon, f.lat) : EMPTY);
    if (f) map.easeTo({ center: [f.lon, f.lat], zoom: Math.max(map.getZoom(), 7), padding: window.innerWidth > 900 ? { left: 420, right: 420, top: 0, bottom: 0 } : { left: 0, right: 0, top: 0, bottom: 0 } });
  }, [gen, ready, p.seasonSelected]);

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
