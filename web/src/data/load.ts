import { decode } from './decode';
import type { Dataset, Meta, Payload, ReplayInfo, Wind } from './types';

export interface Loaded { dataset: Dataset; meta: Meta; wind: Wind | null }

/** `live` or a replay id */
export type Source = string;

const cache = new Map<Source, Promise<Loaded>>();
const base = () => `${import.meta.env.BASE_URL ?? './'}data/`;

export async function getJson<T>(path: string, bust?: string): Promise<T> {
  // GitHub Pages lets browsers and its CDN cache files for 10 minutes; a changing query
  // string makes sure live data is never served stale.
  const url = `${base()}${path}${bust ? `?v=${encodeURIComponent(bust)}` : ''}`;
  const res = await fetch(url, { cache: bust ? 'no-store' : 'default' });
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
  return (await res.json()) as T;
}

const optional = <T,>(p: Promise<T>) => p.catch(() => null);

async function loadLive(): Promise<Loaded> {
  const meta = await getJson<Meta>('live/meta.json', String(Date.now()));
  const [payload, wind] = await Promise.all([
    getJson<Payload>('live/latest.json', meta.generated_at),
    optional(getJson<Wind>('live/wind.json', meta.generated_at)),
  ]);
  return finish(payload, meta, wind);
}

async function loadReplay(id: string): Promise<Loaded> {
  const [payload, meta, wind] = await Promise.all([
    getJson<Payload>(`replays/${id}.json`),
    getJson<Meta>(`replays/${id}.meta.json`),
    optional(getJson<Wind>(`replays/${id}.wind.json`)),
  ]);
  return finish(payload, meta, wind);
}

function finish(payload: Payload, meta: Meta, wind: Wind | null): Loaded {
  const dataset = decode(payload);
  dataset.windowEnd = Date.parse(meta.window.to);
  return { dataset, meta, wind };
}

export function loadSource(source: Source, { fresh = false } = {}): Promise<Loaded> {
  if (fresh) cache.delete(source);
  let p = cache.get(source);
  if (!p) {
    p = source === 'live' ? loadLive() : loadReplay(source);
    p.catch(() => cache.delete(source));
    cache.set(source, p);
  }
  return p;
}

/** Cheap freshness check: returns the published generated_at without downloading the data. */
export async function latestGeneratedAt(): Promise<string> {
  return (await getJson<Meta>('live/meta.json', String(Date.now()))).generated_at;
}

let replayIndex: Promise<ReplayInfo[]> | null = null;
export function loadReplayIndex(): Promise<ReplayInfo[]> {
  replayIndex ??= getJson<ReplayInfo[]>('replays/index.json').catch(() => {
    replayIndex = null;
    return [];
  });
  return replayIndex;
}

export function clearCache() {
  cache.clear();
  replayIndex = null;
}
