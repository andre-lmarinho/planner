// Item 4: a queue can be proposed to the end from the screen: its worker, its backend and its connections.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseDocument } from '../src/model/serialize.ts';
import { proposePiece, fixesFor, applyFix, addConnection, dropConnection } from '../src/model/edit.ts';
import { analyze, compare } from '../src/model/engine.ts';
import { planFromDocument } from '../src/model/planner.ts';
import { promptText } from '../src/model/prompt.ts';
import { fromLegacyConfig } from '../src/model/legacy.ts';
// @ts-ignore legacy JS modules without types
import { normalize } from '../src/configuration/normalize.js';
// @ts-ignore legacy JS modules without types
import { DEFAULT } from '../src/configuration/defaults.js';

const TURISTAR = fs.readFileSync(new URL('./fixtures/turistar.architecture.json', import.meta.url), 'utf8');
const turistar = () => parseDocument(TURISTAR);
const adopt = (doc: ReturnType<typeof turistar>, id: string) => { const d = doc.decisions.find((x) => x.id === id)!; d.outcome = 'adopt'; d.reason = 'Imports run in the background.'; };
const blockers = (doc: ReturnType<typeof turistar>) => analyze(doc).issues.filter((i) => i.level === 'block').map((i) => `${i.code}:${i.refs[0]}:${i.params?.condition || ''}`);
const prTitles = (doc: ReturnType<typeof turistar>) => promptText(planFromDocument(doc).blocks!).split('\n').filter((l) => l.startsWith('### PR '));

test('BullMQ needs Redis (queue.backend) as well as a worker', () => {
  const doc = turistar();
  const r = proposePiece(doc, { kind: 'queue', tech: 'bullmq', from: 'web' });
  adopt(doc, r.decision);
  assert.deepEqual(blockers(doc).sort(), ['piece.requires-unmet:bullmq:capability:queue.backend', 'piece.requires-unmet:bullmq:connection:consumes:in:app/worker/ts']);
});

test('the fixes each queue is offered, and BullMQ with its worker and Redis gives the PRs in dependency order', () => {
  const offered = (tech: string) => { const doc = turistar(); const r = proposePiece(doc, { kind: 'queue', tech, from: 'web' }); return fixesFor(doc, r.piece).map((f) => f.label); };
  assert.deepEqual(offered('bullmq'), ['Add worker', 'Add Redis']);
  assert.deepEqual(offered('pg-boss'), ['Add worker']);
  assert.deepEqual(offered('kafka'), ['Connect an app']);
  assert.deepEqual(offered('inngest'), ['Connect an app']);

  const doc = turistar();
  const r = proposePiece(doc, { kind: 'queue', tech: 'bullmq', from: 'web' });
  for (let f = fixesFor(doc, r.piece); f.length; f = fixesFor(doc, r.piece)) assert.ok(applyFix(doc, f[0]!));
  assert.deepEqual(doc.decisions.find((d) => d.id === r.decision)!.subject.pieces, ['bullmq', 'worker', 'redis']);
  const worker = doc.pieces.find((p) => p.id === 'worker')!;
  assert.deepEqual({ kind: worker.kind, tech: worker.tech, app: worker.app, status: worker.status }, { kind: 'app', tech: 'node-worker', app: { role: 'worker', eco: 'ts' }, status: 'proposed' });
  // The comparison takes the decision's pieces together: with all of them the queue misses nothing.
  assert.deepEqual(compare(doc, ['bullmq', 'worker', 'redis']).with.pieces.bullmq!.unmet, []);
  assert.ok(compare(doc, ['bullmq']).with.pieces.bullmq!.unmet.length > 0);
  adopt(doc, r.decision);
  assert.deepEqual(blockers(doc), []);
  assert.deepEqual(prTitles(doc), ['### PR 1: Add Redis', '### PR 2: Add worker', '### PR 3: Add BullMQ']);
});

test('Kafka is consumed by an existing app, by a proposed connection', () => {
  const doc = turistar();
  const r = proposePiece(doc, { kind: 'queue', tech: 'kafka', from: 'web' });
  const [fix] = fixesFor(doc, r.piece);
  assert.equal(applyFix(doc, fix!, 'nope'), null, 'only an offered app');
  assert.equal(applyFix(doc, fix!, 'web'), 'web-consumes-kafka');
  adopt(doc, r.decision);
  assert.deepEqual(blockers(doc), []);
  assert.deepEqual(prTitles(doc), ['### PR 1: Add Apache Kafka']);
});

test('an application can be proposed, and connected to an existing piece; a proposed connection can be taken out', () => {
  const doc = turistar();
  const r = proposePiece(doc, { kind: 'app', tech: 'chi', name: 'places-api', app: { role: 'api', eco: 'go' } });
  assert.deepEqual(doc.pieces.find((p) => p.id === r.piece), { id: 'places-api', kind: 'app', tech: 'chi', label: 'places-api', status: 'proposed', app: { role: 'api', eco: 'go' } });
  const c = addConnection(doc, r.piece, 'supabase-db', 'reads-writes')!;
  assert.equal(addConnection(doc, r.piece, r.piece, 'calls'), null);
  assert.deepEqual(compare(doc, [r.piece]).toolchains, ['go']);
  dropConnection(doc, c);
  assert.ok(!doc.connections.some((x) => x.id === c));
  dropConnection(doc, 'web-db-privileged');
  assert.ok(doc.connections.some((x) => x.id === 'web-db-privileged'), 'an existing connection is never dropped this way');
});

test('a form whose queue lives in Redis keeps its Redis in the document, cache or not', () => {
  const c = structuredClone(DEFAULT);
  c.apps.push({ id: 'a3', name: 'worker', kind: 'worker', eco: 'go', framework: 'go-worker' });
  Object.assign(c, { jobs: 'asynq', serverCache: 'none', rateLimit: 'memory' });
  const doc = fromLegacyConfig(normalize(c));
  const redis = doc.pieces.find((p) => p.tech === 'redis')!;
  assert.deepEqual(redis.provides, ['cache.shared', 'queue.backend']);
  assert.deepEqual(blockers(doc), []);
});
