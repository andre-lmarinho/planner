import { test, expect } from '@playwright/test';
import { openPage, link, TURISTAR, watchErrors } from './helpers.mjs';

const BAD = 'x"><img src=x onerror=window.__pwn=1>';

/** The Turistar with a piece, linked by a connection, whose id carries markup. */
function hostileDocument() {
  const d = JSON.parse(TURISTAR);
  d.pieces.push({ id: BAD, kind: 'external', tech: 'custom', custom: { name: 'Hostile' }, status: 'existing' });
  d.connections.push({ id: 'c' + BAD, from: 'web', to: BAD, kind: BAD, status: 'existing' });
  return JSON.stringify(d);
}
/** The Turistar with markup in every text field that is not an id, and in a connection kind. */
function markupDocument() {
  const d = JSON.parse(TURISTAR);
  d.project.name = 'T' + BAD; d.project.description = BAD;
  d.pieces.forEach((p) => { p.label = p.id + BAD; p.notes = BAD; });
  d.connections.forEach((c) => { c.label = BAD; c.via = BAD; });
  d.connections[0].kind = BAD;
  d.requirements.forEach((r) => { r.text += BAD; r.acceptance = BAD; });
  d.decisions.forEach((x) => { x.question = BAD; x.reason = BAD; x.alternatives = [BAD]; x.decidedBy = BAD; });
  d.flows.forEach((f) => { f.title = BAD; f.steps.forEach((s) => { s.checks = [BAD]; }); });
  return JSON.stringify(d);
}
/** The default configuration with markup in requirement and application ids. */
function hostileConfig() {
  return JSON.stringify({ name: 'acme', apps: [{ id: BAD, name: 'web', kind: 'web', eco: 'ts', framework: 'nextjs' }, { id: 'a2', name: 'api', kind: 'api', eco: 'go', framework: 'gin' }],
    customRequirements: [{ id: BAD, text: 'Export reports' }] });
}

async function exercise(page) {
  for (const lens of ['system', 'arch', 'flow', 'plan']) { const b = page.locator(`[data-lens="${lens}"]`); if (await b.isEnabled()) await b.click(); }
  await page.locator('#promptBody .pb').first().hover().catch(() => {});
  for (const n of await page.locator('#gNodes g').all()) await n.hover({ force: true }).catch(() => {});
  await page.waitForTimeout(100);
}

for (const read of [false, true]) {
  test(`a hostile document link runs nothing (${read ? 'read-only' : 'editable'})`, async ({ page }) => {
    watchErrors(page);
    await openPage(page, { hash: await link('doc', hostileDocument(), read) });
    await expect(page.locator('#toast')).toContainText('is not a valid id');
    await exercise(page);
    expect(await page.evaluate(() => window.__pwn)).toBeUndefined();
    expect(await page.locator('img[src="x"]').count()).toBe(0);
  });
  test(`markup in a document's texts stays text (${read ? 'read-only' : 'editable'})`, async ({ page }) => {
    watchErrors(page);
    await openPage(page, { hash: await link('doc', markupDocument(), read) });
    await exercise(page);
    for (const b of await page.locator('[data-decedit]').all()) await b.click().catch(() => {});
    expect(await page.evaluate(() => window.__pwn)).toBeUndefined();
    expect(await page.locator('img[src="x"]').count()).toBe(0);
  });
  test(`a hostile configuration link runs nothing (${read ? 'read-only' : 'editable'})`, async ({ page }) => {
    watchErrors(page);
    await openPage(page, { hash: await link('config', hostileConfig(), read) });
    await expect(page.locator('#toast')).toContainText('is not a valid id');
    await exercise(page);
    for (const t of await page.locator('[data-toggle]').all()) await t.click().catch(() => {});
    expect(await page.evaluate(() => window.__pwn)).toBeUndefined();
    expect(await page.locator('img[src="x"]').count()).toBe(0);
  });
}
