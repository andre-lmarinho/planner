import { ECO_ORDER, ECOSYSTEMS } from '../catalog/ecosystems.js';
import { TECH, T, CUSTOM } from '../catalog/tech.js';
import { APP_KINDS, frameworksFor, ecosForKind } from '../catalog/taxonomy.js';
import { webHasServer, hostApp, mainEco, mainFw } from '../catalog/predicates.js';
import { QUESTIONS } from '../catalog/questions.js';
import { STRATEGIES } from '../catalog/strategies.js';
import { REQUIREMENTS } from '../catalog/requirements.js';
import { clone } from '../shared/util.js';
function applicable(q, c){ return !q.when || q.when(c); }
function optionAvailable(q, o, c){
  if (o.when && !o.when(c)) return false;
  if (q.scope === 'host'){
    const t = TECH[o.v]; if (!t) return true;
    const eco = mainEco(c), fw = mainFw(c);
    if (t.eco && t.eco !== eco) return false;
    if (t.ecos && !t.ecos.includes(eco)) return false;
    if (t.fw && !t.fw.includes(fw)) return false;
    if (t.notFw && t.notFw.includes(fw)) return false;
  }
  return true;
}
function availableOpts(q, c){
  const list = q.opts.filter(o => optionAvailable(q, o, c));
  if (q.custom) list.push({v:'custom', label:'Other…', desc:'A solution not in the catalog yet'});
  return list;
}

/** Points every applicable answer at an available option. Deterministic. */
function normalize(c){
  c.custom = c.custom && typeof c.custom === 'object' ? c.custom : {};
  c.customRequirements = Array.isArray(c.customRequirements) ? c.customRequirements.filter(r => r && typeof r.text === 'string' && r.text.trim()).map(cleanRequirement) : [];
  c.apps = Array.isArray(c.apps) ? c.apps : [];
  for (const a of c.apps){
    if (!ECOSYSTEMS[a.eco]) a.eco = T(a.framework).eco || 'ts';
    const ecos = ecosForKind(a.kind); if (!ecos.includes(a.eco)) a.eco = ecos[0];
    const fws = frameworksFor(a.kind, a.eco);
    if (a.framework !== 'custom' && !fws.includes(a.framework)) a.framework = fws[0] || 'custom';
  }
  for (const q of QUESTIONS){
    if (!applicable(q, c)) continue;
    const av = availableOpts(q, c);
    if (q.multi){ const cur = Array.isArray(c[q.id]) ? c[q.id] : []; c[q.id] = av.map(o=>o.v).filter(v => cur.includes(v)); }
    else if (!av.some(o => o.v === c[q.id])) c[q.id] = av[0].v;
  }
  if (!STRATEGIES[c.strategy]) c.strategy = 'grouped';
  c.requirements = REQUIREMENTS.map(r => r.id).filter(id => (c.requirements || []).includes(id));
  // Priority and acceptance per catalog requirement: kept only for selected ones and only when they
  // differ from the default, so a configuration that never set them keeps its fingerprint.
  const details = {};
  for (const id of c.requirements){
    const d = cleanRequirement({...(c.requirementDetails || {})[id]});
    delete d.pieces; delete d.text;
    if (Object.keys(d).length) details[id] = d;
  }
  if (Object.keys(details).length) c.requirementDetails = details; else delete c.requirementDetails;
  // Reasons for keeping a piece the rules question (stage 4): piece id → reason. Empty ones are dropped.
  const reasons = {};
  for (const [id, why] of Object.entries(c.decisions && typeof c.decisions === 'object' ? c.decisions : {})) if (typeof why === 'string' && why.trim()) reasons[id] = why;
  if (Object.keys(reasons).length) c.decisions = Object.fromEntries(Object.entries(reasons).sort(([a], [b]) => a < b ? -1 : 1)); else delete c.decisions;
  // Deferred decisions (stage 5): only the deployment target, and only while it is undecided.
  const dd = (c.deferrals && c.deferrals.deploy) || {}, deferred = {};
  for (const k of ['reason', 'condition']) if (typeof dd[k] === 'string' && dd[k].trim()) deferred[k] = dd[k];
  if (c.deploy === 'undecided' && Object.keys(deferred).length) c.deferrals = {deploy: deferred}; else delete c.deferrals;
  // What an existing repository already has (stage 5): unit ids, only for an existing repository.
  if (c.repoType === 'existing' && Array.isArray(c.present)){ const p = [...new Set(c.present.filter(x => typeof x === 'string'))].sort(); if (p.length) c.present = p; else delete c.present; }
  else delete c.present;
  return c;
}

const PRIORITIES = ['must', 'should', 'could'];
/** Drops empty and default fields of a requirement: priority "should", no acceptance, no linked pieces. */
function cleanRequirement(r){
  const out = {};
  if (r.id !== undefined) out.id = r.id;
  if (typeof r.text === 'string') out.text = r.text;
  if (PRIORITIES.includes(r.priority) && r.priority !== 'should') out.priority = r.priority;
  if (typeof r.acceptance === 'string' && r.acceptance.trim()) out.acceptance = r.acceptance;
  if (Array.isArray(r.pieces)){ const ps = [...new Set(r.pieces.filter(x => typeof x === 'string' && x))].sort(); if (ps.length) out.pieces = ps; }
  return out;
}

const ecoName = (e, eco) => eco === 'other'
  ? ([...new Set(e.apps.filter(a => a.eco === 'other').map(a => (a.customEco || '').trim()).filter(Boolean))].join(' / ') || 'custom language')
  : ECOSYSTEMS[eco].label;
const appEcoLabel = a => a.eco === 'other' ? ((a.customEco || '').trim() || 'Other language') : ECOSYSTEMS[a.eco].label;

/** Effective view: answers to non-applicable questions become null ([] for multi-select); custom answers get registry ids. */
function effective(c){
  const e = clone(c);
  CUSTOM.clear();
  for (const q of QUESTIONS){
    if (!applicable(q, c)) { e[q.id] = q.multi ? [] : null; continue; }
    if (e[q.id] === 'custom'){ e[q.id] = 'custom:' + q.id; CUSTOM.set(e[q.id], c.custom[q.id] || {}); }
  }
  e.isMono = c.layout === 'monorepo';
  for (const k of Object.keys(APP_KINDS)) e[k] = e.apps.filter(a => a.kind === k);
  const used = new Set();
  for (const a of e.apps){
    a.fw = a.framework === 'custom' ? 'custom:app:' + a.id : a.framework;
    if (a.framework === 'custom') CUSTOM.set(a.fw, a.custom || {});
    let p = a.kind === 'worker' ? null : a.kind === 'mobile' ? 8081 : (T(a.framework).port || (a.kind === 'api' ? 8080 : 3000));
    if (p){ while (used.has(p)) p++; used.add(p); }
    a.port = p;
    a.path = e.isMono ? `apps/${a.name}` : '.';
  }
  e.host = hostApp(e);
  e.mainEco = mainEco(e);
  e.mainFw = mainFw(e);
  e.ecos = ECO_ORDER.filter(x => e.apps.some(a => a.eco === x));
  e.servers = e.apps.filter(a => a.kind === 'api' || a.kind === 'worker' || (a.kind === 'web' && webHasServer(a)));
  return e;
}

export { applicable, optionAvailable, availableOpts, normalize, ecoName, appEcoLabel, effective };
