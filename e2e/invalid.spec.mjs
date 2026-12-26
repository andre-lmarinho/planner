import { test, expect } from '@playwright/test';
import { openPage, link, saved, state, TURISTAR, watchErrors } from './helpers.mjs';

const DOC_KEY = 'bootstrap-planner.document.v1';
const edit = (fn) => { const d = JSON.parse(TURISTAR); fn(d); return JSON.stringify(d); };
const BROKEN = {
  'unknown piece kind': edit((d) => { d.pieces[0].kind = 'library'; }),
  'unknown app role': edit((d) => { d.pieces.find((p) => p.app).app.role = 'daemon'; }),
  'requirement without text': edit((d) => { delete d.requirements[0].text; }),
  'requirement without acceptance': edit((d) => { delete d.requirements[0].acceptance; }),
  'decision without subject': edit((d) => { delete d.decisions[0].subject; }),
  'pieces not a list': edit((d) => { d.pieces = {}; }),
  'unknown status': edit((d) => { d.pieces[0].status = 'maybe'; }),
  'unknown outcome': edit((d) => { d.decisions[0].outcome = 'approve'; }),
  'unknown priority': edit((d) => { d.requirements[0].priority = 'high'; }),
  'unknown connection kind': edit((d) => { d.connections[0].kind = 'talks'; }),
};
const GOOD = (await import('../src/model/serialize.ts')).serialize(JSON.parse(TURISTAR));

async function importFile(page, name, text) {
  await page.setInputFiles('#fileInput', { name, mimeType: 'application/json', buffer: Buffer.from(text) });
}

for (const [name, text] of Object.entries(BROKEN)) {
  test(`importing a document with ${name} keeps the saved work`, async ({ page }) => {
    const errors = watchErrors(page);
    await openPage(page, { storage: { [DOC_KEY]: GOOD } });
    expect((await state(page)).name).toBe('Turistar');
    await importFile(page, 'broken.architecture.json', text);
    await expect(page.locator('#toast')).toContainText('Invalid architecture.json:');
    expect((await saved(page)).doc).toBe(GOOD);
    await page.reload();
    await page.waitForFunction(() => window.__planner && window.__planner.state.plan);
    expect((await state(page)).name).toBe('Turistar');
    expect(errors).toEqual([]);
  });
}

test('a broken document in a link changes nothing', async ({ page }) => {
  await openPage(page, { storage: { [DOC_KEY]: GOOD } });
  await page.evaluate((h) => { location.hash = h; }, await link('doc', BROKEN['unknown outcome']));
  await expect(page.locator('#toast')).toContainText('Could not open the link: decisions[0]');
  expect((await saved(page)).doc).toBe(GOOD);
});

test('unreadable saved work opens the form, is kept and can be downloaded', async ({ page }) => {
  const errors = watchErrors(page);
  await openPage(page, { storage: { [DOC_KEY]: BROKEN['unknown piece kind'] } });
  expect((await state(page)).source).toBe('form');
  await expect(page.locator('#savedbar')).toBeVisible();
  await expect(page.locator('#savedbar')).toContainText('pieces[0] (biome).kind');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-savedget]')]);
  expect(dl.suggestedFilename()).toBe('unreadable-architecture.json');
  expect(await (await import('node:fs')).promises.readFile(await dl.path(), 'utf8')).toBe(BROKEN['unknown piece kind']);
  // a valid link still opens
  await page.evaluate((h) => { location.hash = h; }, await link('doc', GOOD));
  await expect.poll(async () => (await state(page)).name).toBe('Turistar');
  await page.reload();
  await expect(page.locator('#savedbar')).toBeVisible();
  expect(errors).toEqual([]);
});

test('a broken saved configuration opens the example and is kept', async ({ page }) => {
  await openPage(page, { storage: { 'bootstrap-planner.config.v3': JSON.stringify({ apps: [{ id: 'a1', name: 'web', kind: 'robot' }] }) } });
  expect((await state(page)).name).toBe('acme');
  await expect(page.locator('#savedbar')).toContainText('apps[0].kind');
});
