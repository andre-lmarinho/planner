// Item 5: the document a form exports plans the same work the form does.
import test from 'node:test';
import assert from 'node:assert/strict';
import { planFromConfig, planFromDocument } from '../src/model/planner.ts';
import { parseDocument, serialize } from '../src/model/serialize.ts';
import { promptText } from '../src/model/prompt.ts';
import type { PromptBlock } from '../src/model/prompt.ts';
// @ts-ignore legacy JS modules without types
import { normalize } from '../src/configuration/normalize.js';
// @ts-ignore legacy JS modules without types
import { DEFAULT } from '../src/configuration/defaults.js';

/** The default example as an existing repository, with every scope marked present but `missing`. */
function existing(missing: string[]) {
  const c = normalize(structuredClone({ ...DEFAULT, repoType: 'existing' }));
  const units = planFromConfig(c).legacy.units.map((u: { id: string }) => u.id);
  return normalize({ ...c, present: units.filter((id: string) => !missing.includes(id)) });
}
const reopen = (c: unknown) => planFromDocument(parseDocument(serialize(planFromConfig(c).doc)));
const prs = (blocks: PromptBlock[] | null) => promptText(blocks!).split('\n').filter((l) => l.startsWith('### PR '));

test('an existing repository missing only Resend: the reopened document builds only Resend and keeps hosting deferred', () => {
  const c = existing(['email']);
  assert.equal(planFromConfig(c).legacy.plan.prs.length, 1);
  const p = reopen(c);
  assert.equal(p.doc.project.mode, 'existing');
  assert.deepEqual(prs(p.blocks), ['### PR 1: Add Resend']);
  const resend = p.doc.pieces.find((x) => x.id === 'email')!;
  assert.equal(resend.status, 'proposed');
  const why = p.doc.decisions.find((d) => d.id === 'add-email')!;
  assert.deepEqual([why.outcome, why.reason], ['adopt', 'The repository does not have it yet: the form plans Resend as part of this change, and it is not marked as already in the repository.']);
  assert.ok(p.doc.pieces.filter((x) => x.id !== 'email' && x.id !== 'hosting').every((x) => x.status === 'existing'));
  assert.equal(p.doc.connections.find((x) => x.to === 'email')!.status, 'proposed');
  const text = promptText(p.blocks!);
  assert.match(text, /### Deferred — do not implement\n- \*\*Where is it deployed\?\*\* Deployment target\. Hosting is chosen once the first version runs end to end\. \*\*Reopen when:\*\* The first version is ready for real users\./);
});

test('scopes still to build that are no piece are named, not lost in silence', () => {
  const p = planFromConfig(existing(['email', 'logging', 'authz']));
  assert.deepEqual(p.unplanned.map((u) => u.id).sort(), ['authz', 'logging']);
  assert.deepEqual(planFromConfig(existing(['email'])).unplanned, []);
  assert.deepEqual(planFromConfig(normalize(structuredClone(DEFAULT))).unplanned, [], 'a new project builds everything');
});

test('a new project: the document builds everything, and hosting is deferred there too', () => {
  const c = normalize(structuredClone(DEFAULT));
  const p = reopen(c);
  assert.equal(p.doc.project.mode, 'new');
  assert.equal(planFromConfig(c).legacy.plan.prs.length, 7);
  assert.equal(prs(p.blocks).length, 19);
  assert.equal(p.doc.decisions.find((d) => d.id === 'choose-hosting')!.outcome, 'defer');
});

test('an undecided deployment target blocks once in the form, and the exported document blocks on it too', () => {
  const c = normalize({ ...structuredClone(DEFAULT), deferrals: undefined });
  const form = planFromConfig(c);
  assert.deepEqual(form.blockers.map((i) => i.code), ['decision.deploy-undecided']);
  const p = reopen(c);
  assert.deepEqual(p.blockers.map((i) => `${i.code}:${i.refs[0]}`), ['decision.pending:hosting']);
});
