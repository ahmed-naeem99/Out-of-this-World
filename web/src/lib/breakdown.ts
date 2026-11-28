import type { WireBreakdown } from '../data/types';

const FAMILY = { viirs: 'VIIRS', modis: 'MODIS', landsat: 'Landsat', goes: 'GOES' } as Record<string, string>;
const BONUS = {
  extra_detections: 'Repeat detections',
  multi_sensor: 'Two satellite types agree',
  triple_pass: 'Seen on 3+ VIIRS passes',
} as Record<string, string>;

export interface Segment { key: string; label: string; points: number; kind: 'sensor' | 'bonus'; detail?: string }

export function describeBreakdown(b: WireBreakdown, score: number) {
  const segments: Segment[] = [
    ...b.contributions.map((c) => ({
      key: c.family,
      label: FAMILY[c.family] ?? c.family,
      points: c.points,
      kind: 'sensor' as const,
      detail: `weight ${c.weight.toFixed(2)} × confidence ${c.confidence.toFixed(1)}`,
    })),
    ...b.bonuses.map((x) => ({ key: x.kind, label: BONUS[x.kind] ?? x.kind, points: x.points, kind: 'bonus' as const })),
  ];
  const rawTotal = Math.round(segments.reduce((a, s) => a + s.points, 0) * 10) / 10;
  return {
    segments,
    rawTotal,
    capped: rawTotal * b.penalty > 100,
    score,
    penaltyNote:
      b.penalty < 1
        ? `Known persistent heat source (gas flare, plant or mine): score multiplied by ${b.penalty}.`
        : null,
    modisPrimary: b.weight_set === 'modis_primary',
  };
}
