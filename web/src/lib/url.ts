import type { Bbox, Layer, Mode, RangeKey } from '../data/types';
import { parseBbox } from './aoi';

export const OVERLAYS = ['smoke', 'imagery', 'danger', 'burned', 'radar', 'wind'] as const;
export type Overlay = (typeof OVERLAYS)[number];

export interface UrlState {
  mode: Mode;
  replayId: string | null;
  layer: Layer;
  range: RangeKey;
  tiers: (1 | 2 | 3)[];
  aoi: Bbox | null;
  selected: string | null;
  overlays: Overlay[];
}

export const RANGES: RangeKey[] = ['6h', '12h', '24h', '3d', '7d'];

export const DEFAULT_STATE: UrlState = {
  mode: 'live',
  replayId: null,
  layer: 'validated',
  range: '7d',
  tiers: [1, 2, 3],
  aoi: null,
  selected: null,
  overlays: [],
};

const oneOf = <T extends string>(v: string | null, allowed: readonly T[], fallback: T): T =>
  allowed.includes(v as T) ? (v as T) : fallback;

const SLUG = /^[a-z0-9-]{1,60}$/;

export function decodeState(search: string): UrlState {
  const q = new URLSearchParams(search);
  const tiers = (q.get('tiers') ?? '')
    .split(',')
    .map(Number)
    .filter((t): t is 1 | 2 | 3 => t === 1 || t === 2 || t === 3);
  const replay = q.get('replay');
  const replayId = replay && SLUG.test(replay) ? replay : null;
  const overlays = (q.get('layers') ?? '').split(',').filter((o): o is Overlay => (OVERLAYS as readonly string[]).includes(o));
  return {
    mode: replayId ? 'replay' : 'live',
    replayId,
    layer: oneOf(q.get('layer'), ['validated', 'raw'] as const, DEFAULT_STATE.layer),
    range: oneOf(q.get('range'), RANGES, DEFAULT_STATE.range),
    tiers: q.has('tiers') && tiers.length ? [...new Set(tiers)].sort() : DEFAULT_STATE.tiers,
    aoi: parseBbox(q.get('aoi')),
    selected: q.get('fire') || null,
    overlays: [...new Set(overlays)],
  };
}

export function encodeState(s: UrlState): string {
  const q = new URLSearchParams();
  if (s.mode === 'replay' && s.replayId) q.set('replay', s.replayId);
  if (s.layer !== DEFAULT_STATE.layer) q.set('layer', s.layer);
  if (s.range !== DEFAULT_STATE.range) q.set('range', s.range);
  const tiers = [...s.tiers].sort();
  if (tiers.join() !== DEFAULT_STATE.tiers.join()) q.set('tiers', tiers.join(','));
  if (s.aoi) q.set('aoi', s.aoi.map((v) => +v.toFixed(3)).join(','));
  if (s.overlays.length) q.set('layers', s.overlays.join(','));
  if (s.selected) q.set('fire', s.selected);
  const out = q.toString().replace(/%2C/gi, ','); // keep shared links readable
  return out ? `?${out}` : '';
}
