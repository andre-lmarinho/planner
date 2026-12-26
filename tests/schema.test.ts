// One check for every way a document arrives (a file, a link, the saved copy): it names the field and where.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseDocument, serialize } from '../src/model/serialize.ts';
import { fromLegacyConfig } from '../src/model/legacy.ts';
// @ts-ignore JS test helpers
import { SCENARIOS, buildScenario } from './scenarios.mjs';
// @ts-ignore JS test helpers
import { catalog } from './helpers.mjs';
// @ts-ignore legacy JS module without types
import { normalize } from '../src/configuration/normalize.js';

const TURISTAR = fs.readFileSync(new URL('./fixtures/turistar.architecture.json', import.meta.url), 'utf8');
const broken = (edit: (d: any) => void) => { const d = JSON.parse(TURISTAR); edit(d); return JSON.stringify(d); };

test('each broken document is refused, naming the field and where it is', () => {
  const cases: [string, (d: any) => void, RegExp][] = [
    ['unknown piece kind', (d) => { d.pieces[0].kind = 'library'; }, /pieces\[0\] \([\w-]+\)\.kind: "library" is not one of app, /],
    ['unknown app role', (d) => { d.pieces.find((p: any) => p.app).app.role = 'daemon'; }, /\.app\.role: "daemon" is not one of web, site, api, worker, mobile/],
    ['requirement without text', (d) => { delete d.requirements[0].text; }, /requirements\[0\] \([\w:-]+\)\.text: is missing/],
    ['requirement without acceptance', (d) => { delete d.requirements[1].acceptance; }, /requirements\[1\] \([\w:-]+\)\.acceptance: is missing/],
    ['decision without subject', (d) => { delete d.decisions[0].subject; }, /decisions\[0\] \([\w-]+\)\.subject: is missing/],
    ['pieces that are not a list', (d) => { d.pieces = { web: {} }; }, /pieces: must be a list/],
    ['unknown status', (d) => { d.pieces[2].status = 'maybe'; }, /\.status: "maybe" is not one of existing, proposed, removing/],
    ['unknown outcome', (d) => { d.decisions[0].outcome = 'approve'; }, /\.outcome: "approve" is not one of pending, adopt, defer, reject/],
    ['unknown priority', (d) => { d.requirements[0].priority = 'high'; }, /\.priority: "high" is not one of must, should, could/],
    ['unknown connection kind', (d) => { d.connections[0].kind = 'talks'; }, /connections\[0\] \([\w-]+\)\.kind: "talks" is not one of calls, /],
    ['no project', (d) => { delete d.project; }, /project: is missing/],
  ];
  for (const [name, edit, msg] of cases) assert.throws(() => parseDocument(broken(edit)), msg, name);
});

test('several problems are reported together', () => {
  const text = broken((d) => { d.pieces[0].kind = 'library'; d.decisions[0].outcome = 'approve'; });
  assert.throws(() => parseDocument(text), /and 1 more: decisions\[0\]/);
});

test('text that is not JSON is refused as such', () => {
  assert.throws(() => parseDocument('{ nope'), /not valid JSON/);
});

test('every document the app writes passes the check: the Turistar and each form scenario', () => {
  assert.equal(serialize(parseDocument(TURISTAR)), serialize(parseDocument(serialize(parseDocument(TURISTAR)))));
  for (const name of Object.keys(SCENARIOS)) {
    const doc = fromLegacyConfig(normalize(buildScenario(name, catalog)));
    assert.doesNotThrow(() => parseDocument(serialize(doc)), name);
  }
});
