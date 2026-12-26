// Writes tests/fixtures/ from the current code: one prompt per scenario, the summaries, and the
// Turistar prompt. Run it only on purpose, after a reviewed change to the prompt, and read the diff.
// Stage 1 captured the first fixtures from the original single-file prototype (commit 8ac76ad).
// Usage: node scripts/capture-fixtures.mjs
import fs from 'node:fs';
import { SCENARIOS, summarize } from '../tests/scenarios.mjs';
import { runScenario } from '../tests/helpers.mjs';
import { parseDocument } from '../src/model/index.ts';
import { planFromDocument } from '../src/model/planner.ts';
import { promptText } from '../src/model/prompt.ts';

const root = new URL('..', import.meta.url).pathname;
const dir = `${root}tests/fixtures`;
fs.mkdirSync(dir, { recursive: true });
const summaries = {};
for (const name of Object.keys(SCENARIOS)) {
  const r = runScenario(name);
  summaries[name] = JSON.parse(JSON.stringify(summarize(r)));
  const file = `${dir}/${name}.md`;
  if (r.prompt) fs.writeFileSync(file, r.prompt); else fs.rmSync(file, { force: true });
}
fs.writeFileSync(`${dir}/summaries.json`, JSON.stringify(summaries, null, 2) + '\n');

const turistar = planFromDocument(parseDocument(fs.readFileSync(`${root}tests/fixtures/turistar.architecture.json`, 'utf8')));
fs.writeFileSync(`${dir}/turistar.md`, promptText(turistar.blocks));
console.log(`captured ${Object.keys(SCENARIOS).length} scenarios and the Turistar`);
