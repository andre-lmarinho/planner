import { expect, link, openPage, prs, test, TURISTAR } from './helpers.mjs';

async function openTuristar(page) {
  await openPage(page, { hash: await link('doc', TURISTAR) });
  await expect(page.locator('[data-propopen]')).toBeVisible();
}
async function propose(page, { kind, tech, from = 'web' }) {
  await page.click('[data-propopen]');
  await page.selectOption('[data-prop="kind"]', kind);
  if (tech) await page.selectOption('[data-prop="tech"]', tech);
  if (from) await page.selectOption('[data-prop="from"]', from);
  await page.click('[data-propgo]');
}
async function adopt(page, reason) {
  await page.click('.deced [data-v="adopt"]');
  await page.fill('.deced [data-decf="reason"]', reason);
  await page.locator('.deced [data-decf="reason"]').blur();
}

test('BullMQ in the Turistar: worker and Redis from the screen, one decision, PRs in dependency order', async ({
  page,
}) => {
  await openTuristar(page);
  await propose(page, { kind: 'queue', tech: 'bullmq' });
  const fixes = page.locator('.deced .fixes');
  await expect(fixes).toContainText('Add worker');
  await expect(fixes).toContainText('Add Redis');
  await fixes.getByRole('button', { name: 'Add worker' }).click();
  await page.locator('.deced .fixes').getByRole('button', { name: 'Add Redis' }).click();
  await expect(page.locator('.deced .fixes')).toHaveCount(0);
  await adopt(page, 'Imports and exports run in the background.');
  await expect(page.locator('#oneBadge')).toHaveCSS('opacity', '1');
  expect(await prs(page)).toEqual(['Add Redis', 'Add worker', 'Add BullMQ']);
  const doc = await page.evaluate(() => window.__planner.state.doc);
  expect(doc.decisions.find((d) => d.subject.pieces.includes('bullmq')).subject.pieces).toEqual([
    'bullmq',
    'worker',
    'redis',
  ]);
});

test('Kafka: the blocked prompt offers to connect an existing app', async ({ page }) => {
  await openTuristar(page);
  await propose(page, { kind: 'queue', tech: 'kafka' });
  await adopt(page, 'Place imports become events.');
  const blocked = page.locator('#promptBody .blocked');
  await expect(blocked).toContainText('needs a “consumes” connection');
  await blocked.getByRole('button', { name: 'Connect an app' }).click();
  expect(await prs(page)).toEqual(['Add Apache Kafka']);
  await expect(page.locator('#promptBody')).toContainText('Next.js `consumes` Apache Kafka');
});

test('an application can be proposed, and a proposal connected to an existing piece', async ({ page }) => {
  await openTuristar(page);
  await page.click('[data-propopen]');
  await page.selectOption('[data-prop="kind"]', 'app');
  await page.selectOption('[data-prop="role"]', 'api');
  await page.selectOption('[data-prop="eco"]', 'go');
  await page.selectOption('[data-prop="tech"]', 'chi');
  await page.fill('[data-prop="name"]', 'places-api');
  await page.selectOption('[data-prop="from"]', '');
  await page.click('[data-propgo]');
  await page.selectOption('[data-connf="kind"]', 'reads-writes');
  await page.selectOption('[data-connf="to"]', 'supabase-db');
  await page.click('[data-conngo]');
  await expect(page.locator('.deced .conns')).toContainText('places-api reads and writes PostgreSQL');
  await expect(page.locator('.deced .cmp')).toContainText('New language to maintain');
  await adopt(page, 'Place search needs its own service.');
  expect(await prs(page)).toEqual(['Add places-api']);
  await expect(page.locator('#promptBody')).toContainText('places-api `reads-writes` PostgreSQL');
});

test('Stripe: its keys and the webhook to maintain are shown, and the estimate of the team goes into the prompt', async ({
  page,
}) => {
  await openTuristar(page);
  await propose(page, { kind: 'payments', tech: 'stripe' });
  const cost = page.locator('.deced .cost');
  await expect(cost).toContainText('STRIPE_SECRET_KEY');
  await expect(cost).toContainText('Stripe: the webhook endpoint and the events it handles');
  await expect(cost).toContainText('Stripe: managed by the vendor');
  await page.fill('.deced [data-decf="cost"]', 'One person on call for webhook failures.');
  await adopt(page, 'Paid plans.');
  await expect(page.locator('#promptBody')).toContainText(
    'Estimated cost (team): One person on call for webhook failures.',
  );
});

test('a button works at the first click, straight from the field that was being typed in', async ({ page }) => {
  await openTuristar(page);
  await page.click('[data-propopen]');
  await page.fill('[data-prop="question"]', 'Search places by name?');
  await page.click('[data-propgo]');
  await expect(page.locator('.deced [data-decf="question"]')).toHaveValue('Search places by name?');
  await page.fill('.deced [data-decf="reason"]', 'Most requested.');
  await page.click('.deced [data-v="adopt"]');
  expect(await prs(page)).toEqual(['Add Meilisearch']);
});

test('the keyboard goes on from the field it leaves and the button it presses', async ({ page }) => {
  await openTuristar(page);
  await page.click('[data-propopen]');
  await page.click('[data-propgo]');
  const focused = () =>
    page.evaluate(() => {
      const el = document.activeElement;
      return { ...el.dataset };
    });
  await page.locator('.deced [data-decf="question"]').focus();
  await page.keyboard.type('Search?');
  await page.keyboard.press('Tab');
  await page.waitForTimeout(50); // the redraw comes after the focus moves
  const next = await focused();
  expect(Object.keys(next)).not.toEqual([]);
  expect(next).not.toHaveProperty('decf', 'question');
  // A click in the middle of another field writes there.
  await page.fill('.deced [data-decf="reason"]', 'x'.repeat(40));
  await page.locator('.deced [data-decf="question"]').pressSequentially('!');
  await page.locator('.deced [data-decf="reason"]').click({ position: { x: 90, y: 14 } });
  await page.waitForTimeout(50);
  await page.keyboard.type('Z');
  await expect(page.locator('.deced [data-decf="reason"]')).toHaveValue(/^x+Zx*$/);
  await page.locator('.deced [data-v="adopt"]').focus();
  await page.keyboard.press('Enter');
  expect(await focused()).toMatchObject({ v: 'adopt' });
});
