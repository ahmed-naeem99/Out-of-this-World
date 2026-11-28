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
  };
}

export interface WireBreakdown {
  contributions: { family: string; weight: number; confidence: number; points: number }[];
  bonuses: { kind: string; points: number }[];
  penalty: number;
  weight_set: string;
  overpasses?: number;
  detections: number[];
}

export interface SensorStatus {
  id: string;
  label: string;
  status: 'ok' | 'empty' | 'down';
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
}

export type Mode = 'live' | 'replay';
export type Layer = 'validated' | 'raw';
export type Tier = 0 | 1 | 2 | 3;
export type ConfLevel = 1 | 2 | 3;
export type Bbox = [number, number, number, number]; // west, south, east, north
export type RangeKey = '24h' | '3d' | '7d';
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
}

export interface Dataset {
  mode: Mode;
  generatedAt: number;
  windowEnd: number;
  events: FireEvent[];
  raw: Detection[];
  breakdown: Record<string, WireBreakdown>;
}
