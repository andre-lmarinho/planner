import fs from 'node:fs';
import {
  CONFIG_KEY,
  DOC_KEY,
  expect,
  importFile,
  link,
  openLink,
  openPage,
  reopen,
  saved,
  state,
  test,
  TURISTAR,
  turistarWith,
} from './helpers.mjs';

const BROKEN = turistarWith((d) => {
  d.pieces[0].kind = 'library';
});

test('importing a broken document says what is wrong and keeps the saved work', async ({ page }) => {
  await openPage(page, { storage: { [DOC_KEY]: TURISTAR } });
  await importFile(page, BROKEN);
  await expect(page.locator('#toast')).toContainText('Invalid architecture.json: pieces[0] (biome).kind');
  expect((await saved(page)).doc).toBe(TURISTAR);
  expect((await state(page)).name).toBe('Turistar');
});

test('a broken document in a link changes nothing', async ({ page }) => {
  await openPage(page, { storage: { [DOC_KEY]: TURISTAR } });
  await openLink(page, 'doc', BROKEN);
  await expect(page.locator('#toast')).toContainText('Could not open the link: pieces[0]');
  expect((await saved(page)).doc).toBe(TURISTAR);
});

test('a read-only link that does not open leaves the saved work open and editable', async ({ page }) => {
  await openPage(page, { storage: { [DOC_KEY]: TURISTAR }, hash: await link('doc', BROKEN, true) });
  await expect(page.locator('#toast')).toContainText('Could not open the link: pieces[0]');
  expect(await state(page)).toEqual({ source: 'document', readOnly: false, name: 'Turistar' });
  await expect(page.locator('#readbar')).toBeHidden();
  expect(page.url()).not.toContain('#');
});

test('unreadable saved work opens the form, and is kept for download until it is discarded', async ({ page }) => {
  await openPage(page, { storage: { [DOC_KEY]: BROKEN } });
  expect((await state(page)).source).toBe('form');
  await expect(page.locator('#savedbar')).toContainText('pieces[0] (biome).kind');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-savedget]')]);
  expect(dl.suggestedFilename()).toBe('unreadable-architecture.json');
  expect(fs.readFileSync(await dl.path(), 'utf8')).toBe(BROKEN);
  await openLink(page, 'doc', TURISTAR);
  await expect.poll(async () => (await state(page)).name).toBe('Turistar');
  await reopen(page);
  await expect(page.locator('#savedbar')).toBeVisible();
  page.on('dialog', (d) => d.accept());
  await page.click('[data-saveddrop]');
  await expect(page.locator('#savedbar')).toBeHidden();
});

test('a broken saved configuration opens the example and is kept', async ({ page }) => {
  await openPage(page, {
    storage: { [CONFIG_KEY]: JSON.stringify({ apps: [{ id: 'a1', name: 'web', kind: 'robot' }] }) },
  });
  expect((await state(page)).name).toBe('acme');
  await expect(page.locator('#savedbar')).toContainText('"robot" is not one of');
});
