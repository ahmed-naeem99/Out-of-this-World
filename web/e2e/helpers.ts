import type { Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const replayPath = fileURLToPath(new URL('../public/data/replays/fort-mcmurray-2016.json', import.meta.url));

/** Serve the replay week as if it were live data generated `ageMinutes` ago. */
export async function serveLive(page: Page, { ageMinutes = 5, empty = false } = {}) {
  const payload = JSON.parse(readFileSync(replayPath, 'utf8'));
  const generated = Date.now() - ageMinutes * 60_000;
  const replayEnd = Date.parse(payload.generated_at);
  payload.t0 += Math.round((generated - replayEnd) / 1000);
  payload.mode = 'live';
  payload.generated_at = new Date(generated).toISOString();
  if (empty) {
    for (const k of Object.keys(payload.events)) payload.events[k] = [];
    for (const k of Object.keys(payload.raw)) payload.raw[k] = [];
    payload.breakdown = {};
  }
  const meta = {
    mode: 'live',
    generated_at: payload.generated_at,
    window: { from: new Date(generated - 8 * 86400_000).toISOString(), to: payload.generated_at },
    bbox: [-141, 41, -52, 84],
    algorithm_version: '2.0.0',
    sensors: [
      { id: 'VIIRS_NOAA20_NRT', label: 'VIIRS NOAA-20', status: 'ok', rows: 10, latest_detection: payload.generated_at, error: null },
      { id: 'VIIRS_SNPP_NRT', label: 'VIIRS S-NPP', status: 'empty', rows: 0, latest_detection: null, error: null },
    ],
    events: payload.events.id.length,
  };
  await page.route('**/data/live/latest.json*', (r) => r.fulfill({ json: payload }));
  await page.route('**/data/live/meta.json*', (r) => r.fulfill({ json: meta }));
  await page.route('**/data/live/wind.json*', (r) => r.fulfill({ status: 404, body: '' }));
}

export const watchErrors = (page: Page) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  return errors;
};

export async function count(page: Page) {
  await page.locator('.app[data-ready="true"]').waitFor();
  return Number((await page.locator('.count').first().innerText()).replace(/,/g, ''));
}

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');

/** Stub the third-party services so tests are deterministic and offline-safe. */
export async function stubServices(page: Page) {
  const hours = Array.from({ length: 49 }, (_, i) => new Date(Date.now() + (i - 1) * 3_600_000).toISOString().slice(0, 13) + ':00');
  const day = Array.from({ length: 24 }, (_, i) => `2016-05-03T${String(i).padStart(2, '0')}:00`);
  const wx = (times: string[]) => ({ hourly: { time: times, temperature_2m: times.map(() => 30), relative_humidity_2m: times.map(() => 21),
    wind_speed_10m: times.map(() => 25), wind_gusts_10m: times.map(() => 60), wind_direction_10m: times.map(() => 225) } });
  await page.route('**://archive-api.open-meteo.com/**', (r) => r.fulfill({ json: wx(day) }));
  await page.route('**://api.open-meteo.com/**', (r) => r.fulfill({ json: wx(hours) }));
  await page.route('**://air-quality-api.open-meteo.com/**', (r) => r.fulfill({ json: { hourly: { time: hours, pm2_5: hours.map(() => 20) } } }));
  await page.route('**://cwfis.cfs.nrcan.gc.ca/**', (r) =>
    r.request().url().includes('GetFeatureInfo')
      ? r.fulfill({ json: { features: [{ properties: { FDR: 3, Label_CFFDRS_FBP_Fuel_Type: 'C-2 Boreal Spruce' } }] } })
      : r.fulfill({ body: PNG, contentType: 'image/png' }));
  await page.route('**://geo.weather.gc.ca/**', (r) => r.fulfill({ body: PNG, contentType: 'image/png' }));
  await page.route('**://gibs.earthdata.nasa.gov/**', (r) => r.fulfill({ body: PNG, contentType: 'image/png' }));
}

/** Serve a small season file (two fires; the larger one still on the live map). */
export async function serveSeason(page: Page) {
  const fires = {
    id: ['aaaaaaaaaaa1', 'bbbbbbbbbbb2'], lat: [56.37, 49.77], lon: [-110.95, -94.49],
    first_seen: [1_777_600_000, 1_777_800_000], last_seen: [1_778_100_000, 1_777_900_000], tier: [3, 2], score: [100, 77],
    n_det: [4998, 12], frp: [3693.5, null], area_ha: [224700, 540], place: ['11 km SE of Anzac, AB', '35 km N of Kenora, ON'],
    prov: ['AB', 'ON'], live: [null, null], record: [{ fire_id: 'MWF009', name: null, agency: 'AB', size_ha: 589552 }, null],
  };
  await page.route('**/data/season/index.json*', (r) => r.fulfill({ json: [{ year: 2026, fires: 2 }] }));
  await page.route('**/data/season/2026.json*', (r) => r.fulfill({ json: { version: 1, year: 2026, tracked_since: '2026-11-20T00:00:00Z', fires } }));
}
