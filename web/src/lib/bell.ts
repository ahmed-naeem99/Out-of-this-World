import type { Bbox, FireEvent, Mode } from '../data/types';
import { inBbox } from './aoi';

const DAY = 86_400_000;
export const MAX_ALERTS = 20;
export const lastSeenKey = (mode: Mode) => `firewatch:lastSeen:${mode}`;

export function newAlerts(events: FireEvent[], o: { lastSeen: number | null; anchor: number; bbox: Bbox | null }): FireEvent[] {
  const after = o.lastSeen ?? o.anchor - DAY;
  return events
    .filter((e) => e.tier >= 2 && e.firstSeen > after && e.firstSeen <= o.anchor && inBbox(e.lat, e.lon, o.bbox))
    .sort((a, b) => b.firstSeen - a.firstSeen)
    .slice(0, MAX_ALERTS);
}

export function readLastSeen(mode: Mode): number | null {
  const v = Number(localStorage.getItem(lastSeenKey(mode)));
  return Number.isFinite(v) && v > 0 ? v : null;
}

export function writeLastSeen(mode: Mode, ms: number) {
  localStorage.setItem(lastSeenKey(mode), String(ms));
}
