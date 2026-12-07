import { getJson } from './load';

/** One fire's summary for the whole season (pipeline: firewatch/season.py). */
export interface SeasonFire {
  id: string;
  lat: number;
  lon: number;
  firstSeen: number; // epoch ms
  lastSeen: number;
  tier: 1 | 2 | 3;
  score: number;
  nDet: number;
  frp: number | null;
  areaHa: number; // satellite pixel area, not a mapped perimeter
  place: string | null;
  prov: string | null;
  /** current live event id while the fire is still in the 8-day window */
  live: string | null;
  record: { fire_id: string | null; name: string | null; agency: string | null; size_ha: number | null } | null;
}
export interface Season { year: number; trackedSince: number | null; fires: SeasonFire[] }

export interface SeasonPayload {
  version: number;
  year: number;
  tracked_since: string | null;
  fires: {
    id: string[]; lat: number[]; lon: number[]; first_seen: number[]; last_seen: number[]; tier: number[];
    score: number[]; n_det: number[]; frp: (number | null)[]; area_ha: number[]; place: (string | null)[];
    prov: (string | null)[]; live: (string | null)[]; record: (SeasonFire['record'])[];
  };
}

export function decodeSeason(p: SeasonPayload): Season {
  if (p.version !== 1) throw new Error(`Unsupported season version ${String(p.version)}`);
  const f = p.fires;
  return {
    year: p.year,
    trackedSince: p.tracked_since ? Date.parse(p.tracked_since) : null,
    fires: f.id.map((id, i) => ({
      id,
      lat: f.lat[i]!,
      lon: f.lon[i]!,
      firstSeen: f.first_seen[i]! * 1000,
      lastSeen: f.last_seen[i]! * 1000,
      tier: f.tier[i] as 1 | 2 | 3,
      score: f.score[i]!,
      nDet: f.n_det[i]!,
      frp: f.frp[i] ?? null,
      areaHa: f.area_ha[i]!,
      place: f.place[i] ?? null,
      prov: f.prov[i] ?? null,
      live: f.live[i] ?? null,
      record: f.record[i] ?? null,
    })),
  };
}

export interface SeasonYear { year: number; fires: number }

// the season file changes every run: a 5-minute bucket keeps it fresh without refetching on every open
const bucket = () => String(Math.floor(Date.now() / 300_000));
const cache = new Map<string, Promise<unknown>>();
const once = <T,>(key: string, load: () => Promise<T>): Promise<T> => {
  let p = cache.get(key) as Promise<T> | undefined;
  if (!p) {
    p = load();
    p.catch(() => cache.delete(key));
    cache.set(key, p);
  }
  return p;
};

export const loadSeasonYears = () => once(`years-${bucket()}`, () => getJson<SeasonYear[]>('season/index.json', bucket()));
export const loadSeason = (year: number) =>
  once(`season-${year}-${bucket()}`, async () => decodeSeason(await getJson<SeasonPayload>(`season/${year}.json`, bucket())));
