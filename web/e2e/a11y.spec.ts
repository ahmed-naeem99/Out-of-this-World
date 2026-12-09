import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { serveLive, serveSeason, stubServices } from './helpers';

// WCAG 2.1 A/AA plus axe best practices, on each main view. The map canvas is excluded:
// the same information is available as text in the panels.
const scan = async (page: Page) =>
  (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice']).exclude('.maplibregl-canvas').analyze())
    .violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);

test.beforeEach(async ({ page }) => {
  await stubServices(page);
  await serveLive(page);
  await serveSeason(page);
});

test('live map, layers and status have no accessibility violations', async ({ page }) => {
  await page.goto('./');
  await page.locator('.app[data-ready="true"]').waitFor();
  expect(await scan(page)).toEqual([]);
  await page.getByRole('button', { name: /^Layers/ }).click();
  expect(await scan(page)).toEqual([]);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: /^Live/ }).click();
  expect(await scan(page)).toEqual([]);
});

test('fire panel and raw layer have no accessibility violations', async ({ page }) => {
  await page.goto('./?layer=raw');
  await page.locator('.app[data-ready="true"]').waitFor();
  expect(await scan(page)).toEqual([]);
  await page.goto('./');
  await page.locator('.app[data-ready="true"]').waitFor();
  await page.getByRole('button', { name: /new alert/ }).click();
  await page.getByRole('menuitem').first().click();
  await expect(page.getByRole('complementary', { name: 'Fire details' })).toBeVisible();
  expect(await scan(page)).toEqual([]);
});

test('this season has no accessibility violations', async ({ page }) => {
  await page.goto('./?view=season');
  await expect(page.getByRole('region', { name: 'This season' })).toContainText('Largest fires');
  expect(await scan(page)).toEqual([]);
});
