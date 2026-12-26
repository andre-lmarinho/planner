import { test, expect } from '@playwright/test';
import { openPage, link, TURISTAR } from './helpers.mjs';

const withDoc = (change) => { const d = JSON.parse(TURISTAR); change(d); return JSON.stringify(d); };
const prs = async (page) => (await page.locator('#promptBody .h3').allInnerTexts()).filter((t) => t.startsWith('### PR'));

test('a connection marked for removal gives its own PR', async ({ page }) => {
  await openPage(page, { hash: await link('doc', withDoc((d) => { d.connections.find((c) => c.id === 'web-db-privileged').status = 'removing'; })) });
  expect(await prs(page)).toEqual(['### PR 1: Disconnect Next.js from PostgreSQL']);
  await expect(page.locator('#promptBody')).not.toContainText('No change is planned');
});

test('a rejected removal blocks the prompt and says why', async ({ page }) => {
  await openPage(page, { hash: await link('doc', withDoc((d) => {
    d.pieces.find((p) => p.id === 'wikidata').status = 'removing';
    d.decisions.push({ id: 'remove-wikidata', subject: { pieces: ['wikidata'] }, question: 'Remove Wikidata?', reason: 'Covers come from the publisher feed.', outcome: 'reject' });
  })) });
  await expect(page.locator('#promptBody')).toContainText('Wikidata is marked for removal, but its removal is rejected.');
  expect(await prs(page)).toEqual([]);
});
