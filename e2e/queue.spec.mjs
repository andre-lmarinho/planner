import { test, expect } from '@playwright/test';
import { openPage, link, TURISTAR, watchErrors } from './helpers.mjs';

const prs = async (page) => (await page.locator('#promptBody .h3').allInnerTexts()).filter((t) => t.startsWith('### PR'));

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

test('BullMQ in the Turistar: worker and Redis from the screen, one decision, PRs in dependency order', async ({ page }) => {
  const errors = watchErrors(page);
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
  expect(await prs(page)).toEqual(['### PR 1: Add Redis', '### PR 2: Add worker', '### PR 3: Add BullMQ']);
  const doc = await page.evaluate(() => window.__planner.state.doc);
  expect(doc.decisions.find((d) => d.subject.pieces.includes('bullmq')).subject.pieces).toEqual(['bullmq', 'worker', 'redis']);
  expect(errors).toEqual([]);
});

test('Kafka: the blocked prompt offers to connect an existing app', async ({ page }) => {
  await openTuristar(page);
  await propose(page, { kind: 'queue', tech: 'kafka' });
  await adopt(page, 'Place imports become events.');
  const blocked = page.locator('#promptBody .blocked');
  await expect(blocked).toContainText('needs a “consumes” connection');
  await blocked.getByRole('button', { name: 'Connect an app' }).click();
  expect(await prs(page)).toEqual(['### PR 1: Add Apache Kafka']);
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
  expect(await prs(page)).toEqual(['### PR 1: Add places-api']);
  await expect(page.locator('#promptBody')).toContainText('places-api `reads-writes` PostgreSQL');
});
