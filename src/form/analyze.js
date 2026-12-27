import { REQUIREMENTS } from '../catalog/requirements.ts';
import { isCustom } from './answers.js';
import { Q_BY_ID, QUESTIONS } from './questions.js';

/** What the form leaves out on purpose: question, name and line of the prompt, for the answer that says so ("none" unless given). */
const LEFT_OUT = [
  ['mono', 'Orchestrator', 'No task orchestrator: per-app commands.'],
  ['db', 'Database', 'No database or data access layer.'],
  ['auth', 'Authentication', 'No authentication.'],
  ['authz', 'Authorization', 'Authenticated users can access everything; no authorization model.'],
  ['apiLayer', 'Contract', 'No shared web ↔ server contract layer.'],
  ['serverCache', 'Server cache', 'No server-side cache.'],
  ['clientCache', 'Client cache', 'No client data-cache library.'],
  ['jobs', 'Jobs', 'No background job system.'],
  ['storage', 'Files', 'No file storage.'],
  ['email', 'Email', 'No email provider.'],
  ['payments', 'Payments', 'No payments.'],
  ['errorTracking', 'Errors', 'No error tracking service.'],
  ['tracing', 'Tracing', 'No distributed tracing.'],
  ['rateLimit', 'Rate limit', 'No rate limiting.'],
  ['logging', 'Structured logs', 'No structured logger; plain output.', 'plain'],
  ['env', 'Typed env', 'No environment validation at startup.', 'plain'],
  ['hooks', 'Git hooks', 'No Git hooks.'],
  ['test'],
  ['e2e', 'E2E tests', 'No end-to-end tests.'],
  ['ci', 'CI', 'No CI pipeline.'],
  ['deploy', 'Deploy', 'Deployment is out of scope for this bootstrap.'],
];
const exclusions = (e) =>
  LEFT_OUT.flatMap(([q, label, en, answer = 'none']) =>
    q === 'test'
      ? e.ecos.map((eco) => ({
          q: `test.${eco}`,
          label: `Tests ${e.ecoName(eco)}`,
          en: `No unit tests for ${e.ecoName(eco)} apps.`,
          answer,
        }))
      : [{ q, label, en, answer }],
  )
    .filter((x) => e[x.q] === x.answer)
    .map(({ q, label, en }) => ({ q, label, en }));

/** Solutions the user named, each with the scope it belongs to when it has one. */
function userSpecified(e, units) {
  const refOf = (answer) => {
    const u = units.find((x) => x.tech === answer);
    return u ? u.id : null;
  };
  return [
    ...QUESTIONS.filter((q) => isCustom(e[q.id])).map((q) => ({ en: q.id, answer: e[q.id], ref: refOf(e[q.id]) })),
    ...e.apps.flatMap((a) => [
      ...(isCustom(a.fw) ? [{ en: `${a.name} framework`, answer: a.fw, ref: 'app:' + a.id }] : []),
      ...(a.eco === 'other'
        ? [{ en: `${a.name} language`, answer: { custom: true, name: (a.customEco || '').trim() }, ref: null }]
        : []),
    ]),
  ];
}

/** A pending decision, with the section that solves it and where the map shows it: those of its question, or of the applications. */
const pending = (gap) => {
  const { s, cat } = Q_BY_ID[gap.q] || { s: 'apps', cat: 'app' };
  return { ...gap, s, cat };
};

/**
 * Requirements, gaps and exclusions. `answered`: the ids of the requirements some answer responds to; `sat`: the
 * scopes that do, null for a gap.
 */
export function analyze(e, units, answered) {
  const exists = new Set(units.map((u) => u.id));
  const reqs = REQUIREMENTS.filter((r) => e.requirements.includes(r.id)).map((r) => ({
    r,
    sat: answered.has(r.id) ? r.scopes(e).filter((id) => exists.has(id)) : null,
  }));
  const gaps = reqs.filter((x) => !x.sat).map(({ r }) => pending({ id: 'gap:' + r.id, req: r, ...r.gap }));
  if (e.deploy === 'undecided')
    gaps.push(
      pending({
        id: 'gap:deploy',
        label: 'Deployment target',
        en: 'Deployment target',
        q: 'deploy',
        hint: 'Marked as “decide later”.',
      }),
    );
  return { reqs, gaps, ex: exclusions(e), customs: userSpecified(e, units), free: e.customRequirements };
}
