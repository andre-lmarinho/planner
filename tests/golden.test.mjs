// The code must keep producing the reviewed fixtures: units, plan, gaps, flows and prompt per scenario.
// Stage 1 captured them from the original prototype; scripts/capture-fixtures.mjs rewrites them on purpose.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SCENARIOS, summarize } from './scenarios.mjs';
import { runScenario, fixturePrompt, fixtureSummaries, maskFingerprint } from './helpers.mjs';

const summaries = fixtureSummaries();

test('every scenario has a fixture', () => {
  assert.deepEqual(Object.keys(summaries).sort(), Object.keys(SCENARIOS).sort());
});

for (const name of Object.keys(SCENARIOS)) {
  test(`golden: ${name}`, () => {
    const r = runScenario(name);
    assert.deepEqual(JSON.parse(JSON.stringify(summarize(r))), summaries[name]);
    assert.equal(maskFingerprint(r.prompt), maskFingerprint(fixturePrompt(name)));
  });
}
