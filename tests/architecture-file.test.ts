// A new project's prompt carries its architecture.json: the first PR saves it and the rules keep it current.
import test from 'node:test';
import assert from 'node:assert/strict';
import { planFromConfig } from '../src/form/plan.ts';
import { parseDocument } from '../src/model/serialize.ts';
import { defaults, promptOf, turistar } from './helpers.ts';

/** The JSON in the appendix of a prompt, or null. */
function appendix(text: string): string | null {
  const m = /## Appendix: architecture\.json\n\n.*\n\n(`{3,})json\n([\s\S]*?)\n\1/.exec(text);
  return m ? m[2]! : null;
}
const prBlock = (text: string, head: RegExp) => {
  const i = text.search(head);
  const j = text.indexOf('\n### ', i + 4);
  return text.slice(i, j < 0 ? undefined : j);
};

test('a new project in the form: PR 1 saves architecture.json and the agent rule, and the file is the finished system', () => {
  const p = planFromConfig(defaults());
  const { text } = p.prompt!;
  assert.equal(text.match(/\*\*Also in this PR:\*\*/g)!.length, 1);
  const pr1 = prBlock(text, /### PR 1 — /);
  assert.match(
    pr1,
    /\*\*Also in this PR:\*\* Save the file in \*\*Appendix: architecture\.json\*\* as `architecture\.json` at the repository root/,
  );
  assert.match(pr1, /`AGENTS\.md` at the root; create it if there is none/);
  assert.match(
    pr1,
    /every PR that adds, removes or reconnects a piece of the architecture updates `architecture\.json` in the same PR/,
  );
  assert.match(
    text,
    /- Keep `architecture\.json` current: every PR that adds, removes or reconnects a piece updates it in the same PR\./,
  );
  const file = parseDocument(appendix(text)!);
  assert.equal(file.project.mode, 'existing');
  const ev = p.analysis.evaluation;
  for (const piece of file.pieces)
    assert.equal(piece.status, ev.pieces[piece.id]!.active ? 'existing' : 'proposed', piece.id);
  assert.deepEqual(
    file.pieces.filter((x) => x.status === 'proposed').map((x) => x.id),
    ['hosting'],
    'the deferred deployment target is not built',
  );
  assert.equal(file.decisions.find((d) => d.id === 'choose-hosting')!.outcome, 'defer');
  // Reopened, it plans nothing more: everything the prompt builds is already in it.
  assert.match(promptOf(file)!, /No change is planned for \*\*acme\*\*/);
});

test('one PR for everything: the same line goes into that PR', () => {
  const { text } = planFromConfig(defaults({ strategy: 'single' })).prompt!;
  assert.match(prBlock(text, /### Single PR — Bootstrap/), /\*\*Also in this PR:\*\* Save the file/);
  assert.ok(appendix(text));
});

test('a new project as a document: PR 1 saves it, and the file reopens with nothing to build', () => {
  const { doc } = planFromConfig(defaults());
  assert.equal(doc.project.mode, 'new');
  const text = promptOf(doc)!;
  assert.match(
    prBlock(text, /### PR 1: /),
    /- \*\*Also in this PR:\*\* Save the file in \*\*Appendix: architecture\.json\*\*/,
  );
  assert.equal(text.match(/\*\*Also in this PR:\*\*/g)!.length, 1);
  assert.match(text, /- Keep `architecture\.json` current/);
  const file = parseDocument(appendix(text)!);
  assert.ok(file.pieces.filter((x) => x.id !== 'hosting').every((x) => x.status === 'existing'));
  assert.ok(file.connections.every((c) => c.status === 'existing'));
  assert.match(promptOf(file)!, /No change is planned/);
});

test('an existing system gets no appendix: its rule already says to update the file it has', () => {
  const text = promptOf(turistar())!;
  assert.equal(appendix(text), null);
  assert.doesNotMatch(text, /Also in this PR/);
  const existing = planFromConfig(defaults({ repoType: 'existing', present: ['email'] })).prompt!.text;
  assert.equal(appendix(existing), null);
  assert.doesNotMatch(existing, /Also in this PR/);
});

test('the appendix sits in a fence longer than any in its texts', () => {
  const p = planFromConfig(
    defaults({ customRequirements: [{ id: 'r1', text: 'Show ```json {} ``` and ```` in a page' }] }),
  );
  assert.match(p.prompt!.text, /\n`{5}json\n/);
  assert.equal(
    parseDocument(appendix(p.prompt!.text)!).requirements.find((r) => r.id === 'free-r1')!.text,
    'Show ```json {} ``` and ```` in a page',
  );
});

test('an empty document says what it does not have, instead of leaving it out', () => {
  const text = promptOf({
    schemaVersion: 1,
    project: { id: 't', name: 'T', mode: 'existing' },
    strategies: {},
    pieces: [],
    connections: [],
    requirements: [],
    decisions: [],
    flows: [],
  })!;
  for (const line of [
    'No requirements are declared.',
    'No decisions are recorded.',
    '## 4. Changes\n\nNone.',
    '- [ ] Nothing to deliver: no change is planned.',
  ])
    assert.ok(text.includes(line), line);
});
