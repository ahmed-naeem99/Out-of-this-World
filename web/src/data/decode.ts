import type { Dataset, Detection, FireEvent, Payload } from './types';

const sameLength = (cols: Record<string, unknown[]>) => {
  const lengths = new Set(Object.values(cols).map((c) => c.length));
  return lengths.size <= 1;
};

export function decode(p: Payload): Dataset {
  if (p.version !== 1) throw new Error(`Unsupported data version ${String(p.version)}`);
  if (!sameLength(p.events) || !sameLength(p.raw)) throw new Error('Malformed data: columns differ in length');
  const t0 = p.t0 * 1000;
  const toMs = (minutes: number) => t0 + minutes * 60_000;
  const e = p.events;
  const events: FireEvent[] = e.id.map((id, i) => ({
    id,
    lat: e.lat[i]!,
    lon: e.lon[i]!,
    t: toMs(e.t[i]!),
    firstSeen: toMs(e.first_seen[i]!),
    score: e.score[i]!,
    tier: e.tier[i]!,
    nDet: e.n_det[i]!,
    families: p.families.filter((_, bit) => (e.fam[i]! >> bit) & 1),
    persistent: e.persistent[i] === 1,
    frp: e.frp[i] ?? null,
    place: e.place[i] ?? null,
  }));
  const r = p.raw;
  const raw: Detection[] = r.lat.map((lat, i) => ({
    lat,
    lon: r.lon[i]!,
    t: toMs(r.t[i]!),
    sensor: p.sensors[r.s[i]!] ?? 'unknown',
    conf: r.c[i]!,
    frp: r.frp[i] ?? null,
    px: r.px?.[i] ?? 0.375,
    masked: r.m?.[i] === 1,
  }));
  const generatedAt = Date.parse(p.generated_at);
  return { mode: p.mode, generatedAt, windowEnd: generatedAt, t0, events, raw, breakdown: p.breakdown };
}
