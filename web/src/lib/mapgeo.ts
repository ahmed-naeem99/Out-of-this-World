import type { Detection, Wind } from '../data/types';

const R_KM = 6371.0088;
/** metres per screen pixel at zoom 0 on the equator for MapLibre's 512 px tiles */
const M_PER_PX_Z0 = 40075016.686 / 512;
export const MAX_ZOOM_SCALE = 2 ** 22;

/** Circle radius (px) at zoom 0 that draws a satellite pixel of `pxKm` at its real size. */
export const pixelRadiusZ0 = (lat: number, pxKm: number) => (pxKm * 500) / (M_PER_PX_Z0 * Math.cos((lat * Math.PI) / 180));

/** Age of a detection, in minutes, colours it: white-hot when new, cooling to dark red after days. */
export const AGE_STOPS: [number, string][] = [
  [0, '#fff6c2'],
  [120, '#ffd23f'],
  [720, '#ff7a1a'],
  [1440, '#d9341c'],
  [4320, '#7a1f16'],
  [10080, '#3d1410'],
];

export function ageColor(ageMin: number): string {
  for (let i = AGE_STOPS.length - 1; i >= 0; i--) if (ageMin >= AGE_STOPS[i]![0]) return AGE_STOPS[i]![1];
  return AGE_STOPS[0]![1];
}

export function destination(lat: number, lon: number, bearingDeg: number, km: number): [number, number] {
  const d = km / R_KM;
  const b = (bearingDeg * Math.PI) / 180;
  const p1 = (lat * Math.PI) / 180;
  const l1 = (lon * Math.PI) / 180;
  const p2 = Math.asin(Math.sin(p1) * Math.cos(d) + Math.cos(p1) * Math.sin(d) * Math.cos(b));
  const l2 = l1 + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(p1), Math.cos(d) - Math.sin(p1) * Math.sin(p2));
  return [(l2 * 180) / Math.PI, (p2 * 180) / Math.PI];
}

/** Arrow showing where a fire is heading: shaft length grows with speed (2–30 km). */
export function spreadArrow(lat: number, lon: number, bearing: number, kmPerDay: number) {
  const len = Math.min(30, Math.max(2, kmPerDay * 1.5));
  const tip = destination(lat, lon, bearing, len);
  const back = destination(tip[1], tip[0], bearing + 180, len * 0.28);
  const left = destination(back[1], back[0], bearing - 90, len * 0.16);
  const right = destination(back[1], back[0], bearing + 90, len * 0.16);
  return {
    shaft: [[lon, lat], back] as [number, number][],
    head: [tip, left, right, tip] as [number, number][],
  };
}

/** Detections per bin between since and until (for the timeline histogram). */
export function histogram(items: { t: number }[], since: number, until: number, bins: number): number[] {
  const out = new Array<number>(bins).fill(0);
  const w = (until - since) / bins;
  if (w <= 0) return out;
  for (const d of items) {
    if (d.t < since || d.t > until) continue;
    out[Math.min(bins - 1, Math.floor((d.t - since) / w))]! += 1;
  }
  return out;
}

export interface WindGrid { lats: number[]; lons: number[]; u: Float32Array; v: Float32Array }

/** Regular grid from the pipeline's point list (row-major by latitude then longitude). */
export function toGrid(w: Wind): WindGrid | null {
  const lats = [...new Set(w.lat)].sort((a, b) => a - b);
  const lons = [...new Set(w.lon)].sort((a, b) => a - b);
  if (lats.length < 2 || lons.length < 2 || lats.length * lons.length !== w.u.length) return null;
  const u = new Float32Array(lats.length * lons.length);
  const v = new Float32Array(lats.length * lons.length);
  w.lat.forEach((la, i) => {
    const k = lats.indexOf(la) * lons.length + lons.indexOf(w.lon[i]!);
    u[k] = w.u[i]!;
    v[k] = w.v[i]!;
  });
  return { lats, lons, u, v };
}

/** Bilinear wind (m/s east, m/s north) at a point; null outside the grid. */
export function windAt(g: WindGrid, lat: number, lon: number): [number, number] | null {
  const { lats, lons } = g;
  if (lat < lats[0]! || lat > lats[lats.length - 1]! || lon < lons[0]! || lon > lons[lons.length - 1]!) return null;
  const fy = ((lat - lats[0]!) / (lats[lats.length - 1]! - lats[0]!)) * (lats.length - 1);
  const fx = ((lon - lons[0]!) / (lons[lons.length - 1]! - lons[0]!)) * (lons.length - 1);
  const y0 = Math.min(Math.floor(fy), lats.length - 2);
  const x0 = Math.min(Math.floor(fx), lons.length - 2);
  const ty = fy - y0;
  const tx = fx - x0;
  const at = (arr: Float32Array, y: number, x: number) => arr[y * lons.length + x]!;
  const lerp = (arr: Float32Array) =>
    (at(arr, y0, x0) * (1 - tx) + at(arr, y0, x0 + 1) * tx) * (1 - ty) +
    (at(arr, y0 + 1, x0) * (1 - tx) + at(arr, y0 + 1, x0 + 1) * tx) * ty;
  return [lerp(g.u), lerp(g.v)];
}

export const minutesSince = (t0: number, ms: number) => Math.round((ms - t0) / 60_000);

export const detectionsOf = (raw: Detection[], idx: number[]) => idx.map((i) => raw[i]).filter((d): d is Detection => !!d);
