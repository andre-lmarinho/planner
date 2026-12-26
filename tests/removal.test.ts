// Item 7: removals give the right prompt.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseDocument } from '../src/model/serialize.ts';
import { planFromDocument } from '../src/model/planner.ts';
import { promptText } from '../src/model/prompt.ts';
import { markRemoval } from '../src/model/edit.ts';

const turistar = () => parseDocument(fs.readFileSync(new URL('./fixtures/turistar.architecture.json', import.meta.url), 'utf8'));
const prs = (p: ReturnType<typeof planFromDocument>) => promptText(p.blocks!).split('\n').filter((l) => l.startsWith('### PR '));

test('a connection marked for removal between pieces that stay becomes its own PR', () => {
  const doc = turistar();
  doc.connections.find((c) => c.id === 'web-db-privileged')!.status = 'removing';
  const p = planFromDocument(doc);
  assert.deepEqual(p.blockers, []);
  const text = promptText(p.blocks!);
  assert.doesNotMatch(text, /No change is planned/);
  assert.deepEqual(prs(p), ['### PR 1: Disconnect Next.js from PostgreSQL']);
  assert.match(text, /service role, username availability only/);
});

test('the connections of a piece that leaves are removed in its PR, not again on their own', () => {
  const doc = turistar();
  markRemoval(doc, 'wikidata', 'Covers come from the publisher feed.');
  doc.connections.find((c) => c.id === 'wikidata-images')!.status = 'removing';
  assert.deepEqual(prs(planFromDocument(doc)), ['### PR 1: Remove Wikidata']);
});

test('a removal not adopted blocks and says why; no Remove PR', () => {
  for (const outcome of ['reject', 'defer', 'pending'] as const) {
    const doc = turistar();
    markRemoval(doc, 'wikidata', 'Covers come from the publisher feed.');
    Object.assign(doc.decisions.find((d) => d.id === 'remove-wikidata')!, { outcome, condition: 'Next quarter.' });
    const p = planFromDocument(doc);
    assert.equal(p.blocks, null, outcome);
    assert.deepEqual(p.blockers.map((i) => `${i.code}:${i.refs[0]}`), ['removal.not-adopted:wikidata'], outcome);
  }
});
