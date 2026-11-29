import { expect, test } from '@playwright/test';
import { count, stubServices } from './helpers';

test('mobile: compact header, collapsed sheet that expands, no sideways scroll', async ({ page }) => {
  await stubServices(page);
  await page.goto('./?replay=fort-mcmurray-2016');
  expect(await count(page)).toBeGreaterThan(30);
  await expect(page.getByRole('radio', { name: '7 days' })).toBeHidden();
  await page.getByRole('button', { name: 'Expand panel' }).click();
  await expect(page.getByRole('radio', { name: '7 days' })).toBeAttached();
  await expect(page.getByRole('button', { name: 'Play the time range' })).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});
