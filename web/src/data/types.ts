/** Wire format written by the pipeline (pipeline/firewatch/schema/payload.schema.json). */
export interface Payload {
  version: 1;
  mode: Mode;
  generated_at: string;
  t0: number; // epoch seconds; every t is minutes after t0
  sensors: string[];
  families: string[];
  events: {
    id: string[];
    lat: number[];
    lon: number[];
    t: number[];
    first_seen: number[];
    score: number[];
    tier: Tier[];
    n_det: number[];
    fam: number[];
    persistent: (0 | 1)[];
    frp: (number | null)[];
    place: (string | null)[];
  };
  breakdown: Record<string, WireBreakdown>;
  raw: {
    lat: number[];
    lon: number[];
    t: number[];
    s: number[];
    c: ConfLevel[];
    frp: (number | null)[];
    px: number[];
    /** 1 = inside the persistent heat-source mask; absent in older payloads */
    m?: number[];
  };
}

export interface FireShape {
  hull: [number, number][];
  rings: { day: string; hull: [number, number][] }[];
  spread: { direction: string; bearing: number; km_per_day: number } | null;
  /** per satellite pass: [minutes after t0, detections, total FRP (MW), cumulative pixel area (ha)] */
  series: [number, number, number, number][];
}

export interface Nearby { name: string; km: number; direction: string; population: number | null }

export interface OfficialRecord {
  fire_id: string;
  name: string | null;
  agency: string;
  start: string;
  size_ha: number;
  cause: string | null;
  km: number;
}

export interface WireBreakdown {
  contributions: { family: string; weight: number; confidence: number; points: number }[];
  bonuses: { kind: string; points: number }[];
  penalty: number;
  weight_set: string;
  overpasses?: number;
  detections: number[];
  shape?: FireShape;
  nearby?: Nearby[];
  record?: OfficialRecord | null;
}

export interface Wind { lat: number[]; lon: number[]; u: number[]; v: number[]; time: string }

export interface ReplayInfo { id: string; title: string; summary: string; window_end: string; days: number; bbox: Bbox }

export interface SensorStatus {
  id: string;
  label: string;
  /** offline: the feed has sent no Canadian detections for 7+ days (NASA side) */
  status: 'ok' | 'empty' | 'down' | 'offline';
  rows: number;
  latest_detection: string | null;
  error: string | null;
}

export interface Meta {
  mode: Mode;
  generated_at: string;
  window: { from: string; to: string };
  bbox: Bbox;
  algorithm_version: string;
  sensors: SensorStatus[];
  events: number;
  replay?: Pick<ReplayInfo, 'id' | 'title' | 'summary' | 'bbox'>;
}

export type Mode = 'live' | 'replay';
export type Layer = 'validated' | 'raw';
export type Tier = 0 | 1 | 2 | 3;
export type ConfLevel = 1 | 2 | 3;
export type Bbox = [number, number, number, number]; // west, south, east, north
export type RangeKey = '6h' | '12h' | '24h' | '3d' | '7d';
export type Basemap = 'map' | 'satellite';

/** Decoded, app-friendly shapes. Times are epoch milliseconds. */
export interface FireEvent {
  id: string;
  lat: number;
  lon: number;
  t: number;
  firstSeen: number;
  score: number;
  tier: Tier;
  nDet: number;
  families: string[];
  persistent: boolean;
  frp: number | null;
  place: string | null;
}

export interface Detection {
  lat: number;
  lon: number;
  t: number;
  sensor: string;
  conf: ConfLevel;
  frp: number | null;
  /** pixel footprint in km */
  px: number;
  /** inside a known persistent heat source (flare, plant, mine) */
  masked: boolean;
}

export interface Dataset {
  mode: Mode;
  generatedAt: number;
  windowEnd: number;
  t0: number;
  events: FireEvent[];
  raw: Detection[];
  breakdown: Record<string, WireBreakdown>;
}
