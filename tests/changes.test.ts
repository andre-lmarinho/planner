// Changing an architecture document: proposing, deciding and removing pieces, and the prompt that follows.
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  addConnection,
  addRequirement,
  cancelRemoval,
  dropProposal,
  editDecision,
  editRequirement,
  markRemoval,
  openDecision,
  proposePiece,
  removeRequirement,
  uniqueId,
} from '../src/model/edit.ts';
import { describeIssue } from '../src/model/messages.ts';
import { planFromDocument } from '../src/model/plan.ts';
import { analyze } from '../src/model/rules.ts';
import { parseDocument, serialize } from '../src/model/serialize.ts';
import type { ArchitectureDocument } from '../src/model/types.ts';
import { promptOf, prTitles, turistar } from './helpers.ts';

describe('the prompt of an existing system', () => {
  test('adopting the offline store produces one PR, only for it', () => {
    const doc = turistar();
    doc.decisions.find((d) => d.id === 'offline-editing')!.outcome = 'adopt';
    const text = promptOf(doc)!;
    assert.deepEqual(prTitles(text), ['Add IndexedDB (browser)']);
    assert.match(
      text,
      /Connections to create:\*\*\n {2}- Next\.js `reads-writes` IndexedDB \(browser\) \(client side\): pending itinerary edits/,
    );
  });

  test('removing a piece needs a reason, then produces one PR that removes its uses first', () => {
    const doc = turistar();
    doc.pieces.find((p) => p.id === 'wikidata')!.status = 'removing';
    assert.deepEqual(
      planFromDocument(doc).blockers.map((i) => i.code),
      ['removal.reason-missing'],
    );
    markRemoval(doc, 'wikidata', 'Place facts now come from Geoapify.');
    const text = promptOf(doc)!;
    assert.deepEqual(prTitles(text), ['Remove Wikidata']);
    assert.match(text, /### PR 1: Remove Wikidata\n- \*\*Why:\*\* Place facts now come from Geoapify\./);
    assert.match(
      text,
      /First remove these uses, then the dependency and its configuration:\*\*\n {2}- Next\.js `calls` Wikidata/,
    );
  });

  test('a new piece that needs another new piece comes after it', () => {
    const doc = turistar();
    doc.pieces.push(
      { id: 'jobs', kind: 'queue', tech: 'pg-boss', status: 'proposed' },
      { id: 'worker', kind: 'app', tech: 'node-worker', status: 'proposed', app: { role: 'worker', eco: 'ts' } },
    );
    doc.connections.push(
      { id: 'web-jobs', from: 'web', to: 'jobs', kind: 'publishes', status: 'proposed' },
      { id: 'worker-jobs', from: 'worker', to: 'jobs', kind: 'consumes', status: 'proposed' },
    );
    doc.decisions.push({
      id: 'jobs',
      subject: { pieces: ['jobs', 'worker'] },
      question: 'Run exports in the background?',
      reason: 'Exports take minutes.',
      outcome: 'adopt',
    });
    doc.requirements.push({
      id: 'exports',
      text: 'Export a trip as PDF without freezing the screen',
      source: 'free',
      priority: 'should',
      acceptance: 'The export runs in the background.',
      needs: ['jobs.background'],
    });
    assert.deepEqual(prTitles(promptOf(doc)!), ['Add Node.js worker', 'Add pg-boss']);
  });

  test('the same document always gives the same prompt, whatever the list order', () => {
    const doc = turistar();
    const shuffled = parseDocument(serialize(doc));
    shuffled.pieces.reverse();
    shuffled.connections.reverse();
    shuffled.requirements.reverse();
    shuffled.decisions.reverse();
    assert.equal(promptOf(shuffled), promptOf(doc));
  });

  test('in a document, linking a requirement to a piece makes it needed', () => {
    const doc = turistar();
    doc.requirements.push({
      id: 'place-photos',
      text: 'Show photos and a summary of each place',
      source: 'free',
      priority: 'could',
      acceptance: '',
      pieces: ['wikidata'],
    });
    const p = planFromDocument(doc);
    assert.ok(!p.analysis.issues.some((i) => i.code === 'piece.removable'));
    assert.match(p.prompt!.text, /\*\*\[COULD\] Show photos and a summary of each place\*\* \*\(met by Wikidata\)\*/);
  });
});

describe('decisions: proposing, comparing and deciding', () => {
  const codes = (doc: ArchitectureDocument, id: string) =>
    analyze(doc)
      .issues.filter((i) => i.refs[0] === id)
      .map((i) => `${i.level} ${i.code} ${i.refs.slice(1).join(',')}`.trim());
  const search = (doc: ArchitectureDocument) => proposePiece(doc, { kind: 'search', tech: 'meilisearch', from: 'web' });

  test('proposing a piece adds it with its connection and a pending decision, and blocks until decided', () => {
    const doc = turistar();
    const r = search(doc);
    assert.deepEqual(r, { piece: 'meilisearch', connection: 'web-reads-meilisearch', decision: 'bring-meilisearch' });
    assert.deepEqual(
      doc.connections.find((c) => c.id === r.connection),
      { id: 'web-reads-meilisearch', from: 'web', to: 'meilisearch', kind: 'reads', status: 'proposed' },
    );
    assert.equal(doc.decisions.find((d) => d.id === r.decision)!.question, 'Bring Meilisearch?');
    assert.equal(promptOf(doc), null);
  });

  test('before deciding: a piece that gains no requirement is pointed out', () => {
    const doc = turistar();
    search(doc);
    assert.deepEqual(codes(doc, 'meilisearch'), [
      'block decision.pending bring-meilisearch',
      'warn decision.gains-nothing',
    ]);
  });

  test('before deciding: when something already provides it, the warning names what', () => {
    const doc = turistar();
    proposePiece(doc, { kind: 'auth', tech: 'clerk', from: 'web' });
    assert.deepEqual(codes(doc, 'clerk'), [
      'block decision.pending bring-clerk',
      'warn decision.already-solved supabase-auth',
    ]);
    assert.match(
      describeIssue(
        analyze(doc).issues.find((i) => i.code === 'decision.already-solved')!,
        doc,
      ),
      /Clerk: Supabase Auth already provides what it would bring/,
    );
  });

  test('a requirement linked to the proposal: the comparison shows what it gains, the warning goes away', () => {
    const doc = turistar();
    search(doc);
    doc.requirements.push({
      id: 'place-search',
      text: 'Find places by name, tolerating typos',
      source: 'free',
      priority: 'should',
      acceptance: '',
      pieces: ['meilisearch'],
    });
    assert.deepEqual(codes(doc, 'meilisearch'), ['block decision.pending bring-meilisearch']);
  });

  test('deferring needs a reason and a condition; then the prompt lists it as deferred and plans nothing for it', () => {
    const doc = turistar();
    search(doc);
    const d = doc.decisions.find((x) => x.id === 'bring-meilisearch')!;
    d.outcome = 'defer';
    assert.deepEqual(
      planFromDocument(doc)
        .blockers.map((i) => i.code)
        .sort(),
      ['decision.condition-missing', 'decision.reason-missing'],
    );
    d.reason = 'Postgres full-text covers the current volume.';
    d.condition = 'More than 50k places or searches slower than 300 ms.';
    const text = promptOf(doc)!;
    assert.match(
      text,
      /- \*\*Bring Meilisearch\?\*\* Meilisearch\. Postgres full-text covers the current volume\. \*\*Reopen when:\*\* More than 50k places/,
    );
    assert.deepEqual(prTitles(text), []);
  });

  test('rejecting records it; adopting gives one PR with its connection', () => {
    const doc = turistar();
    search(doc);
    const d = doc.decisions.find((x) => x.id === 'bring-meilisearch')!;
    Object.assign(d, { outcome: 'reject', reason: 'Search is not a priority this year.' });
    assert.match(promptOf(doc)!, /### Rejected — do not introduce\n- \*\*Bring Meilisearch\?\*\*/);
    Object.assign(d, { outcome: 'adopt', reason: 'Place search is the most requested feature.' });
    const text = promptOf(doc)!;
    assert.deepEqual(prTitles(text), ['Add Meilisearch']);
    assert.match(text, /Next\.js `reads` Meilisearch/);
  });

  test('an adopted decision with a reason justifies a piece no requirement asks for', () => {
    const doc = turistar();
    search(doc);
    Object.assign(
      doc.decisions.find((x) => x.id === 'bring-meilisearch')!,
      { outcome: 'adopt', reason: 'Indexing starts before the feature ships.' },
    );
    assert.ok(!codes(doc, 'meilisearch').some((x) => x.includes('unjustified')));
  });

  test('a new connection between pieces that stay becomes its own PR', () => {
    const doc = turistar();
    addConnection(doc, 'web', 'posthog', 'calls');
    assert.deepEqual(prTitles(promptOf(doc)!), ['Connect Next.js to PostHog']);
  });

  test('the fields of a decision: an optional one left empty goes away, and so does the condition of one no longer deferred', () => {
    const doc = turistar(),
      d = doc.decisions.find((x) => x.id === 'offline-editing')!;
    editDecision(doc, d.id, 'alternatives', 'polling, , service worker ');
    editDecision(doc, d.id, 'cost', 'Two weeks');
    assert.deepEqual([d.alternatives, d.cost], [['polling', 'service worker'], 'Two weeks']);
    editDecision(doc, d.id, 'alternatives', ' ');
    editDecision(doc, d.id, 'cost', ' ');
    editDecision(doc, d.id, 'outcome', 'reject');
    assert.ok(!('alternatives' in d) && !('cost' in d) && !('condition' in d));
  });

  test('a requirement can be written, linked and taken out, with the links to it', () => {
    const doc = turistar(),
      before = serialize(doc);
    const id = addRequirement(doc, 'Export a trip');
    editRequirement(doc, id, { priority: 'must', acceptance: 'A PDF downloads.', pieces: ['web'] });
    assert.ok(analyze(doc).evaluation.requirements[id]!.met);
    editRequirement(doc, id, { pieces: [] });
    assert.ok(!('pieces' in doc.requirements.find((r) => r.id === id)!));
    doc.decisions[0]!.requirements!.push(id);
    removeRequirement(doc, id);
    assert.equal(serialize(doc), before);
  });

  test('dropping a proposal also takes its steps out of the flows', () => {
    const doc = turistar(),
      before = serialize(doc),
      { piece, decision } = search(doc);
    doc.flows[0]!.steps.push({ piece });
    dropProposal(doc, decision);
    assert.equal(serialize(doc), before);
  });

  test('dropping a proposal leaves the document as it was', () => {
    const doc = turistar(),
      before = serialize(doc);
    const r = search(doc);
    doc.requirements.push({
      id: 'place-search',
      text: 'Find places',
      source: 'free',
      priority: 'could',
      acceptance: '',
      pieces: ['meilisearch', 'supabase-db'],
    });
    dropProposal(doc, r.decision);
    doc.requirements = doc.requirements.filter((x) => x.id !== 'place-search');
    assert.equal(serialize(doc), before);
  });

  test('existing pieces are not a proposal; a proposed piece without decision gets one', () => {
    const doc = turistar();
    dropProposal(doc, 'realtime-transport');
    assert.ok(doc.pieces.some((p) => p.id === 'supabase-realtime'));
    doc.pieces.push({ id: 'typesense', kind: 'search', tech: 'typesense', status: 'proposed' });
    assert.equal(openDecision(doc, 'typesense'), 'bring-typesense');
    assert.equal(openDecision(doc, 'typesense'), 'bring-typesense');
    assert.equal(uniqueId(doc, 'typesense'), 'typesense-2');
  });
});

describe('removing', () => {
  test('marking a piece for removal and keeping it after all restores the document', () => {
    const doc = turistar(),
      before = serialize(doc);
    assert.equal(markRemoval(doc, 'wikidata', 'Not used anymore.'), 'remove-wikidata');
    assert.equal(doc.pieces.find((p) => p.id === 'wikidata')!.status, 'removing');
    cancelRemoval(doc, 'wikidata');
    assert.equal(serialize(doc), before);
  });

  test('removing a piece with a past decision keeps its history and needs no duplicate warning', () => {
    const doc = turistar();
    markRemoval(doc, 'supabase-realtime', 'Collaboration moves to a CRDT service.');
    const codes = planFromDocument(doc).blockers.map((i) => i.code);
    assert.ok(!codes.includes('decision.duplicate'));
    assert.ok(!codes.includes('removal.reason-missing'));
    assert.ok(codes.includes('requirement.unmet'), 'collaboration is a must and falls without Realtime');
    assert.ok(
      doc.decisions.some((d) => d.id === 'realtime-transport'),
      'the past decision stays',
    );
  });

  test('a piece marked in the file without its removal decision blocks; keeping it leaves the past decision', () => {
    const doc = turistar(),
      before = serialize(doc);
    doc.pieces.find((p) => p.id === 'supabase-realtime')!.status = 'removing';
    assert.ok(planFromDocument(doc).blockers.some((i) => i.code === 'removal.reason-missing'));
    cancelRemoval(doc, 'supabase-realtime');
    assert.equal(serialize(doc), before);
  });

  test('a removal that was rejected is adopted again when the piece is marked again', () => {
    const doc = turistar(),
      id = markRemoval(doc, 'wikidata', 'Not used anymore.')!;
    editDecision(doc, id, 'outcome', 'reject');
    assert.ok(planFromDocument(doc).blockers.some((i) => i.code === 'removal.not-adopted'));
    markRemoval(doc, 'wikidata');
    assert.deepEqual(planFromDocument(doc).blockers, []);
    assert.equal(doc.decisions.find((d) => d.id === id)!.reason, 'Not used anymore.');
  });

  test('a proposed piece cannot be marked for removal: it is dropped instead', () => {
    const doc = turistar();
    const { piece } = proposePiece(doc, { kind: 'search', tech: 'meilisearch', from: 'web' });
    assert.equal(markRemoval(doc, piece, 'x'), null);
  });

  test('a connection marked for removal between pieces that stay becomes its own PR', () => {
    const doc = turistar();
    doc.connections.find((c) => c.id === 'web-db-privileged')!.status = 'removing';
    const p = planFromDocument(doc);
    assert.deepEqual(p.blockers, []);
    const text = p.prompt!.text;
    assert.doesNotMatch(text, /No change is planned/);
    assert.deepEqual(prTitles(p.prompt!.text), ['Disconnect Next.js from PostgreSQL']);
    assert.match(text, /service role, username availability only/);
  });

  test('the connections of a piece that leaves are removed in its PR, not again on their own', () => {
    const doc = turistar();
    markRemoval(doc, 'wikidata', 'Covers come from the publisher feed.');
    doc.connections.find((c) => c.id === 'wikidata-images')!.status = 'removing';
    assert.deepEqual(prTitles(promptOf(doc)!), ['Remove Wikidata']);
  });

  test('a removal not adopted blocks and says why; no Remove PR', () => {
    for (const outcome of ['reject', 'defer', 'pending'] as const) {
      const doc = turistar();
      markRemoval(doc, 'wikidata', 'Covers come from the publisher feed.');
      Object.assign(
        doc.decisions.find((d) => d.id === 'remove-wikidata')!,
        { outcome, condition: 'Next quarter.' },
      );
      const p = planFromDocument(doc);
      assert.equal(p.prompt, null, outcome);
      assert.deepEqual(
        p.blockers.map((i) => `${i.code}:${i.refs[0]}`),
        ['removal.not-adopted:wikidata'],
        outcome,
      );
    }
  });
});
