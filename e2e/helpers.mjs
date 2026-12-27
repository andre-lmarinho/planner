// What the browser tests share: a page that fails its test on any script error, and how to open it and read it.
import { test as base, expect } from '@playwright/test';
import { pathToFileURL } from 'node:url';
import { shareFragment } from '../src/share/link.js';
import { turistarText } from '../tests/helpers.ts';

export { expect };
export const test = base.extend({
  page: async ({ page }, use) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await use(page);
    expect(errors).toEqual([]);
  },
});

const PAGE = pathToFileURL(new URL('../dist/index.html', import.meta.url).pathname).href;
export const DOC_KEY = 'bootstrap-planner.document.v1',
  CONFIG_KEY = 'bootstrap-planner.config.v3';
export const TURISTAR = turistarText;
/** The Turistar after a change, as text. */
export const turistarWith = (change) => {
  const d = JSON.parse(TURISTAR);
  change(d);
  return JSON.stringify(d);
};

const ready = (page) => page.waitForFunction(() => window.__planner && window.__planner.state.plan);
/** Opens the page with an empty browser storage, or with `storage` preset (key → string). */
export async function openPage(page, { hash = '', storage = {} } = {}) {
  await page.goto(PAGE);
  await page.evaluate((s) => {
    localStorage.clear();
    for (const [k, v] of Object.entries(s)) localStorage.setItem(k, v);
  }, storage);
  await page.goto('about:blank'); // a real load, so the page reads the hash at start
  await page.goto(PAGE + (hash ? '#' + hash : ''));
  await ready(page);
}
export async function reopen(page) {
  await page.reload();
  await ready(page);
}
export const openLink = async (page, kind, text) => {
  const h = await shareFragment(kind, text);
  await page.evaluate((x) => {
    location.hash = x;
  }, h);
};
export const link = shareFragment;
export const importFile = (page, text) =>
  page.setInputFiles('#fileInput', { name: 'other.json', mimeType: 'application/json', buffer: Buffer.from(text) });

export const state = (page) =>
  page.evaluate(() => {
    const s = window.__planner.state;
    return {
      source: s.source,
      readOnly: s.readOnly,
      name: s.source === 'document' ? s.doc.project.name : s.config.name,
    };
  });
export const saved = (page) =>
  page.evaluate(
    ([config, doc]) => ({ config: localStorage.getItem(config), doc: localStorage.getItem(doc) }),
    [CONFIG_KEY, DOC_KEY],
  );
/** The titles of the PRs in the prompt. */
export const prs = async (page) =>
  (await page.locator('#promptBody .h3').allInnerTexts())
    .filter((t) => t.startsWith('### PR'))
    .map((t) => t.replace(/^### PR \d+: /, ''));

/** Answers every request to GitHub's files: `answer`, or `answer(n)` for the n-th, is {status, body} or 'abort'. `asked` lists the addresses; with `hold`, nothing is answered before release(). */
export async function serveGithub(page, answer = { body: TURISTAR }, { hold = false } = {}) {
  const asked = [];
  let release;
  const gate =
    hold &&
    new Promise((r) => {
      release = r;
    });
  await page.route('https://raw.githubusercontent.com/**', async (route) => {
    asked.push(route.request().url());
    await gate;
    const a = typeof answer === 'function' ? answer(asked.length) : answer;
    return a === 'abort'
      ? route.abort('internetdisconnected')
      : route.fulfill({
          status: 200,
          headers: { 'access-control-allow-origin': '*', 'content-type': 'text/plain; charset=utf-8' },
          ...a,
        });
  });
  return { asked, release };
}
