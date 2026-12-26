import { test, expect } from '@playwright/test';
import { openPage, link, TURISTAR } from './helpers.mjs';

test('the Stripe decision shows its keys and the webhook to maintain; the team estimate goes into the prompt', async ({ page }) => {
  await openPage(page, { hash: await link('doc', TURISTAR) });
  await page.click('[data-propopen]');
  await page.selectOption('[data-prop="kind"]', 'payments');
  await page.selectOption('[data-prop="tech"]', 'stripe');
  await page.selectOption('[data-prop="from"]', 'web');
  await page.click('[data-propgo]');
  const cost = page.locator('.deced .cost');
  await expect(cost).toContainText('STRIPE_SECRET_KEY');
  await expect(cost).toContainText('STRIPE_WEBHOOK_SECRET');
  await expect(cost).toContainText('Stripe: the webhook endpoint and the events it handles');
  await expect(cost).toContainText('Stripe: managed by the vendor');
  await expect(cost).not.toContainText(/\$|hours?|complexity/);
  await page.fill('.deced [data-decf="cost"]', 'One person on call for webhook failures.');
  await page.locator('.deced [data-decf="cost"]').blur();
  await page.click('.deced [data-v="adopt"]');
  await page.fill('.deced [data-decf="reason"]', 'Paid plans.');
  await page.locator('.deced [data-decf="reason"]').blur();
  await expect(page.locator('#promptBody')).toContainText('Estimated cost (team): One person on call for webhook failures.');
});
