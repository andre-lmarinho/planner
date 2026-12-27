import fs from 'node:fs';
import { expect, link, openPage, test, TURISTAR } from './helpers.mjs';

test('the page opens with the default example and one prompt', async ({ page }) => {
  await openPage(page);
  await expect(page.locator('#promptBody')).toContainText('# Bootstrap Implementation — acme');
  await expect(page.locator('#oneBadge')).toHaveText('1 prompt');
  for (const lens of ['system', 'arch', 'flow', 'plan']) await page.click(`[data-lens="${lens}"]`);
});

test('the header shows the version in package.json, whatever is open', async ({ page }) => {
  const { version } = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  await openPage(page);
  await expect(page.locator('#appVersion')).toHaveText(`v${version}`);
  await openPage(page, { hash: await link('doc', TURISTAR) });
  await expect(page.locator('#appVersion')).toHaveText(`v${version}`);
});

test('the system map frames a platform around its pieces, and shows what was deferred', async ({ page }) => {
  await openPage(page, { hash: await link('doc', TURISTAR) });
  await expect(page.locator('#gSystem .plabel')).toHaveText('Supabase · platform');
  const frame = await page.locator('#gSystem .pframe').boundingBox();
  for (const id of ['supabase-auth', 'supabase-db', 'supabase-realtime']) {
    const box = await page.locator(`#gSystem .n[data-id="${id}"]`).boundingBox();
    expect(box.x).toBeGreaterThan(frame.x);
    expect(box.y + box.height).toBeLessThan(frame.y + frame.height);
  }
  await expect(page.locator('#gSystem .n[data-id="supabase"]')).toHaveCount(0);
  await expect(page.locator('#gSystem .n[data-id="offline-store"]')).toHaveClass(/st-defer/);
});

test('hovering a block of the prompt lights what it is about, in every lens that shows it', async ({ page }) => {
  await openPage(page);
  const block = page.locator('#promptBody [data-refs="db"]').first();
  for (const [lens, node] of [
    ['arch', '#gNodes .n[data-id="db"]'],
    ['plan', '#gNodes .n[data-id="db"]'],
    ['system', '#gSystem .n[data-id="database"]'],
  ]) {
    await page.click(`[data-lens="${lens}"]`);
    await block.hover();
    await expect(page.locator(node)).toHaveClass(/\bhl\b/);
    await expect(page.locator('#cv')).toHaveClass(/focus/);
    await page.locator('h1, header').first().hover();
    await expect(page.locator('#cv')).not.toHaveClass(/focus/);
  }
});

test('lighting one piece dims every other, the deferred ones too', async ({ page }) => {
  await openPage(page, { hash: await link('doc', TURISTAR, true) });
  await page.locator('#gSystem .n[data-id="posthog"]').click();
  const opacity = (id) => page.locator(`#gSystem .n[data-id="${id}"]`).evaluate((el) => +getComputedStyle(el).opacity);
  await expect.poll(() => opacity('wikidata')).toBeCloseTo(0.16);
  await expect.poll(() => opacity('offline-store')).toBeCloseTo(0.16);
});
