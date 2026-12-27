// The code must keep producing the reviewed fixtures. After a change meant to alter them, run scripts/capture-fixtures.mjs and read the diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { produceFixtures } from './fixtures.mjs';

const at = (file) => new URL(`./fixtures/${file}`, import.meta.url);
const { prompts, summaries } = produceFixtures(), reviewed = JSON.parse(fs.readFileSync(at('summaries.json'), 'utf8'));

for (const [name, prompt] of Object.entries(prompts)) {
  test(`golden: ${name}`, () => {
    assert.deepEqual(summaries[name], reviewed[name]);
    assert.equal(prompt, fs.existsSync(at(`${name}.md`)) ? fs.readFileSync(at(`${name}.md`), 'utf8') : null);
  });
}
