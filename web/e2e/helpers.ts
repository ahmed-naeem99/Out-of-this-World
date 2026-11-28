import type { Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const replayPath = fileURLToPath(new URL('../public/data/replay/2025-08.json', import.meta.url));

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
  await page.route('**/data/live/latest.json', (r) => r.fulfill({ json: payload }));
  await page.route('**/data/live/meta.json', (r) => r.fulfill({ json: meta }));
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
