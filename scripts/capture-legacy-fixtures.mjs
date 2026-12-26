// One-off: runs the scenarios against the original single-file prototype and writes
// tests/fixtures/. The modular code must reproduce these files exactly (stage 1 gate).
// Usage: node scripts/capture-legacy-fixtures.mjs
import fs from 'node:fs';
import vm from 'node:vm';
import { SCENARIOS, buildScenario, summarize } from '../tests/scenarios.mjs';

const root = new URL('..', import.meta.url).pathname;
const html = fs.readFileSync(`${root}prototype/index.html`, 'utf8');
const script = html.match(/<script>([\s\S]*)<\/script>/)[1];
const logic = script.slice(0, script.indexOf('/* =========================================================================\n   state + render'));

const ctx = vm.createContext({});
vm.runInContext(`${logic}
globalThis.__legacy = { DEFAULT, clone, REQUIREMENTS, frameworksFor, run(c) {
  c = normalize(c); const e = effective(c), errs = validate(c, e), units = buildUnits(e), plan = buildPlan(units, c.strategy),
  an = analyze(c, e, units), flows = buildFlows(e, units);
  if (plan.cycle) errs.push({ msg: 'cycle' });
  const blocks = errs.length ? null : generatePrompt(c, e, units, plan, an, flows);
  return { errs, units, plan, an, flows, prompt: blocks ? blocks.map((b) => b.text).join('\\n') + '\\n' : null };
} };`, ctx);
const L = ctx.__legacy;

const dir = `${root}tests/fixtures`;
fs.mkdirSync(dir, { recursive: true });
const summaries = {};
for (const name of Object.keys(SCENARIOS)) {
  const r = L.run(buildScenario(name, L));
  summaries[name] = JSON.parse(JSON.stringify(summarize(r)));
  if (r.prompt) fs.writeFileSync(`${dir}/${name}.md`, r.prompt);
}
fs.writeFileSync(`${dir}/summaries.json`, JSON.stringify(summaries, null, 2) + '\n');
console.log(`captured ${Object.keys(summaries).length} scenarios,`, Object.values(summaries).filter((s) => !s.errors.length).length, 'with prompts');
