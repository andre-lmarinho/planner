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

const OTHER = JSON.stringify({
  name: 'other',
  apps: [{ id: 'a1', name: 'web', kind: 'web', eco: 'ts', framework: 'nextjs' }],
});

/** Answers the next confirmation with `accept` and returns its text. */
function answer(page, accept) {
  return new Promise((resolve) =>
    page.once('dialog', async (d) => {
      const m = d.message();
      accept ? await d.accept() : await d.dismiss();
      resolve(m);
    }),
  );
}

test('import: cancelling keeps everything as it was', async ({ page }) => {
  await openPage(page, { storage: { [DOC_KEY]: TURISTAR } });
  const asked = answer(page, false);
  await importFile(page, OTHER);
  expect(await asked).toContain('replaces the architecture “Turistar”');
  await expect(page.locator('#toast')).toContainText('Nothing replaced');
  expect((await state(page)).name).toBe('Turistar');
  expect((await saved(page)).doc).toBe(TURISTAR);
  await expect(page.locator('#prevbar')).toBeHidden();
});

test('import: confirming keeps the previous work, and restoring swaps them back', async ({ page }) => {
  await openPage(page, { storage: { [DOC_KEY]: TURISTAR } });
  const asked = answer(page, true);
  await importFile(page, OTHER);
  await asked;
  await expect.poll(async () => (await state(page)).name).toBe('other');
  await expect(page.locator('#prevbar')).toContainText('architecture “Turistar” you replaced is kept');
  await reopen(page);
  await expect(page.locator('#prevbar')).toBeVisible();
  await page.click('[data-prevrestore]');
  await expect.poll(async () => (await state(page)).name).toBe('Turistar');
  expect((await saved(page)).doc).toBe(TURISTAR);
  await expect(page.locator('#prevbar')).toContainText('configuration “other” you replaced is kept');
});

test('nothing to lose: the untouched example is replaced without asking', async ({ page }) => {
  let asked = false;
  page.on('dialog', (d) => {
    asked = true;
    d.dismiss();
  });
  await openPage(page);
  await openLink(page, 'doc', TURISTAR);
  await expect.poll(async () => (await state(page)).name).toBe('Turistar');
  await page.click('#btnReset');
  expect(asked).toBe(true); // the Turistar is work now
  asked = false;
  await openPage(page);
  await page.click('#btnReset');
  expect(asked).toBe(false);
});

test('an editable link asks before it replaces saved work; cancelling leaves the address plain', async ({ page }) => {
  await openPage(page, { storage: { [DOC_KEY]: TURISTAR } });
  const asked = answer(page, false);
  await openLink(page, 'config', OTHER);
  expect(await asked).toContain('Opening this link replaces the architecture “Turistar”');
  await expect.poll(async () => (await state(page)).name).toBe('Turistar');
  expect(page.url()).not.toContain('#');
  expect((await saved(page)).doc).toBe(TURISTAR);
});

test('read-only saves nothing; making an editable copy asks, and keeps the previous work', async ({ page }) => {
  let dialogs = 0;
  page.on('dialog', (d) => {
    dialogs++;
    d.dismiss();
  });
  await openPage(page, { storage: { [DOC_KEY]: TURISTAR }, hash: await link('config', OTHER, true) });
  await expect.poll(async () => (await state(page)).readOnly).toBe(true);
  expect(dialogs).toBe(0);
  expect((await saved(page)).doc).toBe(TURISTAR);
  await page.click('[data-editcopy]');
  expect(dialogs).toBe(1);
  expect((await state(page)).readOnly).toBe(true);
  expect((await saved(page)).doc).toBe(TURISTAR);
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
  await openPage(page, { storage: { [DOC_KEY]: TURISTAR } });
  const asked = answer(page, false);
  await page.click('[data-toform]');
  expect(await asked).toContain('Going back to the form replaces the architecture “Turistar”');
  expect((await state(page)).source).toBe('document');
});

test('importing a form over an open document keeps both the document and the form under it', async ({ page }) => {
  const mine = JSON.stringify({ ...JSON.parse(OTHER), name: 'mine' });
  await openPage(page, { storage: { [DOC_KEY]: TURISTAR, [CONFIG_KEY]: mine } });
  const asked = answer(page, true);
  await importFile(page, OTHER);
  expect(await asked).toContain('replaces the architecture “Turistar” and the configuration “mine”');
  await expect.poll(async () => (await state(page)).name).toBe('other');
  await page.click('[data-prevrestore]');
  await expect.poll(async () => (await state(page)).name).toBe('Turistar');
  expect(JSON.parse((await saved(page)).config).name).toBe('mine');
});

test('restoring a document kept with its form keeps the form in use too', async ({ page }) => {
  const mine = JSON.stringify({ ...JSON.parse(OTHER), name: 'mine' });
  page.on('dialog', (d) => d.accept());
  await openPage(page, { storage: { [DOC_KEY]: TURISTAR, [CONFIG_KEY]: mine } });
  await importFile(page, OTHER);
  await expect.poll(async () => (await state(page)).name).toBe('other');
  await page.click('[data-prevrestore]');
  await expect(page.locator('#prevbar')).toContainText('configuration “other” you replaced is kept');
  await page.click('[data-prevrestore]');
  await expect.poll(async () => (await state(page)).name).toBe('other');
});

test('from one read-only link to another, whatever each one shows', async ({ page }) => {
  const mine = JSON.stringify({ ...JSON.parse(OTHER), name: 'mine', strategy: 'per-tech' });
  await openPage(page, { storage: { [CONFIG_KEY]: mine } });
  await page.click('[data-lens="plan"]');
  const open = async (kind, text) => {
    const h = await link(kind, text, true);
    await page.evaluate((x) => {
      location.hash = x;
    }, h);
  };
  await open('doc', TURISTAR);
  await expect(page.locator('body')).toHaveClass(/present/);
  await page.locator('#gSystem .n[data-id="supabase-realtime"]').click();
  await expect(page.locator('#detail')).toBeVisible();
  await open(
    'doc',
    turistarWith((d) => {
      d.project.name = 'Second';
    }),
  );
  await expect.poll(async () => (await state(page)).name).toBe('Second');
  await expect(page.locator('#detail')).toBeHidden(); // it told about the first one
  await open('config', JSON.stringify({ ...JSON.parse(OTHER), strategy: 'single' }));
  await expect.poll(async () => (await state(page)).name).toBe('other');
  await expect(page.locator('body')).not.toHaveClass(/present/);
  expect(JSON.parse((await saved(page)).config).name).toBe('mine');
});

test('a link that cannot be drawn leaves the own work open, editable and saved as it was', async ({ page }) => {
  await openPage(page, {
    storage: {
      [DOC_KEY]: turistarWith((d) => {
        d.project.name = 'mine';
      }),
    },
  });
  await page.evaluate(() =>
    Object.defineProperty(document.getElementById('about'), 'innerHTML', {
      set() {
        throw new Error('no room');
      },
    }),
  );
  await page.evaluate(
    (x) => {
      location.hash = x;
    },
    await link('doc', TURISTAR, true),
  );
  await expect(page.locator('#toast')).toContainText('Could not open it: no room');
  expect(await state(page)).toMatchObject({ name: 'mine', readOnly: false });
  await expect(page.locator('body')).not.toHaveClass(/readonly|present/);
  expect(JSON.parse((await saved(page)).doc).project.name).toBe('mine');
});

test('after looking at the form of a link, an own document still has the own form under it', async ({ page }) => {
  page.on('dialog', (d) => d.accept());
  const mine = JSON.stringify({ ...JSON.parse(OTHER), name: 'mine' });
  await openPage(page, { storage: { [CONFIG_KEY]: mine }, hash: await link('config', OTHER, true) });
  await expect.poll(async () => (await state(page)).name).toBe('other');
  await openLink(page, 'doc', TURISTAR);
  await expect.poll(async () => (await state(page)).name).toBe('Turistar');
  await page.click('[data-toform]');
  await expect.poll(async () => (await state(page)).name).toBe('mine');
});
