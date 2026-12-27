import {
  DOC_KEY,
  expect,
  openLink,
  openPage,
  saved,
  serveGithub,
  state,
  test,
  TURISTAR,
  turistarWith,
} from './helpers.mjs';

const RAW = 'https://raw.githubusercontent.com/andre-lmarinho/turistar/HEAD/architecture.json';
const SAVED_DOC = turistarWith((d) => {
  d.project.name = 'My own saved work';
});
const STORAGE = { [DOC_KEY]: SAVED_DOC };

test('opens the architecture.json of a repository read-only, shows where it came from, and leaves the saved work alone', async ({
  page,
}) => {
  const gh = await serveGithub(page, undefined, { hold: true });
  await openPage(page, { hash: 'gh=andre-lmarinho/turistar', storage: STORAGE });
  // While the file is on its way, the loading screen hides the saved work.
  await expect(page.locator('#ghload')).toBeVisible();
  await expect(page.locator('#ghload')).toContainText('Reading architecture.json from andre-lmarinho/turistar');
  gh.release();
  await expect(page.locator('#ghload')).toBeHidden();
  expect(gh.asked).toEqual([RAW]);
  expect(await state(page)).toMatchObject({ source: 'document', readOnly: true, name: 'Turistar' });
  await expect(page.locator('#readbar')).toContainText('from andre-lmarinho/turistar');
  await expect(page.locator('#readbar a')).toHaveAttribute('href', 'https://github.com/andre-lmarinho/turistar');
  expect((await saved(page)).doc).toBe(SAVED_DOC);
  await page.click('#btnShare');
  await expect(page.locator('[data-shurl="gh"]')).toHaveValue(/#gh=andre-lmarinho\/turistar$/);
  await expect(page.locator('[data-shurl="md"]')).toHaveValue(
    /^\[Open the architecture in Architecture Planner\]\(.*#gh=andre-lmarinho\/turistar\)$/,
  );
  await expect(page.locator('[data-shurl="edit"]')).toHaveCount(0);
  expect((await saved(page)).doc).toBe(SAVED_DOC);
});

test('ref and path go into the address of the file', async ({ page }) => {
  const gh = await serveGithub(page);
  await openPage(page, { hash: 'gh=andre-lmarinho/turistar&ref=v2.0&path=docs/architecture.json' });
  await expect(page.locator('#ghload')).toBeHidden();
  expect(gh.asked).toEqual(['https://raw.githubusercontent.com/andre-lmarinho/turistar/v2.0/docs/architecture.json']);
  await expect(page.locator('#readbar')).toContainText('at v2.0');
});

test('a missing file or private repository says so, and the saved work stays', async ({ page }) => {
  await serveGithub(page, { status: 404, body: '404: Not Found' });
  await openPage(page, { hash: 'gh=andre-lmarinho/turistar', storage: STORAGE });
  await expect(page.locator('#ghload [role=alert]')).toContainText('File not found');
  await expect(page.locator('#ghload')).toContainText('The repository may be private');
  await expect(page.locator('#ghload a[href="https://github.com/andre-lmarinho/turistar"]')).toBeVisible();
  expect((await saved(page)).doc).toBe(SAVED_DOC);
});

test('an invalid file names the field', async ({ page }) => {
  await serveGithub(page, {
    body: turistarWith((d) => {
      d.pieces[0].kind = 'library';
    }),
  });
  await openPage(page, { hash: 'gh=andre-lmarinho/turistar', storage: STORAGE });
  await expect(page.locator('#ghload [role=alert]')).toContainText('cannot be opened');
  await expect(page.locator('#ghload')).toContainText('pieces[0] (biome).kind');
  await expect(page.locator('[data-ghretry]')).toHaveCount(0);
  expect((await saved(page)).doc).toBe(SAVED_DOC);
});

test('a network failure offers to try again, and trying again opens it', async ({ page }) => {
  const gh = await serveGithub(page, (n) => (n === 1 ? 'abort' : { body: TURISTAR }));
  await openPage(page, { hash: 'gh=andre-lmarinho/turistar', storage: STORAGE });
  await expect(page.locator('#ghload [role=alert]')).toContainText('GitHub could not be reached');
  await page.click('[data-ghretry]');
  await expect(page.locator('#ghload')).toBeHidden();
  expect(gh.asked.length).toBe(2);
  expect(await state(page)).toMatchObject({ name: 'Turistar', readOnly: true });
  expect((await saved(page)).doc).toBe(SAVED_DOC);
});

test('a bad repository value is refused before anything is fetched', async ({ page }) => {
  const gh = await serveGithub(page);
  await openPage(page, { hash: 'gh=andre-lmarinho/turistar&path=../../x.json' });
  await expect(page.locator('#ghload [role=alert]')).toContainText('This link is not valid');
  expect(gh.asked).toEqual([]);
});

test('another link opened meanwhile takes the place of a loading or failed file', async ({ page }) => {
  const other = JSON.stringify({
    name: 'other',
    apps: [{ id: 'a1', name: 'web', kind: 'web', eco: 'ts', framework: 'nextjs' }],
  });
  page.on('dialog', (d) => d.accept());
  const gh = await serveGithub(page, undefined, { hold: true });
  await openPage(page, { hash: 'gh=andre-lmarinho/turistar' });
  await openLink(page, 'config', other);
  await expect.poll(async () => (await state(page)).name).toBe('other');
  await expect(page.locator('#ghload')).toBeHidden();
  const answered = page.waitForResponse(/raw\.githubusercontent/);
  gh.release();
  await answered;
  await page.waitForTimeout(200);
  expect(await state(page)).toMatchObject({ name: 'other', readOnly: false });
  expect((await saved(page)).doc).toBeNull();
  await page.evaluate(() => {
    location.hash = 'gh=not--valid/x';
  });
  await expect(page.locator('.ghcard.bad')).toBeVisible();
  await openLink(page, 'doc', TURISTAR);
  await expect.poll(async () => (await state(page)).name).toBe('Turistar');
  await expect(page.locator('.ghcard.bad')).toHaveCount(0);
  await expect(page.locator('#rail')).toBeVisible();
});

test('after a file that did not load, a broken link gives the own work back, editable', async ({ page }) => {
  await serveGithub(page, { status: 404, body: '404: Not Found' });
  await openPage(page, { hash: 'gh=acme/private', storage: STORAGE });
  await expect(page.locator('.ghcard.bad')).toBeVisible();
  await page.evaluate(() => {
    location.hash = 'doc=damaged';
  });
  await expect(page.locator('#toast')).toContainText('Could not open the link');
  await expect.poll(async () => (await state(page)).readOnly).toBe(false);
  await expect(page.locator('#readbar')).toBeHidden();
  expect(page.url()).not.toContain('#');
  expect(JSON.parse((await saved(page)).doc).project.name).toBe(JSON.parse(SAVED_DOC).project.name);
});
