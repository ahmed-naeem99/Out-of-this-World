import type { Bbox, Layer, Mode, RangeKey } from '../data/types';
import { parseBbox } from './aoi';

export interface UrlState {
  mode: Mode;
  layer: Layer;
  range: RangeKey;
  tiers: (1 | 2 | 3)[];
  aoi: Bbox | null;
  selected: string | null;
}

export const DEFAULT_STATE: UrlState = { mode: 'live', layer: 'validated', range: '7d', tiers: [1, 2, 3], aoi: null, selected: null };

const oneOf = <T extends string>(v: string | null, allowed: readonly T[], fallback: T): T =>
  allowed.includes(v as T) ? (v as T) : fallback;

export function decodeState(search: string): UrlState {
  const q = new URLSearchParams(search);
  const tiers = (q.get('tiers') ?? '')
    .split(',')
    .map(Number)
    .filter((t): t is 1 | 2 | 3 => t === 1 || t === 2 || t === 3);
  return {
    mode: oneOf(q.get('mode'), ['live', 'replay'] as const, DEFAULT_STATE.mode),
    layer: oneOf(q.get('layer'), ['validated', 'raw'] as const, DEFAULT_STATE.layer),
    range: oneOf(q.get('range'), ['24h', '3d', '7d'] as const, DEFAULT_STATE.range),
    tiers: q.has('tiers') && tiers.length ? [...new Set(tiers)].sort() : DEFAULT_STATE.tiers,
    aoi: parseBbox(q.get('aoi')),
    selected: q.get('fire') || null,
  };
}

export function encodeState(s: UrlState): string {
  const q = new URLSearchParams();
  if (s.mode !== DEFAULT_STATE.mode) q.set('mode', s.mode);
  if (s.layer !== DEFAULT_STATE.layer) q.set('layer', s.layer);
  if (s.range !== DEFAULT_STATE.range) q.set('range', s.range);
  const tiers = [...s.tiers].sort();
  if (tiers.join() !== DEFAULT_STATE.tiers.join()) q.set('tiers', tiers.join(','));
  if (s.aoi) q.set('aoi', s.aoi.map((v) => +v.toFixed(3)).join(','));
  if (s.selected) q.set('fire', s.selected);
  const out = q.toString().replace(/%2C/gi, ','); // keep shared links readable
  return out ? `?${out}` : '';
}
