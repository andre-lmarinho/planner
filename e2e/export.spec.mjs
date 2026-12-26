import { test, expect } from '@playwright/test';
import { openPage, state, saved, watchErrors } from './helpers.mjs';

const prs = async (page) => (await page.locator('#promptBody .h3').allInnerTexts()).filter((t) => t.startsWith('### PR'));

test('an existing repository missing only Resend opens in the decisions with only Resend to build, hosting still deferred', async ({ page }) => {
  const errors = watchErrors(page);
  let dialogs = 0;
  page.on('dialog', (d) => { dialogs++; d.accept(); });
  await openPage(page, { hash: 'open=repo' });
  await page.click('[data-q="repoType"][data-v="existing"]');
  await page.click('[data-presentall="1"]');
  await page.click('[data-present="email"]');
  await expect(page.locator('#promptMeta')).toContainText('1 PR inside');
  await page.click('[data-todoc]');
  expect(dialogs).toBe(0);
  await expect.poll(async () => (await state(page)).source).toBe('document');
  expect(await prs(page)).toEqual(['### PR 1: Add Resend']);
  await expect(page.locator('#promptBody')).toContainText('Where is it deployed?');
  await expect(page.locator('#prevbar')).toBeHidden();
  // The form is still saved: going back asks only about the document, and finds the marks as they were.
  expect(JSON.parse((await saved(page)).config).present).not.toContain('email');
  await page.click('[data-act="to-form"]');
  expect(dialogs).toBe(1);
  await expect.poll(async () => (await state(page)).source).toBe('form');
  await expect(page.locator('#promptMeta')).toContainText('1 PR inside');
  expect(errors).toEqual([]);
});

test('the form says what the document plans differently: one PR per change, and scopes it cannot carry', async ({ page }) => {
  await openPage(page, { hash: 'open=repo' });
  await expect(page.locator('.todoc')).toContainText('The form groups the work into 7 PRs; the document plans one PR per change, so it has 19.');
  await page.click('[data-q="repoType"][data-v="existing"]');
  await page.click('[data-presentall="1"]');
  await page.click('[data-present="logging"]');
  await expect(page.locator('.todoc .warnline')).toContainText('Not carried to the document: ');
});
