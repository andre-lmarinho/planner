// Item 4: a new project's prompt carries its architecture.json; the first PR saves it and the rules keep it current.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { planFromConfig, planFromDocument } from '../src/model/planner.ts';
import { parseDocument } from '../src/model/serialize.ts';
import { promptText } from '../src/model/prompt.ts';
// @ts-ignore legacy JS modules without types
import { normalize } from '../src/configuration/normalize.js';
// @ts-ignore legacy JS modules without types
import { DEFAULT } from '../src/configuration/defaults.js';

const form = (extra = {}) => planFromConfig(normalize({ ...structuredClone(DEFAULT), ...extra }));
const formText = (p: ReturnType<typeof form>) => p.blocks!.map((b) => b.text).join('\n');
/** The JSON in the appendix of a prompt, or null. */
function appendix(text: string): string | null {
  const m = /## Appendix: architecture\.json\n\n.*\n\n(`{3,})json\n([\s\S]*?)\n\1/.exec(text);
  return m ? m[2]! : null;
}
const prBlock = (text: string, head: RegExp) => { const i = text.search(head); const j = text.indexOf('\n### ', i + 4); return text.slice(i, j < 0 ? undefined : j); };

test('a new project in the form: PR 1 saves architecture.json and the agent rule, and the file is the finished system', () => {
  const p = form();
  const text = formText(p);
  assert.equal(text.match(/\*\*Also in this PR:\*\*/g)!.length, 1);
  const pr1 = prBlock(text, /### PR 1 — /);
  assert.match(pr1, /\*\*Also in this PR:\*\* Save the file in \*\*Appendix: architecture\.json\*\* as `architecture\.json` at the repository root/);
  assert.match(pr1, /`AGENTS\.md` at the root; create it if there is none/);
  assert.match(pr1, /every PR that adds, removes or reconnects a piece of the architecture updates `architecture\.json` in the same PR/);
  assert.match(text, /- Keep `architecture\.json` current: every PR that adds, removes or reconnects a piece updates it in the same PR\./);
  const file = parseDocument(appendix(text)!);
  assert.equal(file.project.mode, 'existing');
  const ev = p.analysis.evaluation;
  for (const piece of file.pieces) assert.equal(piece.status, ev.pieces[piece.id]!.active ? 'existing' : 'proposed', piece.id);
  assert.deepEqual(file.pieces.filter((x) => x.status === 'proposed').map((x) => x.id), ['hosting'], 'the deferred deployment target is not built');
  assert.equal(file.decisions.find((d) => d.id === 'choose-hosting')!.outcome, 'defer');
  // Reopened, it plans nothing more: everything the prompt builds is already in it.
  assert.match(promptText(planFromDocument(file).blocks!), /No change is planned for \*\*acme\*\*/);
});

test('one PR for everything: the same line goes into that PR', () => {
  const text = formText(form({ strategy: 'single' }));
  assert.match(prBlock(text, /### Single PR — Bootstrap/), /\*\*Also in this PR:\*\* Save the file/);
  assert.ok(appendix(text));
});

test('a new project as a document: PR 1 saves it, and the file reopens with nothing to build', () => {
  const doc = form().doc;
  assert.equal(doc.project.mode, 'new');
  const text = promptText(planFromDocument(doc).blocks!);
  assert.match(prBlock(text, /### PR 1: /), /- \*\*Also in this PR:\*\* Save the file in \*\*Appendix: architecture\.json\*\*/);
  assert.equal(text.match(/\*\*Also in this PR:\*\*/g)!.length, 1);
  assert.match(text, /- Keep `architecture\.json` current/);
  const file = parseDocument(appendix(text)!);
  assert.ok(file.pieces.filter((x) => x.id !== 'hosting').every((x) => x.status === 'existing'));
  assert.ok(file.connections.every((c) => c.status === 'existing'));
  assert.match(promptText(planFromDocument(file).blocks!), /No change is planned/);
});

test('an existing system gets no appendix: its rule already says to update the file it has', () => {
  const turistar = parseDocument(fs.readFileSync(new URL('./fixtures/turistar.architecture.json', import.meta.url), 'utf8'));
  const text = promptText(planFromDocument(turistar).blocks!);
  assert.equal(appendix(text), null);
  assert.doesNotMatch(text, /Also in this PR/);
  const existing = formText(form({ repoType: 'existing', present: ['email'] }));
  assert.equal(appendix(existing), null);
  assert.doesNotMatch(existing, /Also in this PR/);
});
