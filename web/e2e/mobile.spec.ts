import { expect, test } from '@playwright/test';
import { count } from './helpers';

test('mobile: compact header, collapsed sheet that expands', async ({ page }) => {
  await page.goto('./?mode=replay');
  await expect(page.getByText('fires in view')).toBeVisible();
  expect(await count(page)).toBeGreaterThan(500);
  await expect(page.getByRole('radio', { name: '7 days' })).toBeHidden();
  await page.getByRole('button', { name: 'Expand panel' }).click();
  await expect(page.getByRole('radio', { name: '7 days' })).toBeAttached();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});
