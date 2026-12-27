// What a decision costs to keep: variables, who runs it, what to maintain. Unknown is said, never zero.
import test from 'node:test';
import assert from 'node:assert/strict';
import { decisionCost } from '../src/model/cost.ts';
import { applyFix, fixesFor, proposePiece } from '../src/model/edit.ts';
import { evaluate } from '../src/model/evaluate.ts';
import { parseDocument, serialize } from '../src/model/serialize.ts';
import type { ArchitectureDocument } from '../src/model/types.ts';
import { promptOf, turistar } from './helpers.ts';

const costOf = (doc: ArchitectureDocument, ids: string[]) => {
  const ev = evaluate(doc);
  return decisionCost(doc, ids, (id) => ev.pieces[id]!.active);
};

test('Stripe: its keys and the webhook to maintain', () => {
  const doc = turistar();
  const r = proposePiece(doc, { kind: 'payments', tech: 'stripe', from: 'web' });
  const c = costOf(doc, [r.piece]);
  assert.deepEqual(c.newEnv, ['STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET']);
  assert.equal(c.pieces[0]!.runBy, 'managed');
  assert.ok(c.pieces[0]!.upkeep!.includes('the webhook endpoint and the events it handles'));
  assert.deepEqual(c.unknown, { env: [], runBy: [], upkeep: [] });
});

test('a queue adds up the costs of the queue, its worker and its Redis', () => {
  const doc = turistar();
  const r = proposePiece(doc, { kind: 'queue', tech: 'bullmq', from: 'web' });
  for (const fix of fixesFor(doc, r.piece)) assert.ok(applyFix(doc, fix));
  assert.deepEqual(fixesFor(doc, r.piece), []);
  const ids = doc.decisions.find((d) => d.id === r.decision)!.subject.pieces;
  const c = costOf(doc, ids);
  assert.deepEqual(c.newEnv, ['REDIS_URL']);
  const upkeep = c.pieces.flatMap((x) => x.upkeep!.map((u) => `${x.piece}: ${u}`));
  assert.deepEqual(upkeep, [
    'bullmq: a worker process to run and monitor',
    'bullmq: failed and retried jobs',
    'worker: a worker application to deploy and monitor',
    'redis: memory limits and the eviction policy',
  ]);
  assert.deepEqual(
    c.pieces.map((x) => x.runBy),
    ['in-app', 'self-hosted', 'either'],
  );
});

test('a variable a staying piece already uses is not new; a custom piece is unknown, not free', () => {
  const doc = turistar();
  const a = proposePiece(doc, { kind: 'database', tech: 'postgres' });
  assert.deepEqual(costOf(doc, [a.piece]).newEnv, [], 'the Turistar already has a Postgres that uses DATABASE_URL');
  const without = turistar();
  for (const p of without.pieces) if (p.kind === 'database' || p.kind === 'platform') p.status = 'removing';
  assert.deepEqual(
    costOf(without, [proposePiece(without, { kind: 'database', tech: 'postgres' }).piece]).newEnv,
    ['DATABASE_URL'],
    'the one that used it is leaving',
  );
  const b = proposePiece(doc, { kind: 'search', tech: 'custom', name: 'Algolia' });
  assert.deepEqual(costOf(doc, [b.piece]).unknown, { env: ['Algolia'], runBy: ['Algolia'], upkeep: ['Algolia'] });
});

test('the cost the team estimates is kept in the document and goes into the prompt', () => {
  const doc = turistar();
  const r = proposePiece(doc, { kind: 'payments', tech: 'stripe', from: 'web' });
  Object.assign(
    doc.decisions.find((d) => d.id === r.decision)!,
    { outcome: 'adopt', reason: 'Paid plans.', cost: 'One person on call for webhook failures.' },
  );
  const again = parseDocument(serialize(doc));
  assert.equal(again.decisions.find((d) => d.id === r.decision)!.cost, 'One person on call for webhook failures.');
  assert.match(
    promptOf(again)!,
    /\*\*Bring Stripe\?\*\* Stripe\. Paid plans\. Estimated cost \(team\): One person on call for webhook failures\./,
  );
});
