import type { SeasonFire } from '../data/season';

const WEEK = 7 * 86_400_000;

/** Monday 00:00 UTC of the week containing t */
export const weekStart = (t: number) => {
  const d = new Date(t);
  const day = (d.getUTCDay() + 6) % 7;
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - day);
};

export interface SeasonSummary {
  fires: number;
  confirmed: number;
  areaHa: number;
  /** fires by the week they were first seen, split by highest tier */
  weeks: { start: number; t1: number; t2: number; t3: number }[];
  provinces: { prov: string; fires: number; areaHa: number }[];
}

export function summarize(fires: SeasonFire[]): SeasonSummary {
  const weeks = new Map<number, { start: number; t1: number; t2: number; t3: number }>();
  const provs = new Map<string, { prov: string; fires: number; areaHa: number }>();
  let confirmed = 0;
  let areaHa = 0;
  for (const f of fires) {
    if (f.tier === 3) confirmed++;
    areaHa += f.areaHa;
    const w = weekStart(f.firstSeen);
    const row = weeks.get(w) ?? { start: w, t1: 0, t2: 0, t3: 0 };
    row[`t${f.tier}`]++;
    weeks.set(w, row);
    const key = f.prov ?? 'Other';
    const p = provs.get(key) ?? { prov: key, fires: 0, areaHa: 0 };
    p.fires++;
    p.areaHa += f.areaHa;
    provs.set(key, p);
  }
  // fill empty weeks so the bars read as a timeline
  const filled: SeasonSummary['weeks'] = [];
  const starts = [...weeks.keys()].sort((a, b) => a - b);
  if (starts.length)
    for (let w = starts[0]!; w <= starts[starts.length - 1]!; w += WEEK) filled.push(weeks.get(w) ?? { start: w, t1: 0, t2: 0, t3: 0 });
  return {
    fires: fires.length,
    confirmed,
    areaHa,
    weeks: filled,
    provinces: [...provs.values()].sort((a, b) => b.fires - a.fires || a.prov.localeCompare(b.prov)),
  };
}

export const formatHa = (ha: number) =>
  ha >= 10_000 ? `${Math.round(ha / 1000).toLocaleString()}k ha` : `${Math.round(ha).toLocaleString()} ha`;
