// AD-001 and FR-033: one configuration always produces the same single prompt.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SCENARIOS } from './scenarios.mjs';
import { run, runScenario, defaults, catalog } from './helpers.mjs';
import { buildScenario } from './scenarios.mjs';
import { fingerprint, canonicalJson } from '../src/generator/prompt.js';

const reverseKeys = (v) => Array.isArray(v) ? v.map(reverseKeys)
  : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).reverse().map(([k, x]) => [k, reverseKeys(x)])) : v;

for (const name of Object.keys(SCENARIOS)) {
  test(`deterministic: ${name}`, () => {
    const a = runScenario(name), b = runScenario(name);
    assert.equal(a.prompt, b.prompt);
    if (!a.prompt) return;
    assert.equal((a.prompt.match(/^# /gm) || []).length, 1, 'exactly one H1: one prompt');
  });
}

test('running the pipeline twice on the same object gives the same prompt (normalize is idempotent)', () => {
  const c = defaults();
  const first = run(c).prompt;
  assert.equal(run(c).prompt, first);
});

test('key order does not change the fingerprint or the prompt', () => {
  for (const name of ['default-grouped', 'python-celery-stripe', 'custom-cache-and-free-requirement']) {
    const c = buildScenario(name, catalog);
    const shuffled = reverseKeys(JSON.parse(JSON.stringify(c)));
    assert.equal(run(shuffled).prompt, run(c).prompt, name);
  }
});

test('the fingerprint ignores app ids but not content', () => {
  const a = defaults(), b = defaults(), c = defaults();
  b.apps = b.apps.map((x, i) => ({ ...x, id: 'z' + i }));
  c.name = 'other';
  assert.equal(fingerprint(a), fingerprint(b));
  assert.notEqual(fingerprint(a), fingerprint(c));
});

test('canonicalJson sorts keys and keeps array order', () => {
  assert.equal(canonicalJson({ b: 1, a: [2, { d: 3, c: 4 }] }), '{"a":[2,{"c":4,"d":3}],"b":1}');
});

test('every strategy yields one prompt with its PR count', () => {
  const counts = {};
  for (const s of ['single', 'per-tech', 'grouped']) {
    const c = defaults(); c.strategy = s;
    const r = run(c);
    counts[s] = r.plan.prs.length;
    assert.equal((r.prompt.match(/^# /gm) || []).length, 1);
  }
  assert.deepEqual(counts, { single: 1, 'per-tech': 27, grouped: 7 });
});
