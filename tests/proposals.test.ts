// A piece can be proposed to the end from the page: with the worker, the backend and the connections it needs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { addConnection, applyFix, dropConnection, fixesFor, proposePiece } from '../src/model/edit.ts';
import { compare } from '../src/model/evaluate.ts';
import { describeIssue } from '../src/model/messages.ts';
import { analyze } from '../src/model/rules.ts';
import type { ArchitectureDocument } from '../src/model/types.ts';
import { promptOf, prTitles, turistar } from './helpers.ts';

const adopt = (doc: ArchitectureDocument, id: string) => {
  const d = doc.decisions.find((x) => x.id === id)!;
  d.outcome = 'adopt';
  d.reason = 'Imports run in the background.';
};
const blockers = (doc: ArchitectureDocument) =>
  analyze(doc)
    .issues.filter((i) => i.level === 'block')
    .map((i) => describeIssue(i, doc));

test('BullMQ needs Redis (queue.backend) as well as a worker', () => {
  const doc = turistar();
  const r = proposePiece(doc, { kind: 'queue', tech: 'bullmq', from: 'web' });
  adopt(doc, r.decision);
  const [worker, redis, ...rest] = blockers(doc);
  assert.match(worker!, /BullMQ needs a “consumes” connection from app worker ts/);
  assert.match(redis!, /BullMQ needs something that provides “queue\.backend”/);
  assert.deepEqual(rest, []);
});

test('the fixes each queue is offered, and BullMQ with its worker and Redis gives the PRs in dependency order', () => {
  const offered = (tech: string) => {
    const doc = turistar();
    const r = proposePiece(doc, { kind: 'queue', tech, from: 'web' });
    return fixesFor(doc, r.piece).map((f) => (f.type === 'connect-app' ? 'an app to consume it' : f.adds));
  };
  assert.deepEqual(offered('bullmq'), ['worker', 'Redis']);
  assert.deepEqual(offered('pg-boss'), ['worker']);
  assert.deepEqual(offered('kafka'), ['an app to consume it']);
  assert.deepEqual(offered('inngest'), ['an app to consume it']);

  const doc = turistar();
  const r = proposePiece(doc, { kind: 'queue', tech: 'bullmq', from: 'web' });
  for (const fix of fixesFor(doc, r.piece)) assert.ok(applyFix(doc, fix));
  assert.deepEqual(fixesFor(doc, r.piece), []);
  assert.deepEqual(doc.decisions.find((d) => d.id === r.decision)!.subject.pieces, ['bullmq', 'worker', 'redis']);
  const worker = doc.pieces.find((p) => p.id === 'worker')!;
  assert.deepEqual(
    { kind: worker.kind, tech: worker.tech, app: worker.app, status: worker.status },
    { kind: 'app', tech: 'node-worker', app: { role: 'worker', eco: 'ts' }, status: 'proposed' },
  );
  // The comparison takes the decision's pieces together: with all of them the queue misses nothing.
  assert.deepEqual(compare(doc, ['bullmq', 'worker', 'redis']).with.pieces.bullmq!.unmet, []);
  assert.ok(compare(doc, ['bullmq']).with.pieces.bullmq!.unmet.length > 0);
  adopt(doc, r.decision);
  assert.deepEqual(blockers(doc), []);
  assert.deepEqual(prTitles(promptOf(doc)!), ['Add Redis', 'Add worker', 'Add BullMQ']);
});

test('Kafka is consumed by an existing app, by a proposed connection', () => {
  const doc = turistar();
  const r = proposePiece(doc, { kind: 'queue', tech: 'kafka', from: 'web' });
  const [fix] = fixesFor(doc, r.piece);
  assert.equal(applyFix(doc, fix!, 'nope'), null, 'only an offered app');
  assert.equal(applyFix(doc, fix!, 'web'), 'web-consumes-kafka');
  adopt(doc, r.decision);
  assert.deepEqual(blockers(doc), []);
  assert.deepEqual(prTitles(promptOf(doc)!), ['Add Apache Kafka']);
});

test('an application can be proposed, and connected to an existing piece; a proposed connection can be taken out', () => {
  const doc = turistar();
  const r = proposePiece(doc, { kind: 'app', tech: 'chi', name: 'places-api', app: { role: 'api', eco: 'go' } });
  assert.deepEqual(
    doc.pieces.find((p) => p.id === r.piece),
    {
      id: 'places-api',
      kind: 'app',
      tech: 'chi',
      label: 'places-api',
      status: 'proposed',
      app: { role: 'api', eco: 'go' },
    },
  );
  const c = addConnection(doc, r.piece, 'supabase-db', 'reads-writes')!;
  assert.equal(addConnection(doc, r.piece, r.piece, 'calls'), null);
  assert.deepEqual(compare(doc, [r.piece]).toolchains, ['go']);
  dropConnection(doc, c);
  assert.ok(!doc.connections.some((x) => x.id === c));
  dropConnection(doc, 'web-db-privileged');
  assert.ok(
    doc.connections.some((x) => x.id === 'web-db-privileged'),
    'an existing connection is never dropped this way',
  );
});

test('a connection being removed can be proposed again', () => {
  const doc = turistar(),
    { from, to, kind, id } = doc.connections[0]!;
  assert.equal(addConnection(doc, from, to, kind), id, 'one that stays is not repeated');
  doc.connections[0]!.status = 'removing';
  assert.notEqual(addConnection(doc, from, to, kind), id);
});
