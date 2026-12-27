// Sharing by link: the architecture travels compressed in the URL fragment.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readShareFragment, shareFragment } from '../src/share/link.js';
import { MAX_DOCUMENT_BYTES } from '../src/shared/stream.ts';
import { turistarText } from './helpers.ts';

test('a document and a configuration survive the link, editable or read-only', async () => {
  for (const kind of ['doc', 'config'])
    for (const read of [false, true]) {
      assert.deepEqual(await readShareFragment('#' + (await shareFragment(kind, turistarText, read))), {
        kind,
        text: turistarText,
        read,
      });
    }
});

test('the link needs no escaping, and is short enough to paste', async () => {
  const link = await shareFragment('doc', turistarText);
  assert.match(link, /^doc=[A-Za-z0-9_-]+$/);
  assert.ok(link.length < turistarText.length / 2, `${link.length} characters for ${turistarText.length}`);
});

test('a fragment that carries no architecture is not a shared link', async () => {
  for (const f of ['', '#', '#plan', '#flow=write&open=auth', '#system'])
    assert.equal(await readShareFragment(f), null);
});

test('a damaged or oversized link is refused with a reason', async () => {
  await assert.rejects(readShareFragment('#doc=not*base64'), /damaged/);
  await assert.rejects(readShareFragment('#doc=AAAA'), /damaged/);
  const huge = await shareFragment('doc', 'a'.repeat(MAX_DOCUMENT_BYTES + 10));
  assert.ok(huge.length < 10000, 'a small link can unpack into a huge text');
  await assert.rejects(readShareFragment(huge), /too large/);
});
