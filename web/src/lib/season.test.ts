import { describe, expect, it } from 'vitest';
import { decodeSeason, type SeasonFire } from '../data/season';
import { formatHa, summarize, weekStart } from './seasonStats';

const fire = (o: Partial<SeasonFire> = {}): SeasonFire => ({
  id: 'a', lat: 55, lon: -115, firstSeen: Date.UTC(2026, 6, 8), lastSeen: Date.UTC(2026, 6, 9), tier: 3, score: 90,
  nDet: 10, frp: 20, areaHa: 100, place: 'near X, AB', prov: 'AB', live: null, record: null, ...o,
});

describe('season data', () => {
  it('decodes the published columns', () => {
    const s = decodeSeason({
      version: 1, year: 2026, tracked_since: '2026-11-20T00:00:00Z',
      fires: {
        id: ['a'], lat: [55], lon: [-115], first_seen: [1_783_000_000], last_seen: [1_783_100_000], tier: [3], score: [92],
        n_det: [40], frp: [null], area_ha: [547], place: ['near X, AB'], prov: ['AB'], live: ['e1'],
        record: [{ fire_id: 'MWF009', name: null, agency: 'AB', size_ha: 589552 }],
      },
    });
    expect(s.trackedSince).toBe(Date.parse('2026-11-20T00:00:00Z'));
    expect(s.fires[0]).toMatchObject({ id: 'a', firstSeen: 1_783_000_000_000, frp: null, areaHa: 547, live: 'e1' });
    expect(s.fires[0]!.record?.fire_id).toBe('MWF009');
  });

  it('rejects an unknown version', () => {
    expect(() => decodeSeason({ version: 2 } as never)).toThrow(/version/);
  });
});

describe('season summary', () => {
  it('totals fires, confirmed fires and pixel area', () => {
    const s = summarize([fire(), fire({ id: 'b', tier: 2, areaHa: 50 })]);
    expect(s).toMatchObject({ fires: 2, confirmed: 1, areaHa: 150 });
  });

  it('bins fires by the week they started, filling quiet weeks', () => {
    const s = summarize([
      fire({ firstSeen: Date.UTC(2026, 6, 6, 12) }), // Monday Jul 6
      fire({ id: 'b', tier: 1, firstSeen: Date.UTC(2026, 6, 12, 23) }), // Sunday, same week
      fire({ id: 'c', tier: 2, firstSeen: Date.UTC(2026, 6, 21) }), // two weeks later
    ]);
    expect(s.weeks.map((w) => [new Date(w.start).toISOString().slice(0, 10), w.t1, w.t2, w.t3])).toEqual([
      ['2026-07-06', 1, 0, 1],
      ['2026-07-13', 0, 0, 0],
      ['2026-07-20', 0, 1, 0],
    ]);
  });

  it('ranks provinces by number of fires', () => {
    const s = summarize([fire(), fire({ id: 'b', prov: 'BC' }), fire({ id: 'c', prov: 'BC', areaHa: 5 }), fire({ id: 'd', prov: null })]);
    expect(s.provinces).toEqual([
      { prov: 'BC', fires: 2, areaHa: 105 },
      { prov: 'AB', fires: 1, areaHa: 100 },
      { prov: 'Other', fires: 1, areaHa: 100 },
    ]);
  });

  it('weeks start on Monday (UTC)', () => {
    expect(new Date(weekStart(Date.UTC(2026, 11, 6, 22))).toISOString().slice(0, 10)).toBe('2026-11-30');
  });

  it('formats areas compactly', () => {
    expect(formatHa(547)).toBe('547 ha');
    expect(formatHa(589_552)).toBe('590k ha');
  });
});
