import { afterEach, describe, expect, it, vi } from 'vitest';
import { compass, fetchConditions, fetchDanger, fetchFuel, fetchSmoke, smokeLabel } from './context';
import { ageColor, destination, histogram, pixelRadiusZ0, spreadArrow, toGrid, windAt } from './mapgeo';

const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
afterEach(() => vi.restoreAllMocks());

describe('mapgeo', () => {
  it('colours detections by age: white-hot when new, dark red after days', () => {
    expect(ageColor(0)).toBe('#fff6c2');
    expect(ageColor(180)).toBe('#ffd23f');
    expect(ageColor(60 * 30)).toBe('#d9341c');
    expect(ageColor(60 * 24 * 8)).toBe('#3d1410');
  });

  it('sizes a 375 m pixel correctly at zoom 10 near Fort McMurray', () => {
    const r0 = pixelRadiusZ0(56.7, 0.375);
    const metersPerPx = (40075016.686 / 512 / 2 ** 10) * Math.cos((56.7 * Math.PI) / 180);
    expect(r0 * 2 ** 10 * 2 * metersPerPx).toBeCloseTo(375, 0);
  });

  it('moves along a bearing', () => {
    const [lon, lat] = destination(55, -115, 0, 111.2);
    expect(lat).toBeCloseTo(56, 1);
    expect(lon).toBeCloseTo(-115, 5);
  });

  it('builds a spread arrow whose tip points along the bearing', () => {
    const a = spreadArrow(55, -115, 90, 10);
    const tip = a.head[0]!;
    expect(tip[0]).toBeGreaterThan(-115);
    expect(tip[1]).toBeCloseTo(55, 1);
    expect(a.head).toHaveLength(4);
  });

  it('bins detections for the timeline', () => {
    const items = [{ t: 0 }, { t: 5 }, { t: 9 }, { t: 10 }, { t: 11 }];
    expect(histogram(items, 0, 10, 2)).toEqual([1, 3]); // 11 is outside; 10 falls in the last bin
  });

  it('interpolates wind on the pipeline grid', () => {
    const g = toGrid({ lat: [50, 50, 54, 54], lon: [-110, -106, -110, -106], u: [0, 4, 0, 4], v: [2, 2, 2, 2], time: 'x' })!;
    expect(windAt(g, 52, -108)).toEqual([2, 2]);
    expect(windAt(g, 60, -108)).toBeNull();
  });
});

describe('context', () => {
  it('reads live weather at the nearest hour plus a 3-hourly wind outlook', async () => {
    const now = Date.UTC(2026, 10, 29, 2, 10);
    vi.spyOn(Date, 'now').mockReturnValue(now);
    const times = Array.from({ length: 26 }, (_, i) => new Date(Date.UTC(2026, 10, 29, 1 + i)).toISOString().slice(0, 16));
    const f = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      ok({ hourly: {
        time: times,
        temperature_2m: times.map((_, i) => i),
        relative_humidity_2m: times.map(() => 30),
        wind_speed_10m: times.map((_, i) => 10 + i),
        wind_gusts_10m: times.map(() => 40),
        wind_direction_10m: times.map(() => 270),
      } }),
    );
    const c = await fetchConditions(56.7, -111.4);
    expect(String(f.mock.calls[0]![0])).toContain('api.open-meteo.com');
    expect(c).toMatchObject({ temperature: 1, humidity: 30, windKmh: 11, gustKmh: 40, windFrom: 270, historical: false });
    expect(c.outlook).toHaveLength(8);
    expect(c.outlook[1]![1]).toBe(14);
  });

  it('uses the weather archive for a past fire', async () => {
    const times = Array.from({ length: 24 }, (_, i) => `2016-05-03T${String(i).padStart(2, '0')}:00`);
    const f = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      ok({ hourly: { time: times, temperature_2m: times.map(() => 30), relative_humidity_2m: times.map(() => 21),
        wind_speed_10m: times.map(() => 20), wind_gusts_10m: times.map(() => null), wind_direction_10m: times.map(() => 225) } }),
    );
    const c = await fetchConditions(56.7, -111.4, Date.UTC(2016, 4, 3, 22));
    expect(String(f.mock.calls[0]![0])).toContain('archive-api.open-meteo.com');
    expect(String(f.mock.calls[0]![0])).toContain('start_date=2016-05-03');
    expect(c).toMatchObject({ temperature: 30, humidity: 21, gustKmh: null, historical: true, time: '2016-05-03T22:00Z' });
  });

  it('summarises the smoke forecast', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      ok({ hourly: { time: ['2026-11-29T00:00', '2026-11-29T01:00', '2026-11-29T02:00'], pm2_5: [8, 62, 20] } }),
    );
    const s = await fetchSmoke(56.7, -111.4);
    expect(s).toMatchObject({ now: 8, peak: 62, peakTime: '2026-11-29T01:00Z' });
    expect(smokeLabel(8)).toBe('Clean air');
    expect(smokeLabel(62)).toBe('Very smoky: limit time outside');
  });

  it('maps the national fire danger rating, and says nothing off season', async () => {
    const f = vi.spyOn(globalThis, 'fetch');
    f.mockResolvedValueOnce(ok({ features: [{ properties: { FDR: 3 } }] }));
    expect(await fetchDanger(56.7, -111.4)).toBe('Very high');
    f.mockResolvedValueOnce(ok({ features: [{ properties: { FDR: -3.4e38 } }] }));
    expect(await fetchDanger(56.7, -111.4)).toBeNull();
  });

  it('reads the fuel type', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(ok({ features: [{ properties: { Label_CFFDRS_FBP_Fuel_Type: 'C-2 Boreal Spruce' } }] }));
    expect(await fetchFuel(56.7, -111.4)).toBe('C-2 Boreal Spruce');
  });

  it('names compass directions', () => {
    expect(compass(0)).toBe('N');
    expect(compass(225)).toBe('SW');
    expect(compass(359)).toBe('N');
  });
});
