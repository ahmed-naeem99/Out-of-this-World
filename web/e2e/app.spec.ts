import { expect, test } from '@playwright/test';
import { count, serveLive, watchErrors } from './helpers';

test('replay loads real fires with the replay banner', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('./?mode=replay');
  await expect(page.getByText('fires in view')).toBeVisible();
  expect(await count(page)).toBeGreaterThan(500);
  await expect(page.getByRole('status').filter({ hasText: 'Replaying the Aug 10–17, 2025 fire week' })).toBeVisible();
  await expect(page.locator('canvas.maplibregl-canvas')).toBeVisible();
  expect(errors).toEqual([]);
});

test('a fire from the bell opens its score breakdown', async ({ page }) => {
  await page.goto('./?mode=replay');
  expect(await count(page)).toBeGreaterThan(0);
  await page.getByRole('button', { name: /new alert/ }).click();
  await page.getByRole('menuitem').first().click();
  const drawer = page.getByRole('complementary', { name: 'Fire details' });
  await expect(drawer).toBeVisible();
  await expect(drawer.getByRole('list', { name: 'Score breakdown' }).getByRole('listitem').first()).toContainText('VIIRS');
  await expect(page).toHaveURL(/fire=/);
  await drawer.getByRole('button', { name: 'Close details' }).click();
  await expect(drawer).toBeHidden();
});

test('region preset narrows the count and is shareable', async ({ page }) => {
  await page.goto('./?mode=replay');
  await expect(page.getByText('fires in view')).toBeVisible();
  const all = await count(page);
  await page.getByLabel('Region').selectOption('SK');
  await expect(page).toHaveURL(/aoi=-110,49,-101.3,60/);
  const sk = await count(page);
  expect(sk).toBeGreaterThan(0); // Saskatchewan is no longer cut off (AUDIT C2)
  expect(sk).toBeLessThan(all);
  await page.reload();
  expect(await count(page)).toBe(sk);
});

test('typed coordinates are validated', async ({ page }) => {
  await page.goto('./?mode=replay');
  await page.getByRole('button', { name: 'Enter coordinates' }).click();
  await page.getByLabel('South').fill('60');
  await page.getByLabel('North').fill('50');
  await page.getByLabel('West').fill('-120');
  await page.getByLabel('East').fill('-110');
  await page.getByRole('button', { name: 'Apply area' }).click();
  await expect(page.getByRole('alert')).toHaveText('South latitude must be below north latitude.');
});

test('drawing a box on the map sets the area', async ({ page }) => {
  await page.goto('./?mode=replay');
  await expect(page.getByText('fires in view')).toBeVisible();
  await page.getByRole('button', { name: 'Draw on map' }).click();
  const box = (await page.locator('.map').boundingBox())!;
  await page.mouse.move(box.x + 600, box.y + 250);
  await page.mouse.down();
  await page.mouse.move(box.x + 800, box.y + 450, { steps: 8 });
  await page.mouse.up();
  await expect(page).toHaveURL(/aoi=/);
  await expect(page.getByRole('button', { name: 'Clear area' })).toBeVisible();
});

test('raw layer shows unfiltered detections on a dark theme', async ({ page }) => {
  await page.goto('./?mode=replay');
  await page.getByRole('radio', { name: 'Raw detections' }).check({ force: true });
  await expect(page.getByText('detections in view')).toBeVisible();
  expect(await count(page)).toBeGreaterThan(10000);
  await expect(page.locator('.app')).toHaveClass(/theme-raw/);
  // switching back and forth swaps basemap styles; the app must survive it (regression)
  await page.getByRole('radio', { name: 'Validated fires' }).check({ force: true });
  await page.getByRole('radio', { name: 'Raw detections' }).check({ force: true });
  await page.getByRole('radio', { name: 'Satellite' }).check({ force: true });
  await expect(page.getByText('detections in view')).toBeVisible();
});

test('live data shows freshness, and stale data says so', async ({ page }) => {
  await serveLive(page, { ageMinutes: 7 });
  await page.goto('./');
  await expect(page.getByRole('button', { name: /^Live, Updated 7 min ago/ })).toBeVisible();
  await page.unroute('**/data/live/*');
  await serveLive(page, { ageMinutes: 300 });
  await page.reload();
  await expect(page.getByRole('button', { name: /^Data delayed/ })).toBeVisible();
  await page.getByRole('button', { name: /^Data delayed/ }).click();
  await expect(page.getByRole('dialog', { name: 'Satellite feeds' })).toContainText('VIIRS S-NPP');
});

test('quiet live season points to the replay', async ({ page }) => {
  await serveLive(page, { empty: true });
  await page.goto('./');
  await expect(page.getByText(/No validated fires in this area/)).toBeVisible();
  await page.getByRole('button', { name: 'Show the Aug 2025 replay' }).click();
  await expect(page).toHaveURL(/mode=replay/);
  await expect(page.getByRole('status').filter({ hasText: 'Replaying' })).toBeVisible();
  expect(await count(page)).toBeGreaterThan(500);
});

test('bell badge clears once opened and stays cleared', async ({ page }) => {
  await page.goto('./?mode=replay');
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
  await page.goto('./?mode=replay');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Skip to filters' })).toBeFocused();
});
