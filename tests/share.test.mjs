// Sharing by link (stage 6): the architecture travels compressed in the URL fragment.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { shareFragment, readShareFragment, MAX_SHARE_BYTES } from '../src/share/link.js';
import { parseDocument, serialize } from '../src/model/serialize.ts';
import { planFromConfig, planFromDocument } from '../src/model/planner.ts';
import { promptText } from '../src/model/prompt.ts';
import { promptMarkdown } from '../src/pipeline.js';
import { defaults } from './helpers.mjs';
import { normalize } from '../src/configuration/normalize.js';

const turistarText = fs.readFileSync(new URL('./fixtures/turistar.architecture.json', import.meta.url), 'utf8');

test('a document survives the link and gives the same prompt', async () => {
  const doc = parseDocument(turistarText), text = serialize(doc);
  const shared = await readShareFragment('#' + await shareFragment('doc', text));
  assert.deepEqual({ kind: shared.kind, read: shared.read }, { kind: 'doc', read: false });
  assert.equal(shared.text, text);
  assert.equal(promptText(planFromDocument(parseDocument(shared.text)).blocks), promptText(planFromDocument(doc).blocks));
});

test('a configuration survives the link and gives the same prompt', async () => {
  const c = normalize(defaults()), text = JSON.stringify(c);
  const shared = await readShareFragment(await shareFragment('config', text, true));
  assert.deepEqual({ kind: shared.kind, read: shared.read }, { kind: 'config', read: true });
  assert.equal(promptMarkdown(planFromConfig(JSON.parse(shared.text)).blocks), promptMarkdown(planFromConfig(c).blocks));
});

test('the same architecture always gives the same link, and the link is short enough to paste', async () => {
  const text = serialize(parseDocument(turistarText));
  const a = await shareFragment('doc', text), b = await shareFragment('doc', text);
  assert.equal(a, b);
  assert.match(a, /^doc=[A-Za-z0-9_-]+$/);
  assert.ok(a.length < text.length / 2, `${a.length} characters for ${text.length}`);
});

test('a fragment that carries no architecture is not a shared link', async () => {
  for (const f of ['', '#', '#plan', '#flow=write&open=auth', '#system']) assert.equal(await readShareFragment(f), null);
});

test('a damaged or oversized link is refused with a reason', async () => {
  await assert.rejects(readShareFragment('#doc=not*base64'), /damaged/);
  await assert.rejects(readShareFragment('#doc=AAAA'), /damaged/);
  const huge = await shareFragment('doc', 'a'.repeat(MAX_SHARE_BYTES + 10));
  assert.ok(huge.length < 10000, 'a small link can unpack into a huge text');
  await assert.rejects(readShareFragment(huge), /too large/);
});

test('an unknown kind is refused', async () => {
  await assert.rejects(shareFragment('file', 'x'), /unknown share kind/);
});

test('ids that could carry markup are refused when a document is read', () => {
  const d = JSON.parse(turistarText);
  d.pieces[0].id = 'x"><img src=x onerror=alert(1)>';
  assert.throws(() => parseDocument(JSON.stringify(d)), /pieces\[0\]\.id: .* is not a valid id/);
  const c = JSON.parse(turistarText);
  c.connections[0].to = 'a b';
  assert.throws(() => parseDocument(JSON.stringify(c)), /connections\[0\] \([^)]+\)\.to/);
});
