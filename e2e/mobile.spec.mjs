import { expect, link, openPage, serveGithub, test, TURISTAR } from './helpers.mjs';

test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

const noSideScroll = (page) =>
  page.evaluate(
    (width) => document.documentElement.scrollWidth <= innerWidth && innerWidth <= width,
    page.viewportSize().width,
  );
const transform = (page) => page.locator('#viewport').getAttribute('transform');
/** Touches through the DevTools protocol: `steps` lists, per moment, the fingers down as [x, y]. */
async function touch(page, steps) {
  const cdp = await page.context().newCDPSession(page);
  const points = (ps) => ps.map(([x, y], id) => ({ x, y, id }));
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: points(steps[0]) });
  for (const s of steps.slice(1))
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: points(s) });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

test('a phone at 390 px: the map without sideways scroll, moved and zoomed by touch, details in a sheet', async ({
  page,
}) => {
  await serveGithub(page);
  await openPage(page, { hash: 'gh=andre-lmarinho/turistar' });
  await expect(page.locator('body')).toHaveClass(/present/);
  await expect.poll(() => noSideScroll(page)).toBe(true);
  // The project card starts folded, so the map shows; a tap opens it.
  const about = page.locator('#about');
  await expect(about).toHaveClass(/shut/);
  await page.locator('[data-abouttoggle]').tap();
  await expect(about.locator('.aboutbody')).toBeVisible();
  await expect(about).toContainText('Only the owner and members can see or edit a plan');
  await page.locator('[data-abouttoggle]').tap();
  // One finger moves the map.
  const before = await transform(page);
  await touch(page, [[[200, 300]], [[220, 320]], [[260, 360]]]);
  const moved = await transform(page);
  expect(moved).not.toBe(before);
  // Two fingers zoom it.
  await touch(page, [
    [
      [150, 400],
      [250, 400],
    ],
    [
      [130, 400],
      [270, 400],
    ],
    [
      [100, 400],
      [300, 400],
    ],
  ]);
  const k = (t) => +/scale\(([\d.]+)\)/.exec(t)[1];
  expect(k(await transform(page))).toBeGreaterThan(k(moved));
  // A tap on a piece opens its details in a sheet that closes.
  await page.click('[data-z="fit"]');
  await page.locator('#gSystem .n[data-id="supabase-realtime"]').tap();
  const detail = page.locator('#detail');
  await expect(detail).toBeVisible();
  await expect(detail).toContainText('INFERRED, confirm');
  const box = await detail.boundingBox();
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(390);
  await page.locator('[data-detailclose]').tap();
  await expect(detail).toBeHidden();
  await expect.poll(() => noSideScroll(page)).toBe(true);
});

test('while the file loads, a phone already lays the page out at its own width', async ({ page }) => {
  const gh = await serveGithub(page, undefined, { hold: true });
  await openPage(page, { hash: 'gh=andre-lmarinho/turistar' });
  await expect(page.locator('#ghload')).toBeVisible();
  await expect.poll(() => noSideScroll(page)).toBe(true);
  gh.release();
  await expect(page.locator('#ghload')).toBeHidden();
});

test('a read-only document link at 360 px has no sideways scroll either', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await openPage(page, { hash: await link('doc', TURISTAR, true) });
  await expect(page.locator('body')).toHaveClass(/present/);
  await expect.poll(() => noSideScroll(page)).toBe(true);
  await page.locator('[data-abouttoggle]').tap();
  await page.locator('[data-aboutpanel="prompt"]').tap();
  await expect(page.locator('#promptPanel')).toBeVisible();
  await page.locator('#promptPanel [data-collapse]').tap();
  await expect(page.locator('#about')).toBeVisible();
});

test('a tap works straight from the field that was being typed in, and an editable copy goes back to the page width', async ({
  page,
}) => {
  await openPage(page, { hash: await link('doc', TURISTAR, true) });
  await page.locator('#btnShare').tap();
  await expect(page.locator('#share')).toBeVisible();
  await page.evaluate(() => document.querySelector('[data-editcopy]').click());
  await expect(page.locator('html')).not.toHaveClass(/fits-phone/);
  await expect(page.locator('#share')).toBeHidden();
  await page.locator('[data-propopen]').tap();
  await page.fill('[data-prop="question"]', 'Search places by name?');
  await page.locator('[data-propgo]').tap();
  await page.fill('.deced [data-decf="reason"]', 'Most requested.');
  await page.locator('.deced [data-v="adopt"]').tap();
  await expect.poll(() => page.evaluate(() => window.__planner.state.doc.decisions.at(-1).outcome)).toBe('adopt');
});
