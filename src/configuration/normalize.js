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
  if (q.custom) list.push({v:'custom', label:'Outro…', desc:'Solução ainda não registrada'});
  return list;
}

/** Points every applicable answer at an available option. Deterministic. */
function normalize(c){
  c.custom = c.custom && typeof c.custom === 'object' ? c.custom : {};
  c.customRequirements = Array.isArray(c.customRequirements) ? c.customRequirements.filter(r => r && typeof r.text === 'string' && r.text.trim()) : [];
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
  return c;
}

const ecoName = (e, eco) => eco === 'other'
  ? ([...new Set(e.apps.filter(a => a.eco === 'other').map(a => (a.customEco || '').trim()).filter(Boolean))].join(' / ') || 'custom language')
  : ECOSYSTEMS[eco].label;
const appEcoLabel = a => a.eco === 'other' ? ((a.customEco || '').trim() || 'Outra linguagem') : ECOSYSTEMS[a.eco].label;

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
