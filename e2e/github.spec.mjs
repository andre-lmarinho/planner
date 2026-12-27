import { test, expect } from '@playwright/test';
import { openPage, state, saved, watchErrors, TURISTAR } from './helpers.mjs';

const RAW = 'https://raw.githubusercontent.com/andre-lmarinho/turistar/HEAD/architecture.json';
const CORS = { 'access-control-allow-origin': '*', 'content-type': 'text/plain; charset=utf-8' };
/** Answers the GitHub file with `answer` ({status, body} or 'abort'); with `hold`, waits for hold() to answer. */
async function github(page, answer, { hold = false } = {}) {
  const asked = [];
  let release;
  const gate = hold ? new Promise((r) => { release = r; }) : null;
  await page.route('https://raw.githubusercontent.com/**', async (route) => {
    asked.push(route.request().url());
    if (gate) await gate;
    const a = typeof answer === 'function' ? answer(asked.length) : answer;
    if (a === 'abort') return route.abort('internetdisconnected');
    return route.fulfill({ status: a.status || 200, headers: CORS, body: a.body });
  });
  return { asked, release: () => release && release() };
}
const SAVED_DOC = JSON.stringify({ ...JSON.parse(TURISTAR), project: { ...JSON.parse(TURISTAR).project, name: 'My own saved work' } });
const STORAGE = { 'bootstrap-planner.document.v1': SAVED_DOC };

test('opens the architecture.json of a repository read-only, shows where it came from, and leaves the saved work alone', async ({ page }) => {
  const errors = watchErrors(page);
  const gh = await github(page, { body: TURISTAR }, { hold: true });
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
  await expect(page.locator('[data-shurl="md"]')).toHaveValue(/^\[Open the architecture in Architecture Planner\]\(.*#gh=andre-lmarinho\/turistar\)$/);
  await expect(page.locator('[data-shurl="edit"]')).toHaveCount(0);
  expect((await saved(page)).doc).toBe(SAVED_DOC);
  expect(errors).toEqual([]);
});

test('ref and path go into the address of the file', async ({ page }) => {
  const gh = await github(page, { body: TURISTAR });
  await openPage(page, { hash: 'gh=andre-lmarinho/turistar&ref=v2.0&path=docs/architecture.json' });
  await expect(page.locator('#ghload')).toBeHidden();
  expect(gh.asked).toEqual(['https://raw.githubusercontent.com/andre-lmarinho/turistar/v2.0/docs/architecture.json']);
  await expect(page.locator('#readbar')).toContainText('at v2.0');
});

test('a missing file or private repository says so, and the saved work stays', async ({ page }) => {
  await github(page, { status: 404, body: '404: Not Found' });
  await openPage(page, { hash: 'gh=andre-lmarinho/turistar', storage: STORAGE });
  await expect(page.locator('#ghload [role=alert]')).toContainText('File not found');
  await expect(page.locator('#ghload')).toContainText('The repository may be private');
  await expect(page.locator('#ghload a[href="https://github.com/andre-lmarinho/turistar"]')).toBeVisible();
  expect((await saved(page)).doc).toBe(SAVED_DOC);
});

test('an invalid file names the field', async ({ page }) => {
  const bad = JSON.parse(TURISTAR); bad.pieces[0].kind = 'library';
  await github(page, { body: JSON.stringify(bad) });
  await openPage(page, { hash: 'gh=andre-lmarinho/turistar', storage: STORAGE });
  await expect(page.locator('#ghload [role=alert]')).toContainText('cannot be opened');
  await expect(page.locator('#ghload')).toContainText('pieces[0] (biome).kind');
  await expect(page.locator('[data-ghretry]')).toHaveCount(0);
  expect((await saved(page)).doc).toBe(SAVED_DOC);
});

test('a network failure offers to try again, and trying again opens it', async ({ page }) => {
  const gh = await github(page, (n) => (n === 1 ? 'abort' : { body: TURISTAR }));
  await openPage(page, { hash: 'gh=andre-lmarinho/turistar', storage: STORAGE });
  await expect(page.locator('#ghload [role=alert]')).toContainText('GitHub could not be reached');
  await page.click('[data-ghretry]');
  await expect(page.locator('#ghload')).toBeHidden();
  expect(gh.asked.length).toBe(2);
  expect(await state(page)).toMatchObject({ name: 'Turistar', readOnly: true });
  expect((await saved(page)).doc).toBe(SAVED_DOC);
});

test('a bad repository value is refused before anything is fetched', async ({ page }) => {
  const gh = await github(page, { body: TURISTAR });
  await openPage(page, { hash: 'gh=andre-lmarinho/turistar&path=../../x.json' });
  await expect(page.locator('#ghload [role=alert]')).toContainText('This link is not valid');
  expect(gh.asked).toEqual([]);
});
