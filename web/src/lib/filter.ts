import type { Bbox, ConfLevel, Detection, FireEvent, Tier } from '../data/types';
import { inBbox } from './aoi';

export interface EventFilter { tiers: Set<Tier>; since: number; until: number; bbox: Bbox | null }
export interface RawFilter { since: number; until: number; bbox: Bbox | null; conf: Set<ConfLevel> }

/** A fire is shown when it had started by `until` and was still being detected after `since`
 *  (so scrubbing the timeline back shows fires as they were then). */
export const filterEvents = (events: FireEvent[], f: EventFilter) =>
  events.filter(
    (e) => e.tier > 0 && f.tiers.has(e.tier) && e.firstSeen <= f.until && e.t >= f.since && inBbox(e.lat, e.lon, f.bbox),
  );

export const filterRaw = (raw: Detection[], f: RawFilter) =>
  raw.filter((d) => f.conf.has(d.conf) && d.t >= f.since && d.t <= f.until && inBbox(d.lat, d.lon, f.bbox));

export function tierCounts(events: FireEvent[]): Record<1 | 2 | 3, number> {
  const c = { 1: 0, 2: 0, 3: 0 };
  for (const e of events) if (e.tier > 0) c[e.tier as 1 | 2 | 3] += 1;
  return c;
}

export function sparkline(items: { t: number }[], since: number, until: number, bins: number): number[] {
  const out = new Array<number>(bins).fill(0);
  const width = (until - since) / bins;
  for (const e of items) {
    if (e.t < since || e.t > until) continue;
    out[Math.min(bins - 1, Math.floor((e.t - since) / width))]! += 1;
  }
  return out;
}
