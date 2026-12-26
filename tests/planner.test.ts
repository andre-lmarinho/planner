// Stage 2b: the two sources of an architecture and the prompt written from a document.
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import type { ArchitectureDocument } from '../src/model/index.ts';
import { parseDocument, serialize } from '../src/model/index.ts';
import { planFromConfig, planFromDocument } from '../src/model/planner.ts';
import { promptText } from '../src/model/prompt.ts';
// @ts-ignore JS test helpers
import { buildScenario } from './scenarios.mjs';
// @ts-ignore JS test helpers
import { catalog, run } from './helpers.mjs';
// @ts-ignore JS module without types
import { systemGraph } from '../src/ui/system.js';

const TURISTAR = new URL('../docs/examples/turistar.architecture.json', import.meta.url);
const turistar = (): ArchitectureDocument => parseDocument(fs.readFileSync(TURISTAR, 'utf8'));
const prompt = (doc: ArchitectureDocument) => { const p = planFromDocument(doc); return p.blocks ? promptText(p.blocks) : null; };
const prTitles = (text: string) => [...text.matchAll(/^### PR \d+: (.+)$/gm)].map((m) => m[1]);
const fromForm = (name: string) => planFromConfig(buildScenario(name, catalog));

describe('the form as a source', () => {
  test('a configuration that holds keeps exactly the same prompt as before', () => {
    for (const name of ['default-grouped', 'python-celery-stripe', 'spa-only']) {
      const p = fromForm(name);
      assert.deepEqual(p.blocks, run(buildScenario(name, catalog)).blocks, name);
    }
  });

  test('a queue nobody consumes now blocks the prompt, with the reason', () => {
    const p = fromForm('kafka-custom-without-consumer');
    assert.equal(p.blocks, null);
    assert.deepEqual(p.blockers.map((i) => `${i.code} ${i.refs[0]}`), ['piece.requires-unmet jobs']);
  });

  test('when the legacy validation already blocks, it speaks first', () => {
    const p = fromForm('blocked-payments-without-db');
    assert.equal(p.blocks, null);
    assert.ok(p.legacy.errs.length > 0);
    assert.deepEqual(p.blockers, []);
  });

  test('warnings do not block', () => {
    const p = fromForm('default-grouped');
    assert.ok(p.blocks);
    assert.ok(p.analysis.issues.some((i) => i.level === 'warn'));
  });
});

describe('an architecture.json as a source: the Turistar', () => {
  test('the prompt matches the reviewed fixture', () => {
    assert.equal(prompt(turistar()), fs.readFileSync(new URL('./fixtures/turistar.md', import.meta.url), 'utf8'));
  });

  test('an existing system with nothing to change gets a prompt that changes nothing', () => {
    const text = prompt(turistar())!;
    assert.match(text, /No change is planned for \*\*Turistar\*\*/);
    assert.deepEqual(prTitles(text), []);
    assert.match(text, /### Deferred — do not implement\n- \*\*Persist pending edits/);
  });

  test('adopting the offline store produces one PR, only for it', () => {
    const doc = turistar();
    doc.decisions.find((d) => d.id === 'offline-editing')!.outcome = 'adopt';
    const text = prompt(doc)!;
    assert.deepEqual(prTitles(text), ['Add IndexedDB (browser)']);
    assert.match(text, /Connections to create:\*\*\n {2}- Next\.js `reads-writes` IndexedDB \(browser\) \(client side\): pending itinerary edits/);
  });

  test('removing a piece produces one PR that removes its uses first', () => {
    const doc = turistar();
    doc.pieces.find((p) => p.id === 'wikidata')!.status = 'removing';
    const text = prompt(doc)!;
    assert.deepEqual(prTitles(text), ['Remove Wikidata']);
    assert.match(text, /First remove these uses, then the dependency and its configuration:\*\*\n {2}- Next\.js `calls` Wikidata/);
  });

  test('a new piece that needs another new piece comes after it', () => {
    const doc = turistar();
    doc.pieces.push({ id: 'jobs', kind: 'queue', tech: 'pg-boss', status: 'proposed' }, { id: 'worker', kind: 'app', tech: 'node-worker', status: 'proposed', app: { role: 'worker', eco: 'ts' } });
    doc.connections.push({ id: 'web-jobs', from: 'web', to: 'jobs', kind: 'publishes', status: 'proposed' }, { id: 'worker-jobs', from: 'worker', to: 'jobs', kind: 'consumes', status: 'proposed' });
    doc.decisions.push({ id: 'jobs', subject: { pieces: ['jobs', 'worker'] }, question: 'Run exports in the background?', reason: 'Exports take minutes.', outcome: 'adopt' });
    doc.requirements.push({ id: 'exports', text: 'Export a trip as PDF without freezing the screen', source: 'free', priority: 'should', acceptance: 'The export runs in the background.', needs: ['jobs.background'] });
    assert.deepEqual(prTitles(prompt(doc)!), ['Add Node.js worker', 'Add pg-boss']);
  });

  test('removing Realtime blocks: collaboration is a must', () => {
    const doc = turistar();
    doc.pieces.find((p) => p.id === 'supabase-realtime')!.status = 'removing';
    const p = planFromDocument(doc);
    assert.equal(p.blocks, null);
    assert.ok(p.blockers.some((i) => i.code === 'requirement.unmet' && i.refs[0] === 'collaboration'));
  });

  test('a proposed piece with a pending decision blocks', () => {
    const doc = turistar();
    doc.decisions.find((d) => d.id === 'offline-editing')!.outcome = 'pending';
    assert.equal(prompt(doc), null);
  });

  test('the same document always gives the same prompt, whatever the list order', () => {
    const doc = turistar();
    const shuffled = parseDocument(serialize(doc));
    shuffled.pieces.reverse(); shuffled.connections.reverse(); shuffled.requirements.reverse(); shuffled.decisions.reverse();
    assert.equal(prompt(shuffled), prompt(doc));
    assert.equal((prompt(doc)!.match(/^# /gm) || []).length, 1);
  });
});

describe('the system map', () => {
  test('Turistar: Supabase is a platform band with Auth, Postgres and Realtime; tooling on the side', () => {
    const doc = turistar();
    const g = systemGraph(doc, planFromDocument(doc).analysis);
    const band = (id: string) => g.nodes.filter((n: { band: string }) => n.band === id).map((n: { id: string }) => n.id);
    assert.deepEqual(band('platform:supabase'), ['supabase-auth', 'supabase-db', 'supabase-realtime']);
    assert.deepEqual(band('app'), ['web']);
    assert.ok(!g.nodes.some((n: { id: string }) => n.id === 'supabase'));
    assert.ok(band('side').includes('vercel'));
    const realtime = g.edges.filter((e: { k: string; c?: { kind: string } }) => e.k === 'conn' && ['subscribes', 'publishes'].includes(e.c!.kind)).map((e: { id: string }) => e.id).sort();
    assert.deepEqual(realtime, ['c:db-publishes-events', 'c:posthog-events', 'c:web-realtime']);
    assert.equal(g.nodes.find((n: { id: string }) => n.id === 'offline-store')?.state, 'deferred');
  });
});
