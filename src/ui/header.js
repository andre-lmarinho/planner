import { ECOSYSTEMS } from '../catalog/ecosystems.js';
import { decisionOn } from '../model/document.ts';
import { unique } from '../shared/data.ts';
import { byId } from './dom.js';
import { ecoIcon } from './icons.js';
import { state } from './state.js';

/* The strip under the title: the steps from the open work to its prompt, and how each one is. */

/** Units outside the runtime category that also cut across the system. */
const ALSO_GLUE = ['auth', 'authz', 'tenancy', 'redis'];
function formSteps({ units, an, errs, blockers, order, flows, prompt }) {
  const errors = errs.length || blockers.length,
    edges = [...order.unitDirect.values()].reduce((n, deps) => n + deps.length, 0);
  return [
    ['ok', 'Configuration', `${units.length + an.gaps.length} decisions`],
    [errors ? 'bad' : 'ok', 'Validation', errors ? `${errors} error(s)` : 'ok'],
    ['ok', 'Dependencies', `${edges} edges`],
    [
      'ok',
      'Glue',
      `${units.filter((u) => u.cat === 'runtime' || ALSO_GLUE.includes(u.id)).length} strategies · ${flows.length} flows`,
    ],
    [an.gaps.length ? 'warn' : 'ok', 'Requirements', an.gaps.length ? `${an.gaps.length} open` : 'all met'],
    ['ok', 'Plan', `${order.prs.length} PR`],
    promptStep(prompt),
  ];
}
function documentSteps({ doc, analysis: { evaluation, issues }, prs, prompt }) {
  const unmet = doc.requirements.filter((r) => !evaluation.requirements[r.id].met);
  const undecided = doc.pieces.filter(
    (p) => p.status === 'proposed' && (decisionOn(doc, p.id) || { outcome: 'pending' }).outcome === 'pending',
  ).length;
  const count = (level) => issues.filter((i) => i.level === level).length,
    blocks = count('block'),
    warnings = count('warn');
  return [
    ['ok', 'Document', `${doc.pieces.length} pieces`],
    ['ok', 'Connections', `${evaluation.connections.length} active`],
    [
      unmet.some((r) => r.priority === 'must') ? 'bad' : unmet.length ? 'warn' : 'ok',
      'Requirements',
      `${doc.requirements.length - unmet.length}/${doc.requirements.length} met`,
    ],
    [undecided ? 'bad' : 'ok', 'Decisions', `${doc.decisions.length}${undecided ? ` · ${undecided} undecided` : ''}`],
    [
      blocks ? 'bad' : warnings ? 'warn' : 'ok',
      'Rules',
      blocks ? `${blocks} block(s)` : warnings ? `${warnings} warning(s)` : 'ok',
    ],
    [prs ? 'ok' : 'bad', 'Changes', prs ? `${prs.length} PR` : '—'],
    promptStep(prompt),
  ];
}
const promptStep = (prompt) => (prompt ? ['ok', 'Prompt', '1 generated'] : ['bad', 'Prompt', 'blocked']);

export function drawHeader() {
  const { plan } = state,
    form = state.source === 'form';
  const steps = form ? formSteps(plan) : documentSteps(plan);
  const ecos = form
    ? plan.e.ecos
    : unique(
        plan.doc.pieces.filter((p) => p.app && plan.analysis.evaluation.pieces[p.id].active).map((p) => p.app.eco),
      );
  byId('pipeline').innerHTML =
    steps
      .map(([cls, label, text]) => `<span class="stage ${cls}"><i></i>${label} <em>${text}</em></span>`)
      .join('<span class="arrow"></span>') +
    `<span class="final">one ${form ? 'configuration' : 'document'} → <b>one prompt</b></span>`;
  byId('projectName').textContent = plan.doc.project.name || '—';
  byId('projectEcos').innerHTML = ecos
    .map((eco) => `<span title="${ECOSYSTEMS[eco].label}">${ecoIcon(eco)}</span>`)
    .join('');
}
