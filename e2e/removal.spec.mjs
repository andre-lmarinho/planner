import { expect, link, openPage, prs, test, TURISTAR } from './helpers.mjs';

test('a piece is marked for removal with what falls without it, and can be kept after all', async ({ page }) => {
  await openPage(page, { hash: await link('doc', TURISTAR) });
  await page.click('[data-remopen]');
  await page.selectOption('[data-remf="piece"]', 'supabase-realtime');
  await expect(page.locator('.propose .cmp')).toContainText('1 requirement falls');
  await page.selectOption('[data-remf="piece"]', 'wikidata');
  await expect(page.locator('.propose .cmp')).toContainText('No requirement falls without it.');
  await page.fill('[data-remf="reason"]', 'Covers come from the publisher feed.');
  await page.click('[data-remgo]');
  expect(await prs(page)).toEqual(['Remove Wikidata']);
  await page.click('[data-unremove]');
  await expect(page.locator('#promptBody')).toContainText('No change is planned');
});
