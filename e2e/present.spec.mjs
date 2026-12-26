import { test, expect } from '@playwright/test';
import { openPage, link, TURISTAR } from './helpers.mjs';

const CORS = { 'access-control-allow-origin': '*' };
const LAYOUT = JSON.stringify({ railW: 400, promptW: 500, railOpen: true, promptOpen: true });
const layoutSaved = (page) => page.evaluate(() => localStorage.getItem('bootstrap-planner.layout.v1'));
const collapsed = (page) => page.evaluate(() => ['rail-collapsed', 'prompt-collapsed'].map((c) => document.getElementById('main').classList.contains(c)));
const withChange = () => { const d = JSON.parse(TURISTAR); d.connections.find((c) => c.id === 'web-db-privileged').status = 'removing'; return JSON.stringify(d); };

for (const via of ['gh', 'doc']) {
  test(`presentation (${via} link): the map takes the screen, the project leads, and the person's layout is not touched`, async ({ page }) => {
    await page.route('https://raw.githubusercontent.com/**', (r) => r.fulfill({ status: 200, headers: CORS, body: TURISTAR }));
    await openPage(page, { hash: via === 'gh' ? 'gh=andre-lmarinho/turistar' : await link('doc', TURISTAR, true), storage: { 'bootstrap-planner.layout.v1': LAYOUT } });
    await expect(page.locator('body')).toHaveClass(/present/);
    expect(await collapsed(page)).toEqual([true, true]);
    const about = page.locator('#about');
    await expect(about).toContainText('Turistar');
    await expect(about).toContainText('Open-source collaborative travel planner');
    await expect(about).toContainText('Only the owner and members can see or edit a plan');
    await expect(about).toContainText("How do connected editors receive each other's itinerary events?");
    await expect(about).toContainText('Reopen when:');
    // No change planned: nothing points at the prompt or the execution plan.
    await expect(about).not.toContainText('See the prompt');
    await expect(page.locator('#lens')).toBeHidden();
    // The panels are still a click away, and opening one is not saved as the person's layout.
    await page.click('[data-dock="rail"]');
    expect(await collapsed(page)).toEqual([false, true]);
    expect(await layoutSaved(page)).toBe(LAYOUT);
    // The read-only bar sits above the map, not on it or on the legend.
    const bar = await page.locator('#readbar').boundingBox(), stage = await page.locator('#stage').boundingBox(), hud = await page.locator('#hud').boundingBox();
    expect(bar.y + bar.height).toBeLessThanOrEqual(stage.y + 0.5);
    expect(bar.y + bar.height).toBeLessThanOrEqual(hud.y);
  });
}

test('clicking a piece shows what it does, its connections and the reason of its decision', async ({ page }) => {
  await openPage(page, { hash: await link('doc', TURISTAR, true) });
  await page.locator('#gSystem .n[data-id="supabase-realtime"]').click();
  const detail = page.locator('#detail');
  await expect(detail).toBeVisible();
  await expect(detail).toContainText('Supabase Realtime');
  await expect(detail).toContainText('provides');
  await expect(detail).toContainText('subscribes');
  await expect(detail).toContainText('INFERRED, confirm: Supabase already provides the database and auth');
  await page.click('[data-detailclose]');
  await expect(detail).toBeHidden();
});

test('with a change planned, the card says so and leads to the prompt', async ({ page }) => {
  await openPage(page, { hash: await link('doc', withChange(), true) });
  await expect(page.locator('#about')).toContainText('1 change planned.');
  await page.click('[data-aboutprompt]');
  expect(await collapsed(page)).toEqual([true, false]);
});

test('an editable copy leaves the presentation and gives the person their own layout back', async ({ page }) => {
  page.on('dialog', (d) => d.accept());
  await openPage(page, { hash: await link('doc', TURISTAR, true), storage: { 'bootstrap-planner.layout.v1': LAYOUT } });
  await page.click('[data-editcopy]');
  await expect(page.locator('body')).not.toHaveClass(/present/);
  expect(await collapsed(page)).toEqual([false, false]);
  await expect(page.locator('#about')).toBeHidden();
});

test('a read-only form configuration is not a presentation', async ({ page }) => {
  await openPage(page, { hash: await link('config', JSON.stringify({ name: 'acme' }), true) });
  await expect(page.locator('body')).not.toHaveClass(/present/);
});
