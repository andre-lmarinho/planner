// The document a form exports plans the same work the form does.
import test from 'node:test';
import assert from 'node:assert/strict';
import { planFromConfig } from '../src/form/plan.ts';
import { planFromDocument } from '../src/model/plan.ts';
import { parseDocument, serialize } from '../src/model/serialize.ts';
import { defaults } from './helpers.ts';

/** The default example as an existing repository, with every scope marked present but `missing`. */
function existing(missing: string[]) {
  const units = planFromConfig(defaults({ repoType: 'existing' })).units.map((u) => u.id);
  return defaults({ repoType: 'existing', present: units.filter((id) => !missing.includes(id)) });
}
const reopen = (c: Record<string, any>) => planFromDocument(parseDocument(serialize(planFromConfig(c).doc)));

test('an existing repository missing only Resend: the reopened document builds only Resend and keeps hosting deferred', () => {
  const c = existing(['email']);
  assert.equal(planFromConfig(c).prs!.length, 1);
  const p = reopen(c);
  assert.equal(p.doc.project.mode, 'existing');
  assert.deepEqual(
    p.prs!.map((x) => x.title),
    ['Add Resend'],
  );
  const resend = p.doc.pieces.find((x) => x.id === 'email')!;
  assert.equal(resend.status, 'proposed');
  const why = p.doc.decisions.find((d) => d.id === 'add-email')!;
  assert.deepEqual(
    [why.outcome, why.reason],
    [
      'adopt',
      'The repository does not have it yet: the form plans Resend as part of this change, and it is not marked as already in the repository.',
    ],
  );
  assert.ok(p.doc.pieces.filter((x) => x.id !== 'email' && x.id !== 'hosting').every((x) => x.status === 'existing'));
  assert.equal(p.doc.connections.find((x) => x.to === 'email')!.status, 'proposed');
  assert.match(
    p.prompt!.text,
    /### Deferred — do not implement\n- \*\*Where is it deployed\?\*\* Deployment target\. Hosting is chosen once the first version runs end to end\. \*\*Reopen when:\*\* The first version is ready for real users\./,
  );
});

test('scopes still to build that are no piece are named, not lost in silence', () => {
  const p = planFromConfig(existing(['email', 'logging', 'authz']));
  assert.deepEqual(p.unplanned.map((u) => u.id).sort(), ['authz', 'logging']);
  assert.deepEqual(planFromConfig(existing(['email'])).unplanned, []);
  assert.deepEqual(planFromConfig(defaults()).unplanned, [], 'a new project builds everything');
});

test('a new project: the document builds everything, and hosting is deferred there too', () => {
  const c = defaults();
  const p = reopen(c);
  assert.equal(p.doc.project.mode, 'new');
  assert.equal(planFromConfig(c).prs!.length, 7);
  assert.equal(p.prs!.length, 19);
  assert.equal(p.doc.decisions.find((d) => d.id === 'choose-hosting')!.outcome, 'defer');
});

test('an undecided deployment target blocks once in the form, and the exported document blocks on it too', () => {
  const c = defaults({ deferrals: undefined });
  const form = planFromConfig(c);
  assert.deepEqual(
    form.blockers.map((i) => i.code),
    ['decision.deploy-undecided'],
  );
  const p = reopen(c);
  assert.deepEqual(
    p.blockers.map((i) => `${i.code}:${i.refs[0]}`),
    ['decision.pending:hosting'],
  );
});

test('a queue that lives in Redis keeps its Redis, cache or not', () => {
  const c = defaults({ jobs: 'asynq', serverCache: 'none', rateLimit: 'memory' });
  c.apps.push({ id: 'a3', name: 'worker', kind: 'worker', eco: 'go', framework: 'go-worker' });
  const p = reopen(c);
  assert.deepEqual(p.doc.pieces.find((x) => x.tech === 'redis')!.provides, ['cache.shared', 'queue.backend']);
  assert.deepEqual(p.blockers, []);
});
