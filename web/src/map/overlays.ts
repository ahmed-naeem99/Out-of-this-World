import type * as maplibregl from 'maplibre-gl';
import type { Mode } from '../data/types';
import type { Overlay } from '../lib/url';

/** Raster context overlays (smoke, radar, danger, burned areas, imagery). */
// ------------------------------------------------------------------ overlays
export const WMS = (base: string, layer: string, extra = '') =>
  `${base}?service=WMS&version=1.3.0&request=GetMap&layers=${layer}&styles=&crs=EPSG:3857&bbox={bbox-epsg-3857}&width=256&height=256&format=image/png&transparent=true${extra}`;
export const GEOMET = 'https://geo.weather.gc.ca/geomet';
export const CWFIS_WMS = 'https://cwfis.cfs.nrcan.gc.ca/geoserver/public/wms';
export const GIBS = 'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best';
export const OVERLAY_IDS = ['ov-smoke', 'ov-radar', 'ov-danger', 'ov-burned', 'ov-imagery', 'ov-goes-west', 'ov-goes-east'];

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

export function syncOverlays(map: maplibregl.Map, wanted: OverlaySpec[]) {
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
