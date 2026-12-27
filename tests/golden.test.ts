// A whole prompt, read by a person: how its parts come together under each way to cut the work, for a repository that
// already has some of it, and for a document. What each part says is tested on its own, in the other files.
// After a change meant to alter them: npm run test:goldens, and read the diff.
import test, { type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import { removalDecisionId } from '../src/model/document.ts';
import { applyFix, fixesFor, proposePiece } from '../src/model/edit.ts';
import { planOf, promptOf, turistar } from './helpers.ts';

const reviewed = (t: TestContext, name: string, prompt: string) =>
  t.assert.fileSnapshot(prompt, fileURLToPath(new URL(`./fixtures/${name}.md`, import.meta.url)), {
    serializers: [(text: string) => text],
  });

for (const strategy of ['grouped', 'single', 'per-tech'])
  test(`the example, ${strategy}`, (t) => reviewed(t, `default-${strategy}`, planOf({ strategy }).prompt!.text));
test('an existing repository', (t) =>
  reviewed(
    t,
    'existing-repo',
    planOf({ repoType: 'existing', present: ['tool:ts', 'tool:go', 'ts', 'app:a1', 'app:a2', 'db'] }).prompt!.text,
  ));
test('a document that adds a queue with its worker and its Redis, removes a piece, defers one and rejects another', (t) => {
  const doc = turistar(),
    settle = (id: string, outcome: 'adopt' | 'reject', reason: string) =>
      Object.assign(
        doc.decisions.find((d) => d.id === id)!,
        { outcome, reason },
      );
  const queue = proposePiece(doc, { kind: 'queue', tech: 'bullmq', from: 'web' });
  for (const fix of fixesFor(doc, queue.piece)) applyFix(doc, fix);
  doc.pieces.find((p) => p.id === queue.piece)!.settings = { retries: '3' };
  doc.requirements.push({
    id: 'imports',
    text: 'Import a trip from a file',
    source: 'free',
    priority: 'should',
    acceptance: 'A large file imports without blocking the page.',
    pieces: [queue.piece],
  });
  settle(queue.decision, 'adopt', 'Imports are too slow for a request.');
  settle(
    proposePiece(doc, { kind: 'realtime', tech: 'pusher', from: 'web' }).decision,
    'reject',
    'Supabase Realtime already does it.',
  );
  doc.pieces.find((p) => p.id === 'posthog')!.status = 'removing';
  doc.decisions.push({
    id: removalDecisionId('posthog'),
    subject: { pieces: ['posthog'] },
    question: 'Remove PostHog?',
    reason: 'Nobody reads it.',
    outcome: 'adopt',
  });
  reviewed(t, 'document-changes', promptOf(doc)!);
});
