// Stage 2b: the two sources of an architecture and the prompt written from a document.
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import type { ArchitectureDocument } from '../src/model/index.ts';
import { parseDocument, serialize } from '../src/model/index.ts';
import { planFromConfig, planFromDocument } from '../src/model/planner.ts';
import { describeIssue } from '../src/model/messages.ts';
// @ts-ignore legacy JS module without types
import { fingerprint } from '../src/generator/prompt.js';
// @ts-ignore legacy JS module without types
import { normalize } from '../src/configuration/normalize.js';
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
  test('a configuration that holds keeps the legacy prompt, except the requirements and their criteria', () => {
    const outside = (blocks: { text: string }[]) => {
      const text = blocks.map((b) => b.text).join('\n');
      return text.replace(/### Business requirements[\s\S]*?(?=### Constraints)/, '').replace(/### Acceptance criteria[\s\S]*?(?=### Documentation)/, '');
    };
    for (const name of ['default-grouped', 'python-celery-stripe', 'spa-only']) {
      const p = fromForm(name);
      assert.equal(outside(p.blocks!), outside(run(buildScenario(name, catalog)).blocks!), name);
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

describe('requirements: priority, criterion and links (stage 3)', () => {
  const form = (edit: (c: any) => void) => { const c = buildScenario('default-grouped', catalog); edit(c); return planFromConfig(c); };
  const text = (p: { blocks: { text: string }[] | null }) => p.blocks!.map((b) => b.text).join('\n');
  const codes = (p: { blockers: { code: string; refs: string[] }[] }) => p.blockers.map((i) => `${i.code} ${i.refs.join(',')}`);

  test('every requirement in the prompt carries its priority and acceptance criterion', () => {
    const t = text(form(() => {}));
    assert.match(t, /- \[x\] \*\*\[SHOULD\]\*\* Users can sign up and sign in → addressed by Clerk\n {2}- Acceptance: Sign-up, sign-in and sign-out work/);
    assert.ok(!t.includes('### Acceptance criteria'), 'no must-have requirement, no acceptance checklist');
  });

  test('a must-have requirement goes first and its criterion joins the definition of done', () => {
    const t = text(form((c) => { c.requirementDetails = { persist: { priority: 'must', acceptance: 'A project survives a deploy.' } }; }));
    assert.match(t, /### Business requirements\n\n- \[x\] \*\*\[MUST\]\*\* Data persists between sessions → addressed by PostgreSQL\n {2}- Acceptance: A project survives a deploy\./);
    assert.match(t, /### Acceptance criteria \(must-have requirements\)\n\n- \[ \] A project survives a deploy\./);
  });

  test('a must-have requirement without a criterion blocks the prompt', () => {
    const p = form((c) => { c.customRequirements = [{ id: 'r1', text: 'Export a project as PDF', priority: 'must' }]; });
    assert.equal(p.blocks, null);
    assert.deepEqual(codes(p), ['requirement.acceptance-missing free-r1']);
  });

  test('a free requirement linked to a piece is addressed by it', () => {
    const p = form((c) => { c.customRequirements = [{ id: 'r1', text: 'Export a project as PDF', pieces: ['database'] }]; });
    assert.equal(p.analysis.evaluation.requirements['free-r1']!.met, true);
    assert.match(text(p), /- \[x\] \*\*\[SHOULD\]\*\* Export a project as PDF → addressed by PostgreSQL/);
    assert.ok(!p.analysis.issues.some((i) => i.code === 'requirement.unlinked'));
  });

  test('removing the linked piece: a must-have blocks and says what is missing; a should-have warns', () => {
    const must = form((c) => { c.db = 'none'; c.customRequirements = [{ id: 'r1', text: 'Export a project as PDF', priority: 'must', acceptance: 'A PDF downloads.', pieces: ['database'] }]; });
    assert.equal(must.blocks, null);
    const issue = must.blockers.find((i) => i.code === 'requirement.unmet')!;
    assert.deepEqual(issue.refs, ['free-r1', 'database']);
    assert.match(describeIssue(issue, must.doc), /Depende de database, que não está no sistema\./);
    const should = form((c) => { c.db = 'none'; c.payments = 'none'; c.customRequirements = [{ id: 'r1', text: 'Export a project as PDF', pieces: ['database'] }]; });
    assert.ok(should.blocks);
    assert.match(text(should), /- \[ \] \*\*\[SHOULD\]\*\* Export a project as PDF → \*\*unresolved\*\*: depends on database, which is not in this architecture/);
  });

  test('a catalog criterion can be rewritten; cleared, it goes back to the catalog one', () => {
    assert.match(text(form((c) => { c.requirementDetails = { auth: { acceptance: 'Sign-in works with a magic link.' } }; })), /Acceptance: Sign-in works with a magic link\./);
    assert.match(text(form((c) => { c.requirementDetails = { auth: { acceptance: '  ' } }; })), /Acceptance: Sign-up, sign-in and sign-out work/);
  });

  test('defaults are not stored: a configuration that never set them keeps its fingerprint', () => {
    const plain = normalize(buildScenario('custom-cache-and-free-requirement', catalog));
    const explicit = buildScenario('custom-cache-and-free-requirement', catalog);
    explicit.requirementDetails = { auth: { priority: 'should' }, roles: { priority: 'must' } };
    explicit.customRequirements[0].priority = 'should'; explicit.customRequirements[0].acceptance = ''; explicit.customRequirements[0].pieces = [];
    normalize(explicit);
    assert.deepEqual(explicit, plain);
    assert.equal(fingerprint(explicit), fingerprint(plain));
  });

  test('in a document, linking a requirement to a piece makes it needed', () => {
    const doc = turistar();
    doc.requirements.push({ id: 'place-photos', text: 'Show photos and a summary of each place', source: 'free', priority: 'could', acceptance: '', pieces: ['wikidata'] });
    const p = planFromDocument(doc);
    assert.ok(!p.analysis.issues.some((i) => i.code === 'piece.removable'));
    assert.match(promptText(p.blocks!), /\*\*\[COULD\] Show photos and a summary of each place\*\* \*\(met by Wikidata\)\*/);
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
