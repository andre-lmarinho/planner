import { ECOS, PRIORITIES } from '../catalog/vocabulary.ts';
import { ECOSYSTEMS } from '../catalog/ecosystems.js';
import { ROLES } from '../catalog/roles.js';
import { T, frameworksFor, ecosForRole } from '../catalog/tech.ts';
import { REQUIREMENTS } from '../catalog/requirements.ts';
import { clone, isObject, unique } from '../shared/data.ts';
import { chosen, customAnswer, isCustom } from './answers.js';
import { webHasServer, hostApp, mainEco, mainFw } from './predicates.js';
import { QUESTIONS, applicable, availableOpts } from './questions.js';
import { STRATEGIES } from './strategies.js';

/** A copy where every applicable answer is an available option, and what only repeats a default is dropped (so it does not change the fingerprint). */
function normalize(config) {
  const c = clone(config);
  c.custom = c.custom || {};
  c.customRequirements = (c.customRequirements || [])
    .filter((r) => r.text.trim())
    .map((r) => ({ id: r.id, text: r.text, ...requirementDetails(r) }));
  for (const a of c.apps) {
    if (!ECOSYSTEMS[a.eco]) a.eco = T(a.framework).eco || 'ts';
    const ecos = ecosForRole(a.kind);
    if (!ecos.includes(a.eco)) a.eco = ecos[0];
    const fws = frameworksFor(a.kind, a.eco);
    if (a.framework !== 'custom' && !fws.includes(a.framework)) a.framework = fws[0] || 'custom';
  }
  for (const q of QUESTIONS) {
    if (!applicable(q, c)) continue;
    const values = availableOpts(q, c).map((o) => o.v);
    if (q.multi) c[q.id] = values.filter((v) => Array.isArray(c[q.id]) && c[q.id].includes(v));
    else if (!values.includes(c[q.id])) c[q.id] = values[0];
  }
  if (!STRATEGIES[c.strategy]) c.strategy = 'grouped';
  const selected = c.requirements || [];
  c.requirements = REQUIREMENTS.map((r) => r.id).filter((id) => selected.includes(id));
  // The optional parts of a configuration: a part that says nothing is absent, not empty.
  const part = (key, entries) => {
    if (entries.length) c[key] = Object.fromEntries(entries);
    else delete c[key];
  };
  const details = isObject(c.requirementDetails) ? c.requirementDetails : {};
  part(
    'requirementDetails',
    c.requirements
      .map((id) => [id, requirementDetails({ ...details[id], pieces: null })])
      .filter(([, d]) => Object.keys(d).length),
  );
  part(
    'decisions',
    Object.entries(isObject(c.decisions) ? c.decisions : {})
      .filter(([, why]) => filled(why))
      .sort(([a], [b]) => (a < b ? -1 : 1)),
  );
  const deploy = Object.entries((c.deferrals && c.deferrals.deploy) || {}).filter(
    ([k, v]) => ['reason', 'condition'].includes(k) && filled(v),
  );
  part('deferrals', c.deploy === 'undecided' && deploy.length ? [['deploy', Object.fromEntries(deploy)]] : []);
  if (c.repoType === 'existing' && Array.isArray(c.present) && c.present.length)
    c.present = unique(c.present.filter((x) => typeof x === 'string')).sort();
  else delete c.present;
  return c;
}
const filled = (v) => typeof v === 'string' && !!v.trim();

/** What a requirement says beyond its text, without what is already the default. */
function requirementDetails(r) {
  const out = {};
  if (PRIORITIES.includes(r.priority) && r.priority !== 'should') out.priority = r.priority;
  if (filled(r.acceptance)) out.acceptance = r.acceptance;
  const pieces = Array.isArray(r.pieces) ? unique(r.pieces.filter((x) => typeof x === 'string' && x)).sort() : [];
  if (pieces.length) out.pieces = pieces;
  return out;
}

const languageOf = (a) =>
  a.eco === 'other' ? (a.customEco || '').trim() || 'Other language' : ECOSYSTEMS[a.eco].label;

/** The configuration as the plan reads it: answers to questions that do not apply are null ([] for a multiple choice), and what follows from the answers is worked out once. */
function effective(c) {
  const e = clone(c);
  for (const q of QUESTIONS) {
    if (!applicable(q, c)) e[q.id] = q.multi ? [] : null;
    else if (e[q.id] === 'custom') e[q.id] = customAnswer(c.custom[q.id]);
  }
  e.isMono = c.layout === 'monorepo';
  const used = new Set();
  for (const a of e.apps) {
    a.fw = a.framework === 'custom' ? customAnswer(a.custom) : a.framework;
    let p =
      a.kind === 'worker' ? null : a.kind === 'mobile' ? 8081 : T(a.framework).port || (a.kind === 'api' ? 8080 : 3000);
    if (p) {
      while (used.has(p)) p++;
      used.add(p);
    }
    a.port = p;
    a.path = e.isMono ? `apps/${a.name}` : '.';
  }
  for (const role of Object.keys(ROLES)) e[role] = e.apps.filter((a) => a.kind === role);
  e.host = hostApp(e);
  e.mainEco = mainEco(e);
  e.mainFw = mainFw(e);
  e.ecos = ECOS.filter((x) => e.apps.some((a) => a.eco === x));
  e.servers = e.apps.filter((a) => a.kind === 'api' || a.kind === 'worker' || (a.kind === 'web' && webHasServer(a)));
  /** What runs the queued jobs: any worker for a queue the user named, one of the main server's language for a queue that needs a worker, else the main server. */
  e.consumers = !chosen(e.jobs)
    ? []
    : isCustom(e.jobs)
      ? e.worker
      : T(e.jobs).worker
        ? e.worker.filter((w) => w.eco === e.mainEco)
        : [e.host];
  e.queueWorker = e.consumers.find((a) => a.kind === 'worker') || null;
  /** The questions whose answers share one Redis. */
  e.redisUsers = ['serverCache', 'rateLimit', 'jobs'].filter(
    (q) => (q === 'jobs' ? T(e.jobs).backend : e[q]) === 'redis',
  );
  const { reason = '', condition = '' } = (e.deferrals && e.deferrals.deploy) || {};
  /** Why the deployment target waits and what reopens it; null until both are written. */
  e.deployDeferral =
    e.deploy === 'undecided' && reason.trim() && condition.trim()
      ? { reason: reason.trim(), condition: condition.trim() }
      : null;
  const named = unique(
    e.apps
      .filter((a) => a.eco === 'other')
      .map((a) => (a.customEco || '').trim())
      .filter(Boolean),
  );
  e.ecoName = (eco) => (eco === 'other' ? named.join(' / ') || 'custom language' : ECOSYSTEMS[eco].label);
  return e;
}

export { normalize, effective, languageOf };
