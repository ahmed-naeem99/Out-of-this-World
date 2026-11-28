import type { Bbox } from '../data/types';

export type PresetKey = 'CA' | 'BC' | 'AB' | 'SK' | 'MB' | 'ON' | 'QC' | 'NT' | 'YT';
export const PRESETS: Record<PresetKey, { label: string; bbox: Bbox }> = {
  CA: { label: 'All of Canada', bbox: [-141, 41.6, -52.6, 83.2] },
  BC: { label: 'British Columbia', bbox: [-139.1, 48.2, -114.0, 60.0] },
  AB: { label: 'Alberta', bbox: [-120.0, 49.0, -110.0, 60.0] },
  SK: { label: 'Saskatchewan', bbox: [-110.0, 49.0, -101.3, 60.0] },
  MB: { label: 'Manitoba', bbox: [-102.1, 49.0, -88.9, 60.0] },
  ON: { label: 'Ontario', bbox: [-95.2, 41.6, -74.3, 56.9] },
  QC: { label: 'Quebec', bbox: [-79.8, 45.0, -57.1, 62.6] },
  NT: { label: 'Northwest Territories', bbox: [-136.5, 60.0, -102.0, 78.8] },
  YT: { label: 'Yukon', bbox: [-141.0, 60.0, -123.8, 69.7] },
};

const valid = (b: number[]): b is Bbox =>
  b.length === 4 &&
  b.every(Number.isFinite) &&
  b[1]! >= -90 && b[3]! <= 90 && b[0]! >= -180 && b[2]! <= 180 &&
  b[0]! < b[2]! && b[1]! < b[3]!;

export function parseBbox(text: string | null | undefined): Bbox | null {
  if (!text) return null;
  const parts = text.split(',').map((v) => (v.trim() === '' ? NaN : Number(v)));
  return valid(parts) ? parts : null;
}

export interface AoiInputs { latMin: string; latMax: string; lonMin: string; lonMax: string }
export type AoiResult = { ok: true; bbox: Bbox } | { ok: false; error: string };

export function validateAoi(v: AoiInputs): AoiResult {
  const raw = [v.lonMin, v.latMin, v.lonMax, v.latMax];
  if (raw.some((x) => x.trim() === '')) return { ok: false, error: 'Enter all four coordinates.' };
  const [w, s, e, n] = raw.map(Number) as [number, number, number, number];
  if (![w, s, e, n].every(Number.isFinite)) return { ok: false, error: 'Coordinates must be numbers.' };
  if (s < -90 || n > 90 || s > 90 || n < -90) return { ok: false, error: 'Latitude must be between -90 and 90.' };
  if (w < -180 || e > 180 || w > 180 || e < -180) return { ok: false, error: 'Longitude must be between -180 and 180.' };
  if (s >= n) return { ok: false, error: 'South latitude must be below north latitude.' };
  if (w >= e) return { ok: false, error: 'West longitude must be below east longitude.' };
  return { ok: true, bbox: [w, s, e, n] };
}

export const inBbox = (lat: number, lon: number, b: Bbox | null) =>
  !b || (lon >= b[0] && lon <= b[2] && lat >= b[1] && lat <= b[3]);

export function bboxFromCorners(a: [number, number], b: [number, number]): Bbox {
  return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])];
}

const lat = (v: number) => `${Math.abs(v).toFixed(2)}°${v >= 0 ? 'N' : 'S'}`;
const lon = (v: number) => `${Math.abs(v).toFixed(2)}°${v >= 0 ? 'E' : 'W'}`;
export const formatBbox = (b: Bbox) => `${lat(b[1])} to ${lat(b[3])}, ${lon(b[0])} to ${lon(b[2])}`;

export const isPreset = (k: string): k is PresetKey => k in PRESETS;

export function presetFor(b: Bbox | null): PresetKey | null {
  if (!b) return null;
  const hit = Object.entries(PRESETS).find(([, p]) => p.bbox.every((v, i) => Math.abs(v - b[i]!) < 1e-6));
  return hit ? (hit[0] as PresetKey) : null;
}
