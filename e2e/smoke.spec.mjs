import { test, expect } from '@playwright/test';
import { openPage, watchErrors } from './helpers.mjs';

test('the page opens with the default example and one prompt', async ({ page }) => {
  const errors = watchErrors(page);
  await openPage(page);
  await expect(page.locator('#promptBody')).toContainText('# Bootstrap Implementation — acme');
  await expect(page.locator('#oneBadge')).toHaveText('1 prompt');
  for (const lens of ['system', 'arch', 'flow', 'plan']) await page.click(`[data-lens="${lens}"]`);
  expect(errors).toEqual([]);
});
