import { test, expect } from '@playwright/test';
import { openPage, link, saved, state, TURISTAR } from './helpers.mjs';

const DOC_KEY = 'bootstrap-planner.document.v1';
const GOOD = (await import('../src/model/serialize.ts')).serialize(JSON.parse(TURISTAR));
const OTHER = JSON.stringify({ name: 'other', apps: [{ id: 'a1', name: 'web', kind: 'web', eco: 'ts', framework: 'nextjs' }] });

/** Answers the next confirmation with `accept` and returns its text. */
function answer(page, accept) {
  return new Promise((resolve) => page.once('dialog', async (d) => { const m = d.message(); accept ? await d.accept() : await d.dismiss(); resolve(m); }));
}
const importFile = (page, text) => page.setInputFiles('#fileInput', { name: 'other.bootstrap.json', mimeType: 'application/json', buffer: Buffer.from(text) });

test('import: cancelling keeps everything as it was', async ({ page }) => {
  await openPage(page, { storage: { [DOC_KEY]: GOOD } });
  const asked = answer(page, false);
  await importFile(page, OTHER);
  expect(await asked).toContain('replaces the architecture “Turistar”');
  await expect(page.locator('#toast')).toContainText('Nothing replaced');
  expect((await state(page)).name).toBe('Turistar');
  expect((await saved(page)).doc).toBe(GOOD);
  await expect(page.locator('#prevbar')).toBeHidden();
});

test('import: confirming keeps the previous work, and restoring swaps them back', async ({ page }) => {
  await openPage(page, { storage: { [DOC_KEY]: GOOD } });
  const asked = answer(page, true);
  await importFile(page, OTHER);
  await asked;
  await expect.poll(async () => (await state(page)).name).toBe('other');
  await expect(page.locator('#prevbar')).toContainText('architecture “Turistar” you replaced is kept');
  await page.reload();
  await expect(page.locator('#prevbar')).toBeVisible();
  await page.click('[data-prevrestore]');
  await expect.poll(async () => (await state(page)).name).toBe('Turistar');
  expect((await saved(page)).doc).toBe(GOOD);
  await expect(page.locator('#prevbar')).toContainText('configuration “other” you replaced is kept');
});

test('nothing to lose: the untouched example is replaced without asking', async ({ page }) => {
  let asked = false;
  page.on('dialog', (d) => { asked = true; d.dismiss(); });
  await openPage(page);
  await page.evaluate((h) => { location.hash = h; }, await link('doc', GOOD));
  await expect.poll(async () => (await state(page)).name).toBe('Turistar');
  await page.click('#btnReset');
  expect(asked).toBe(true); // the Turistar is work now
  asked = false;
  await openPage(page);
  await page.click('#btnReset');
  expect(asked).toBe(false);
});

test('an editable link asks before it replaces saved work; cancelling leaves the address plain', async ({ page }) => {
  await openPage(page, { storage: { [DOC_KEY]: GOOD } });
  const asked = answer(page, false);
  await page.evaluate((h) => { location.hash = h; }, await link('config', OTHER));
  expect(await asked).toContain('Opening this link replaces the architecture “Turistar”');
  await expect.poll(async () => (await state(page)).name).toBe('Turistar');
  expect(page.url()).not.toContain('#');
  expect((await saved(page)).doc).toBe(GOOD);
});

test('read-only saves nothing; making an editable copy asks, and keeps the previous work', async ({ page }) => {
  let dialogs = 0;
  page.on('dialog', (d) => { dialogs++; d.dismiss(); });
  await openPage(page, { storage: { [DOC_KEY]: GOOD }, hash: await link('config', OTHER, true) });
  await expect.poll(async () => (await state(page)).readOnly).toBe(true);
  expect(dialogs).toBe(0);
  expect((await saved(page)).doc).toBe(GOOD);
  await page.click('[data-editcopy]');
  expect(dialogs).toBe(1);
  expect((await state(page)).readOnly).toBe(true);
  expect((await saved(page)).doc).toBe(GOOD);
  page.removeAllListeners('dialog');
  const asked = answer(page, true);
  await page.click('[data-editcopy]');
  expect(await asked).toContain('Making an editable copy replaces the architecture “Turistar”');
  await expect.poll(async () => (await state(page)).readOnly).toBe(false);
  expect(JSON.parse((await saved(page)).config).name).toBe('other');
  await page.click('[data-prevrestore]');
  await expect.poll(async () => (await state(page)).name).toBe('Turistar');
});

test('back to the form asks before the document is dropped', async ({ page }) => {
  await openPage(page, { storage: { [DOC_KEY]: GOOD } });
  const asked = answer(page, false);
  await page.click('[data-act="to-form"]');
  expect(await asked).toContain('Going back to the form replaces the architecture “Turistar”');
  expect((await state(page)).source).toBe('document');
});
