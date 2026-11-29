import type { Mode, RangeKey } from '../data/types';

const HOUR = 3_600_000;
export const RANGE_DAYS: Record<RangeKey, number> = { '6h': 0.25, '12h': 0.5, '24h': 1, '3d': 3, '7d': 7 };
export const RANGE_LABELS: Record<RangeKey, string> = { '6h': '6 h', '12h': '12 h', '24h': '24 h', '3d': '3 days', '7d': '7 days' };
export const RANGE_LONG: Record<RangeKey, string> = { '6h': '6 hours', '12h': '12 hours', '24h': '24 hours', '3d': '3 days', '7d': '7 days' };
export const STALE_AFTER_H = 3;

export const anchorFor = (mode: Mode, windowEnd: number, now: number) => (mode === 'replay' ? windowEnd : now);
export const sinceFor = (range: RangeKey, anchor: number) => anchor - RANGE_DAYS[range] * 24 * HOUR;
export const isStale = (generatedAt: number, now: number) => now - generatedAt > STALE_AFTER_H * HOUR;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const pad = (n: number) => String(n).padStart(2, '0');

export function formatUtc(ms: number): string {
  const d = new Date(ms);
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}, ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} UTC`;
}

/** "May 7, 09:35" (UTC): compact label inside a range whose ends carry the year */
export function formatUtcShort(ms: number): string {
  const d = new Date(ms);
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}, ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

export function formatLocal(ms: number): string {
  return new Date(ms).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' });
}

export function relative(ms: number, now: number): string {
  const delta = Math.max(0, now - ms);
  if (delta < 60_000) return 'just now';
  if (delta < HOUR) return `${Math.floor(delta / 60_000)} min ago`;
  if (delta < 24 * HOUR) return `${Math.floor(delta / HOUR)} h ago`;
  const days = Math.floor(delta / (24 * HOUR));
  return `${days} ${days === 1 ? 'day' : 'days'} ago`;
}
