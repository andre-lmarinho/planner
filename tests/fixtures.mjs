// The reviewed output of every scenario: its prompt in <name>.md and, in summaries.json, what the prompt does not say.
import { planScenario, promptOf, turistar } from './helpers.ts';
import { SCENARIOS } from './scenarios.mjs';

/** What blocks a scenario, and what its maps show: the units with their dependencies, and the stations of each flow. */
const summarize = ({ errs, blockers, units, flows }) => ({
  errors: errs.map((e) => e.msg),
  blockers: blockers.map((i) => `${i.code} ${i.refs[0]}`),
  units: Object.fromEntries(units.map((u) => [u.id, [...u.deps]])),
  flows: Object.fromEntries(flows.map((f) => [f.id, f.stations.map((s) => s.id)])),
});

/** What the code produces now for every fixture: {prompts: name → text or null, summaries: name → summary}. */
export function produceFixtures() {
  const plans = Object.keys(SCENARIOS).map((name) => [name, planScenario(name)]);
  return {
    prompts: { ...Object.fromEntries(plans.map(([name, p]) => [name, p.prompt && p.prompt.text])), turistar: promptOf(turistar()) },
    summaries: Object.fromEntries(plans.map(([name, p]) => [name, summarize(p)])),
  };
}
