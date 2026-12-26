import { normalize, effective } from './configuration/normalize.js';
import { validate } from './configuration/validate.js';
import { buildUnits } from './planner/units.js';
import { buildPlan } from './planner/plan.js';
import { analyze } from './planner/analyze.js';
import { buildFlows } from './flows/flows.js';
import { generatePrompt } from './generator/prompt.js';
/* =========================================================================
   pipeline — Config → Validation → Dependency Analysis → Planning → Prompt
   One pure entry point shared by the UI and the tests. It normalizes `config` in place.
   ========================================================================= */
/**
 * @param {any} config
 * @param {{requirements?: object[], decisions?: object[]} | null} [view] the model's view of requirements and decisions (see generatePrompt); omitted, the prompt is the legacy one.
 */
function runPipeline(config, view = null){
  normalize(config);
  const e = effective(config);
  const errs = validate(config, e);
  const units = buildUnits(e);
  const plan = buildPlan(units, config.strategy);
  const an = analyze(config, e, units);
  const flows = buildFlows(e, units);
  if (plan.cycle) errs.push({s:'strategy', msg:'Ciclo de dependências: ' + plan.cycle.join(', '), ref:plan.cycle[0]});
  const blocks = errs.length ? null : generatePrompt(config, e, units, plan, an, flows, view);
  return {e, errs, units, plan, an, flows, blocks};
}
const promptMarkdown = blocks => blocks.map(b => b.text).join('\n') + '\n';

export { runPipeline, promptMarkdown };
