import type { FireEvent, Meta, Payload } from '../data/types';

export const T0 = Date.UTC(2025, 7, 10, 0, 0) / 1000; // 2025-08-10 00:00 UTC, seconds
export const min = (iso: string) => Math.round((Date.parse(iso) / 1000 - T0) / 60);

export function payload(overrides: Partial<Payload> = {}): Payload {
  return {
    version: 1,
    mode: 'replay',
    generated_at: '2025-08-17T23:59:59Z',
    t0: T0,
    sensors: ['VIIRS_NOAA20_NRT', 'VIIRS_NOAA21_NRT', 'VIIRS_SNPP_NRT', 'MODIS_NRT', 'LANDSAT_NRT', 'GOES_NRT'],
    families: ['viirs', 'modis', 'landsat', 'goes'],
    events: {
      id: ['a', 'b', 'c', 'd'],
      lat: [56.1, 55.2, 53.5, 59.0],
      lon: [-111.2, -105.3, -113.4, -112.0],
      t: [min('2025-08-17T20:00:00Z'), min('2025-08-17T10:00:00Z'), min('2025-08-15T12:00:00Z'), min('2025-08-17T21:00:00Z')],
      first_seen: [min('2025-08-17T18:00:00Z'), min('2025-08-12T10:00:00Z'), min('2025-08-15T11:00:00Z'), min('2025-08-17T21:00:00Z')],
      score: [96, 71, 42, 20],
      tier: [3, 2, 1, 0],
      n_det: [14, 3, 1, 1],
      fam: [3, 1, 1, 1],
      persistent: [0, 0, 1, 0],
      frp: [120.5, 8, 2.1, null],
      place: ['22 km N of Fort McMurray, AB', 'near La Ronge, SK', null, null],
    },
    breakdown: {
      a: {
        contributions: [
          { family: 'viirs', weight: 0.6, confidence: 1, points: 60 },
          { family: 'modis', weight: 0.2, confidence: 1, points: 20 },
        ],
        bonuses: [
          { kind: 'extra_detections', points: 20 },
          { kind: 'multi_sensor', points: 15 },
        ],
        penalty: 1,
        weight_set: 'standard',
        overpasses: 2,
        detections: [0, 1],
        shape: {
          hull: [[-111.3, 56.0], [-111.1, 56.0], [-111.1, 56.2], [-111.3, 56.0]],
          rings: [
            { day: '2025-08-16', hull: [[-111.25, 56.05], [-111.15, 56.05], [-111.15, 56.15], [-111.25, 56.05]] },
            { day: '2025-08-17', hull: [[-111.3, 56.0], [-111.1, 56.0], [-111.1, 56.2], [-111.3, 56.0]] },
          ],
          spread: { direction: 'NE', bearing: 40, km_per_day: 6.2 },
          series: [[min('2025-08-16T10:00:00Z'), 4, 40, 120], [min('2025-08-16T20:00:00Z'), 6, 90, 300], [min('2025-08-17T10:00:00Z'), 9, 150, 610]],
        },
        nearby: [{ name: 'Fort McMurray, AB', km: 22, direction: 'S', population: 66573 }],
        record: { fire_id: 'MWF009', name: 'Horse River', agency: 'AB', start: '2016-05-01', size_ha: 485123.6, cause: 'Undetermined', km: 6.4 },
      },
      b: { contributions: [{ family: 'viirs', weight: 0.6, confidence: 0.7, points: 42 }], bonuses: [{ kind: 'extra_detections', points: 14 }, { kind: 'triple_pass', points: 15 }], penalty: 1, weight_set: 'standard', detections: [2] },
      c: { contributions: [{ family: 'viirs', weight: 0.6, confidence: 1, points: 60 }, { family: 'modis', weight: 0.2, confidence: 1, points: 20 }], bonuses: [{ kind: 'multi_sensor', points: 15 }, { kind: 'extra_detections', points: 10 }], penalty: 0.4, weight_set: 'standard', detections: [3] },
      d: { contributions: [{ family: 'viirs', weight: 0.6, confidence: 0.2, points: 12 }], bonuses: [], penalty: 1, weight_set: 'standard', detections: [4] },
    },
    raw: {
      lat: [56.1, 56.11, 55.2, 53.5, 59.0, 50.0],
      lon: [-111.2, -111.21, -105.3, -113.4, -112.0, -100.0],
      t: [min('2025-08-17T20:00:00Z'), min('2025-08-17T19:00:00Z'), min('2025-08-17T10:00:00Z'), min('2025-08-15T12:00:00Z'), min('2025-08-17T21:00:00Z'), min('2025-08-17T22:00:00Z')],
      s: [0, 3, 1, 0, 2, 5],
      c: [3, 3, 2, 3, 1, 2],
      frp: [120.5, 30, 8, 2.1, null, 40],
      px: [0.39, 1.1, 0.41, 0.4, 0.38, 2],
      m: [0, 0, 0, 1, 0, 0],
    },
    ...overrides,
  };
}

export function meta(overrides: Partial<Meta> = {}): Meta {
  return {
    mode: 'replay',
    generated_at: '2025-08-17T23:59:59Z',
    window: { from: '2025-08-09T23:59:59Z', to: '2025-08-17T23:59:59Z' },
    bbox: [-141, 41, -52, 84],
    algorithm_version: '2.0.0',
    sensors: [
      { id: 'VIIRS_NOAA20_NRT', label: 'VIIRS NOAA-20', status: 'ok', rows: 100, latest_detection: '2025-08-17T21:00:00Z', error: null },
      { id: 'MODIS_NRT', label: 'MODIS Terra/Aqua', status: 'down', rows: 0, latest_detection: null, error: 'HTTP 500' },
      { id: 'VIIRS_SNPP_NRT', label: 'VIIRS S-NPP', status: 'offline', rows: 0, latest_detection: null, error: null },
    ],
    events: 4,
    ...overrides,
  };
}

export function event(overrides: Partial<FireEvent> = {}): FireEvent {
  return {
    id: 'x',
    lat: 55,
    lon: -115,
    t: Date.UTC(2025, 7, 17, 12),
    firstSeen: Date.UTC(2025, 7, 17, 10),
    score: 90,
    tier: 3,
    nDet: 4,
    families: ['viirs'],
    persistent: false,
    frp: 10,
    place: null,
    ...overrides,
  };
}
