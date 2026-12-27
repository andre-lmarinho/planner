import fs from 'node:fs';
import { test, expect } from '@playwright/test';
import { openPage, link, TURISTAR, watchErrors } from './helpers.mjs';

test('the page opens with the default example and one prompt', async ({ page }) => {
  const errors = watchErrors(page);
  await openPage(page);
  await expect(page.locator('#promptBody')).toContainText('# Bootstrap Implementation — acme');
  await expect(page.locator('#oneBadge')).toHaveText('1 prompt');
  for (const lens of ['system', 'arch', 'flow', 'plan']) await page.click(`[data-lens="${lens}"]`);
  expect(errors).toEqual([]);
});

test('the header shows the version in package.json, whatever is open', async ({ page }) => {
  const { version } = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  await openPage(page);
  await expect(page.locator('#appVersion')).toHaveText(`v${version}`);
  await openPage(page, { hash: await link('doc', TURISTAR) });
  await expect(page.locator('#appVersion')).toHaveText(`v${version}`);
});
