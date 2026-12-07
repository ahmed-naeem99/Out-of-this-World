import { describe, expect, it } from 'vitest';
import { decode } from '../data/decode';
import { event, payload } from '../test/fixtures';
import { PRESETS, bboxFromCorners, formatBbox, inBbox, parseBbox, validateAoi } from './aoi';
import { newAlerts } from './bell';
import { describeBreakdown } from './breakdown';
import { filterEvents, filterRaw, sparkline, tierCounts } from './filter';
import { anchorFor, formatUtc, isStale, relative, sinceFor } from './time';
import { decodeState, encodeState, DEFAULT_STATE } from './url';

const H = 3600_000;
const ANCHOR = Date.UTC(2025, 7, 17, 23, 59, 59);

describe('decode', () => {
  it('turns columnar minutes-after-t0 into events with epoch ms', () => {
    const d = decode(payload());
    expect(d.events).toHaveLength(4);
    const a = d.events[0]!;
    expect(a).toMatchObject({ id: 'a', tier: 3, score: 96, nDet: 14, persistent: false, place: '22 km N of Fort McMurray, AB' });
    expect(a.t).toBe(Date.UTC(2025, 7, 17, 20));
    expect(a.firstSeen).toBe(Date.UTC(2025, 7, 17, 18));
    expect(a.families).toEqual(['viirs', 'modis']);
    expect(d.events[2]!.persistent).toBe(true);
  });

  it('decodes raw detections with sensor names', () => {
    const d = decode(payload());
    expect(d.raw).toHaveLength(6);
    expect(d.raw[1]).toMatchObject({ sensor: 'MODIS_NRT', conf: 3, frp: 30 });
    expect(d.windowEnd).toBe(Date.parse('2025-08-17T23:59:59Z'));
  });

  it('flags raw detections inside known heat sources', () => {
    const d = decode(payload());
    expect(d.raw.map((r) => r.masked)).toEqual([false, false, false, true, false, false]);
  });

  it('reads older payloads without the heat-source flag', () => {
    const p = payload();
    const raw: Partial<typeof p.raw> = { ...p.raw };
    delete raw.m;
    expect(decode({ ...p, raw } as never).raw.every((r) => r.masked === false)).toBe(true);
  });

  it('rejects an unknown payload version', () => {
    expect(() => decode({ ...payload(), version: 2 } as never)).toThrow(/version/);
  });

  it('rejects ragged columns', () => {
    const p = payload();
    p.events.lat.pop();
    expect(() => decode(p)).toThrow(/columns/);
  });
});

describe('time', () => {
  it('anchors live at now and replay at the end of its window', () => {
    expect(anchorFor('live', ANCHOR, 123)).toBe(123);
    expect(anchorFor('replay', ANCHOR, 123)).toBe(ANCHOR);
  });

  it('computes short range starts', () => {
    expect(sinceFor('6h', ANCHOR)).toBe(ANCHOR - 6 * H);
    expect(sinceFor('12h', ANCHOR)).toBe(ANCHOR - 12 * H);
  });

  it('computes range starts', () => {
    expect(sinceFor('24h', ANCHOR)).toBe(ANCHOR - 24 * H);
    expect(sinceFor('3d', ANCHOR)).toBe(ANCHOR - 72 * H);
    expect(sinceFor('7d', ANCHOR)).toBe(ANCHOR - 168 * H);
  });

  it('formats UTC', () => {
    expect(formatUtc(Date.UTC(2025, 7, 15, 14, 5))).toBe('Aug 15, 2025, 14:05 UTC');
  });

  it.each([
    [30_000, 'just now'],
    [6 * 60_000, '6 min ago'],
    [3 * H, '3 h ago'],
    [50 * H, '2 days ago'],
    [24 * H, '1 day ago'],
  ])('relative %i ms', (delta, text) => {
    expect(relative(ANCHOR - delta, ANCHOR)).toBe(text);
  });

  it('flags data older than 3 hours as stale', () => {
    expect(isStale(ANCHOR - 2.9 * H, ANCHOR)).toBe(false);
    expect(isStale(ANCHOR - 3.1 * H, ANCHOR)).toBe(true);
  });
});

describe('aoi', () => {
  it('parses lon_min,lat_min,lon_max,lat_max', () => {
    expect(parseBbox('-120,49,-110,60')).toEqual([-120, 49, -110, 60]);
    expect(parseBbox('-120,49,-110')).toBeNull();
    expect(parseBbox('a,b,c,d')).toBeNull();
    expect(parseBbox('-110,49,-120,60')).toBeNull(); // west > east
    expect(parseBbox('-120,49,-110,95')).toBeNull();
  });

  it('validates the four inputs with a helpful message', () => {
    expect(validateAoi({ latMin: '49', latMax: '60', lonMin: '-120', lonMax: '-110' })).toEqual({ ok: true, bbox: [-120, 49, -110, 60] });
    expect(validateAoi({ latMin: '', latMax: '60', lonMin: '-120', lonMax: '-110' })).toEqual({ ok: false, error: 'Enter all four coordinates.' });
    expect(validateAoi({ latMin: '61', latMax: '60', lonMin: '-120', lonMax: '-110' })).toEqual({ ok: false, error: 'South latitude must be below north latitude.' });
    expect(validateAoi({ latMin: '49', latMax: '60', lonMin: '-100', lonMax: '-110' })).toEqual({ ok: false, error: 'West longitude must be below east longitude.' });
    expect(validateAoi({ latMin: '49', latMax: '91', lonMin: '-120', lonMax: '-110' })).toEqual({ ok: false, error: 'Latitude must be between -90 and 90.' });
  });

  it('includes Saskatchewan in the SK preset and both prairie provinces east of -110', () => {
    expect(inBbox(55, -105, PRESETS.SK.bbox)).toBe(true);
    expect(inBbox(55, -105, PRESETS.AB.bbox)).toBe(false);
    expect(Object.keys(PRESETS)).toEqual(['CA', 'BC', 'AB', 'SK', 'MB', 'ON', 'QC', 'NT', 'YT']);
  });

  it('builds a bbox from two dragged corners in any order', () => {
    expect(bboxFromCorners([-110, 60], [-120, 49])).toEqual([-120, 49, -110, 60]);
  });

  it('formats for display', () => {
    expect(formatBbox([-120, 49, -110.5, 60])).toBe('49.00°N to 60.00°N, 120.00°W to 110.50°W');
  });

  it('null bbox means everywhere', () => {
    expect(inBbox(10, 10, null)).toBe(true);
  });
});

describe('filter', () => {
  const d = decode(payload());
  const since = ANCHOR - 24 * H;

  it('keeps tiers 1-3 that are active in range and inside the AOI', () => {
    const out = filterEvents(d.events, { tiers: new Set([1, 2, 3]), since, until: ANCHOR, bbox: null });
    expect(out.map((e) => e.id)).toEqual(['a', 'b']);
  });

  it('never shows tier 0 in the validated layer', () => {
    const out = filterEvents(d.events, { tiers: new Set([0, 1, 2, 3] as const), since: 0, until: ANCHOR, bbox: null });
    expect(out.map((e) => e.id)).not.toContain('d');
  });

  it('filters by tier and AOI', () => {
    expect(filterEvents(d.events, { tiers: new Set([3]), since: 0, until: ANCHOR, bbox: null }).map((e) => e.id)).toEqual(['a']);
    expect(filterEvents(d.events, { tiers: new Set([1, 2, 3]), since: 0, until: ANCHOR, bbox: PRESETS.SK.bbox }).map((e) => e.id)).toEqual(['b']);
  });

  it('counts tiers', () => {
    expect(tierCounts(d.events.filter((e) => e.tier > 0))).toEqual({ 1: 1, 2: 1, 3: 1 });
  });

  it('bins events into a sparkline over the window', () => {
    const s = sparkline(d.events.filter((e) => e.tier > 0), ANCHOR - 7 * 24 * H, ANCHOR, 7);
    expect(s).toHaveLength(7);
    expect(s.reduce((a, b) => a + b, 0)).toBe(3);
    expect(s[6]).toBe(2);
  });

  it('filters raw detections by time, AOI and confidence', () => {
    const out = filterRaw(d.raw, { since, until: ANCHOR, bbox: null, conf: new Set([2, 3]) });
    expect(out).toHaveLength(4);
  });
});

describe('bell', () => {
  const events = [
    event({ id: 'new-confirmed', tier: 3, firstSeen: ANCHOR - 2 * H }),
    event({ id: 'new-active', tier: 2, firstSeen: ANCHOR - 1 * H }),
    event({ id: 'new-potential', tier: 1, firstSeen: ANCHOR - 1 * H }),
    event({ id: 'old', tier: 3, firstSeen: ANCHOR - 30 * H }),
    event({ id: 'outside', tier: 3, firstSeen: ANCHOR - 1 * H, lat: 45, lon: -75 }),
  ];

  it('first visit: Confirmed and Active first seen in the last 24 h, newest first', () => {
    expect(newAlerts(events, { lastSeen: null, anchor: ANCHOR, bbox: PRESETS.AB.bbox }).map((e) => e.id)).toEqual(['new-active', 'new-confirmed']);
  });

  it('returning visit: only since last seen', () => {
    expect(newAlerts(events, { lastSeen: ANCHOR - 1.5 * H, anchor: ANCHOR, bbox: null }).map((e) => e.id)).toEqual(['new-active', 'outside']);
  });

  it('caps at 20', () => {
    const many = Array.from({ length: 30 }, (_, i) => event({ id: String(i), firstSeen: ANCHOR - i * 60_000 }));
    expect(newAlerts(many, { lastSeen: null, anchor: ANCHOR, bbox: null })).toHaveLength(20);
  });
});

describe('breakdown', () => {
  it('lists contributions then bonuses, and totals to the score', () => {
    const b = describeBreakdown(payload().breakdown.a!, 100);
    expect(b.segments.map((s) => s.label)).toEqual(['VIIRS', 'MODIS', 'Repeat detections', 'Two satellite types agree']);
    expect(b.rawTotal).toBe(115);
    expect(b.capped).toBe(true);
    expect(b.penaltyNote).toBeNull();
  });

  it('explains the heat-source penalty', () => {
    const b = describeBreakdown(payload().breakdown.c!, 42);
    expect(b.penaltyNote).toBe('Known persistent heat source (gas flare, plant or mine): score multiplied by 0.4.');
  });

  it('names the triple-pass bonus plainly', () => {
    expect(describeBreakdown(payload().breakdown.b!, 71).segments.map((s) => s.label)).toContain('Seen on 3+ VIIRS passes');
  });
});

describe('url state', () => {
  it('round-trips', () => {
    const s = { ...DEFAULT_STATE, mode: 'replay' as const, replayId: 'fort-mcmurray-2016', layer: 'raw' as const, range: '12h' as const, tiers: [3, 2] as (1 | 2 | 3)[], aoi: [-120, 49, -110, 60] as [number, number, number, number], selected: 'abc', overlays: ['smoke' as const, 'wind' as const] };
    expect(decodeState(encodeState(s))).toEqual({ ...s, tiers: [2, 3] });
    expect(encodeState(s)).toContain('replay=fort-mcmurray-2016');
    expect(encodeState(s)).toContain('layers=smoke,wind');
  });

  it('defaults when empty and ignores junk', () => {
    expect(decodeState('')).toEqual(DEFAULT_STATE);
    expect(decodeState('?mode=replay&replay=../etc&range=99d&tiers=7,x&aoi=1,2&layer=zzz&layers=nope')).toEqual(DEFAULT_STATE);
  });

  it('accepts all five time ranges', () => {
    for (const r of ['6h', '12h', '24h', '3d', '7d']) expect(decodeState(`?range=${r}`).range).toBe(r);
  });

  it('keeps the default state out of the URL', () => {
    expect(encodeState(DEFAULT_STATE)).toBe('');
  });
});

describe('formatUtcShort', () => {
  it('keeps the month and drops the year', async () => {
    const { formatUtcShort } = await import('./time');
    expect(formatUtcShort(Date.UTC(2016, 4, 7, 9, 35))).toBe('May 7, 09:35');
  });
});

describe('season view in the URL', () => {
  it('round-trips the season view and a season fire', () => {
    const s = { ...DEFAULT_STATE, season: true, seasonFire: '2907f7034a03' };
    expect(encodeState(s)).toBe('?view=season&sfire=2907f7034a03');
    expect(decodeState('?view=season&sfire=2907f7034a03')).toMatchObject({ season: true, seasonFire: '2907f7034a03' });
  });

  it('ignores malformed fire ids and the season view in a replay', () => {
    expect(decodeState('?view=season&sfire=<script>').seasonFire).toBeNull();
    expect(decodeState('?replay=nwt-2023&view=season').season).toBe(false);
  });
});
