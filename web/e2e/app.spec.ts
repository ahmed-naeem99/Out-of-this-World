import { expect, test } from '@playwright/test';
import { count, serveLive, serveSeason, stubServices, watchErrors } from './helpers';

const FM = './?replay=fort-mcmurray-2016';

test.beforeEach(async ({ page }) => stubServices(page));

test('a past fire loads real detections with its story', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto(FM);
  expect(await count(page)).toBeGreaterThan(30);
  await expect(page.getByRole('status').filter({ hasText: 'Fort McMurray, May 2016' })).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'Horse River' })).toBeVisible();
  await expect(page.locator('canvas.maplibregl-canvas')).toBeVisible();
  expect(errors).toEqual([]);
});

test('past fires menu switches between live and history', async ({ page }) => {
  await serveLive(page, { ageMinutes: 5 });
  await page.goto('./');
  await page.getByRole('button', { name: 'Past fires' }).click();
  await page.getByRole('menuitemradio', { name: /Northwest Territories, August 2023/ }).click();
  await expect(page).toHaveURL(/replay=nwt-2023/);
  expect(await count(page)).toBeGreaterThan(30);
  await page.locator('.past').getByRole('button', { name: /Northwest Territories/ }).click();
  await page.getByRole('menuitemradio', { name: /Live now/ }).click();
  await expect(page).not.toHaveURL(/replay=/);
  await expect(page.getByRole('button', { name: /^Live, Updated/ })).toBeVisible();
});

test('opening a fire shows its record, growth, weather and neighbours', async ({ page }) => {
  await page.goto(FM);
  expect(await count(page)).toBeGreaterThan(0);
  await page.getByRole('button', { name: /new alert/ }).click();
  await page.getByRole('menuitem').first().click();
  const drawer = page.getByRole('complementary', { name: 'Fire details' });
  await expect(drawer).toBeVisible();
  await expect(drawer.getByRole('region', { name: 'Official record' })).toBeVisible();
  await expect(drawer.getByRole('list', { name: 'Score breakdown' }).getByRole('listitem').first()).toContainText(/VIIRS|MODIS|Landsat/);
  await expect(drawer.getByRole('heading', { name: 'Weather at the time' })).toBeVisible();
  await expect(drawer.getByText('25 km/h from SW')).toBeVisible();
  await expect(drawer.getByText(/Fuel: C-2 Boreal Spruce/)).toBeVisible();
  await expect(page).toHaveURL(/fire=/);
  await drawer.getByRole('button', { name: 'Close details' }).click();
  await expect(drawer).toBeHidden();
});

test('the Horse River fire is matched to its official record and shows its spread', async ({ page }) => {
  await page.goto(FM);
  expect(await count(page)).toBeGreaterThan(0);
  const id = await page.evaluate(async () => {
    const d = await (await fetch('./data/replays/fort-mcmurray-2016.json')).json();
    const ids: string[] = d.events.id;
    return ids.reduce((a, b) => (d.breakdown[b].detections.length > d.breakdown[a].detections.length ? b : a));
  });
  await page.goto(`${FM}&fire=${id}`);
  const drawer = page.getByRole('complementary', { name: 'Fire details' });
  await expect(drawer.getByRole('region', { name: 'Official record' })).toContainText('MWF009');
  await expect(drawer.getByText(/^Moving/)).toContainText('km/day');
  await expect(drawer.getByRole('img', { name: /Growth over/ })).toBeVisible();
});

test('timeline plays the fire week and can jump back to the latest', async ({ page }) => {
  await page.goto(FM);
  expect(await count(page)).toBeGreaterThan(0);
  await page.getByRole('button', { name: 'Play the time range' }).click();
  await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible();
  await page.waitForTimeout(1500);
  await page.getByRole('button', { name: 'Pause' }).click();
  await expect(page.getByRole('button', { name: 'Jump to latest' })).toBeVisible();
  await page.getByRole('button', { name: 'Jump to latest' }).click();
  await expect(page.getByText('Latest', { exact: true })).toBeVisible();
});

test('time ranges include 6 and 12 hours and each changes the count', async ({ page }) => {
  await page.goto(FM);
  const seven = await count(page);
  for (const r of ['6 hours', '12 hours', '24 hours', '3 days']) {
    await page.getByRole('radio', { name: r }).check({ force: true });
    expect(await count(page)).toBeLessThanOrEqual(seven);
  }
  await expect(page).toHaveURL(/range=3d/);
});

test('map layers turn on and are shareable', async ({ page }) => {
  await serveLive(page, { ageMinutes: 5 });
  const smoke = page.waitForRequest((r) => r.url().includes('geo.weather.gc.ca') && r.url().includes('WildfireSmokePlume'));
  await page.goto('./');
  await page.getByRole('button', { name: /^Layers/ }).click();
  await page.getByRole('switch', { name: /Smoke forecast/ }).check();
  await smoke;
  await page.getByRole('switch', { name: /Wind/ }).check();
  await expect(page).toHaveURL(/layers=smoke,wind/);
  await expect(page.getByRole('button', { name: 'Layers (2 on)' })).toBeVisible();
});

test('region preset narrows the count and is shareable', async ({ page }) => {
  await page.goto(FM);
  const all = await count(page);
  await page.getByLabel('Region').selectOption('SK');
  await expect(page).toHaveURL(/aoi=-110,49,-101.3,60/);
  const sk = await count(page);
  expect(sk).toBeLessThan(all);
  await expect(page.getByLabel('West')).toHaveValue('-110');
  await page.reload();
  expect(await count(page)).toBe(sk);
});

test('typed coordinates are open by default and validated', async ({ page }) => {
  await page.goto(FM);
  await page.getByLabel('South').fill('60');
  await page.getByLabel('North').fill('50');
  await page.getByLabel('West').fill('-120');
  await page.getByLabel('East').fill('-110');
  await page.getByRole('button', { name: 'Apply area' }).click();
  await expect(page.getByRole('alert')).toHaveText('South latitude must be below north latitude.');
});

test('drawing a box on the map sets the area', async ({ page }) => {
  await page.goto(FM);
  expect(await count(page)).toBeGreaterThan(0);
  await page.getByRole('button', { name: 'Draw on map' }).click();
  const box = (await page.locator('.map').boundingBox())!;
  await page.mouse.move(box.x + 650, box.y + 200);
  await page.mouse.down();
  await page.mouse.move(box.x + 850, box.y + 400, { steps: 8 });
  await page.mouse.up();
  await expect(page).toHaveURL(/aoi=/);
  await expect(page.getByRole('button', { name: 'Clear area' })).toBeVisible();
});

test('raw layer shows unfiltered detections and survives basemap swaps', async ({ page }) => {
  await page.goto(FM);
  expect(await count(page)).toBeGreaterThan(0);
  await page.getByRole('radio', { name: 'Raw detections' }).check({ force: true });
  await expect(page.getByText('detections in view')).toBeVisible();
  expect(await count(page)).toBeGreaterThan(1000);
  await expect(page.locator('.app')).toHaveClass(/theme-raw/);
  await page.getByRole('radio', { name: 'Validated fires' }).check({ force: true });
  await page.getByRole('radio', { name: 'Raw detections' }).check({ force: true });
  await page.getByRole('radio', { name: 'Satellite' }).check({ force: true });
  await expect(page.getByText('detections in view')).toBeVisible();
});

test('live data shows freshness, and stale data says so', async ({ page }) => {
  await serveLive(page, { ageMinutes: 7 });
  await page.goto('./');
  await expect(page.getByRole('button', { name: /^Live, Updated 7 min ago/ })).toBeVisible();
  await page.unroute('**/data/live/latest.json*');
  await page.unroute('**/data/live/meta.json*');
  await serveLive(page, { ageMinutes: 300 });
  await page.reload();
  await expect(page.getByRole('button', { name: /^Data delayed/ })).toBeVisible();
  await page.getByRole('button', { name: /^Data delayed/ }).click();
  await expect(page.getByRole('dialog', { name: 'Satellite feeds' })).toContainText('VIIRS S-NPP');
});

test('quiet live season points to a past fire', async ({ page }) => {
  await serveLive(page, { empty: true });
  await page.goto('./');
  await expect(page.getByText(/No validated fires in this area/)).toBeVisible();
  await page.getByRole('button', { name: 'See a past fire: Fort McMurray, May 2016' }).click();
  await expect(page).toHaveURL(/replay=fort-mcmurray-2016/);
  expect(await count(page)).toBeGreaterThan(30);
});

test('bell badge clears once opened and stays cleared', async ({ page }) => {
  await page.goto(FM);
  expect(await count(page)).toBeGreaterThan(0);
  const bell = page.getByRole('button', { name: /new alert/ });
  await expect(bell).toBeVisible();
  await bell.click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'No new alerts' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button', { name: 'No new alerts' })).toBeVisible();
});

test('keyboard users can reach the filters', async ({ page }) => {
  await page.goto(FM);
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Skip to filters' })).toBeFocused();
});

test('this season lists the year and opens a fire that has left the live map', async ({ page }) => {
  const errors = watchErrors(page);
  const missing: string[] = [];
  page.on('response', (r) => r.status() === 404 && missing.push(new URL(r.url()).pathname));
  await serveLive(page);
  await serveSeason(page);
  await page.goto('./');
  await page.getByRole('button', { name: /Past fires/ }).click();
  await page.getByRole('menuitemradio', { name: /This season/ }).click();
  const panel = page.getByRole('region', { name: 'This season' });
  await expect(panel).toContainText('Tracked since Nov 20, 2026.');
  await expect(panel.locator('.season-stats')).toContainText('225k ha');
  await expect(page.getByRole('slider', { name: 'Time shown on the map' })).toHaveCount(0); // no timeline here
  await panel.getByRole('button', { name: /11 km SE of Anzac, AB/ }).click();
  const card = page.getByRole('complementary', { name: 'Season fire' });
  await expect(card).toContainText('MWF009');
  await expect(card).toContainText('No longer on the live map');
  await expect(page).toHaveURL(/view=season&sfire=aaaaaaaaaaa1/);
  await page.reload(); // the link reopens the same fire
  await expect(page.getByRole('complementary', { name: 'Season fire' })).toContainText('11 km SE of Anzac, AB');
  await page.getByRole('button', { name: 'Back to live map' }).click();
  await expect(page).not.toHaveURL(/view=season/);
  // serveLive answers wind.json with a deliberate 404 (no wind field); nothing else may fail
  expect(missing.filter((p) => !p.endsWith('/live/wind.json'))).toEqual([]);
  expect(errors.filter((e) => !e.includes('404'))).toEqual([]);
});
