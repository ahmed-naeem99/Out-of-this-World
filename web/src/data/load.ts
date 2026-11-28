import { decode } from './decode';
import type { Dataset, Meta, Mode, Payload } from './types';

export interface Loaded { dataset: Dataset; meta: Meta }

const FILES: Record<Mode, string> = { live: 'live/latest.json', replay: 'replay/2025-08.json' };
const cache = new Map<Mode, Promise<Loaded>>();

const base = () => `${import.meta.env.BASE_URL ?? './'}data/`;

async function getJson<T>(path: string, fresh: boolean): Promise<T> {
  const res = await fetch(`${base()}${path}`, { cache: fresh ? 'no-cache' : 'default' });
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
  return (await res.json()) as T;
}

export function loadMode(mode: Mode, { fresh = false } = {}): Promise<Loaded> {
  if (fresh) cache.delete(mode);
  let p = cache.get(mode);
  if (!p) {
    p = Promise.all([getJson<Payload>(FILES[mode], mode === 'live'), getJson<Meta>(`${mode}/meta.json`, mode === 'live')]).then(
      ([payload, meta]) => {
        const dataset = decode(payload);
        dataset.windowEnd = Date.parse(meta.window.to);
        return { dataset, meta };
      },
    );
    p.catch(() => cache.delete(mode));
    cache.set(mode, p);
  }
  return p;
}

export function clearCache() {
  cache.clear();
}
