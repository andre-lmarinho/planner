// Shared helpers for the browser tests: open the built page, build share links, read the app state.
import { pathToFileURL } from 'node:url';
import fs from 'node:fs';
import { shareFragment } from '../src/share/link.js';

export const PAGE = pathToFileURL(new URL('../dist/index.html', import.meta.url).pathname).href;
export const TURISTAR = fs.readFileSync(new URL('../tests/fixtures/turistar.architecture.json', import.meta.url), 'utf8');

/** Opens the page with an empty browser storage, or with `storage` preset (key → string). */
export async function openPage(page, { hash = '', storage = null } = {}) {
  await page.goto(PAGE);
  await page.evaluate((s) => { localStorage.clear(); if (s) for (const [k, v] of Object.entries(s)) localStorage.setItem(k, v); }, storage);
  await page.goto('about:blank'); // a real load, so the page reads the hash at start
  await page.goto(PAGE + (hash ? '#' + hash : ''));
  await page.waitForFunction(() => window.__planner && window.__planner.state.plan);
}

export const link = (kind, text, read = false) => shareFragment(kind, text, read);
export const state = (page) => page.evaluate(() => { const s = window.__planner.state; return { source: s.source, readOnly: s.readOnly, name: s.source === 'document' ? s.doc.project.name : s.config.name, blocked: !s.plan.blocks }; });
export const saved = (page) => page.evaluate(() => ({ config: localStorage.getItem('bootstrap-planner.config.v3'), doc: localStorage.getItem('bootstrap-planner.document.v1') }));
/** Fails the test on any script error in the page. */
export function watchErrors(page) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  return errors;
}
