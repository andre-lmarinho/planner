import { isCustom } from '../catalog/tech.js';
import { QUESTIONS } from '../catalog/questions.js';
import { REQUIREMENTS } from '../catalog/requirements.js';
import { ecoName } from '../configuration/normalize.js';
/* =========================================================================
   analysis — requirements, gaps, exclusions
   ========================================================================= */
function analyze(c, e, units){
  const ids = new Set(units.map(u => u.id));
  const reqs = c.requirements.map(id => REQUIREMENTS.find(r => r.id === id)).map(r => {
    const s = r.sat(e, units); return {r, sat: s && s.every(x => ids.has(x)) ? s : null};
  });
  const gaps = reqs.filter(x => !x.sat).map(x => ({id:'gap:'+x.r.id, req:x.r.id, ...x.r.gap}));
  if (c.deploy === 'undecided') gaps.push({id:'gap:deploy', label:'Deployment target', en:'Deployment target', band:'deliv', s:'delivery', q:'deploy', hint:'Marked as “decide later”.'});
  const ex = [];
  const X = (q, label, en, v='none') => { if (e[q] === v) ex.push({q, label, en}); };
  X('mono','Orchestrator','No task orchestrator: per-app commands.');
  X('db','Database','No database or data access layer.');
  X('auth','Authentication','No authentication.');
  X('authz','Authorization','Authenticated users can access everything; no authorization model.');
  X('apiLayer','Contract','No shared web ↔ server contract layer.');
  X('serverCache','Server cache','No server-side cache.');
  X('clientCache','Client cache','No client data-cache library.');
  X('jobs','Jobs','No background job system.');
  X('storage','Files','No file storage.');
  X('email','Email','No email provider.');
  X('payments','Payments','No payments.');
  X('errorTracking','Errors','No error tracking service.');
  X('tracing','Tracing','No distributed tracing.');
  X('rateLimit','Rate limit','No rate limiting.');
  X('logging','Structured logs','No structured logger; plain output.', 'plain');
  X('env','Typed env','No environment validation at startup.', 'plain');
  X('hooks','Git hooks','No Git hooks.');
  for (const eco of e.ecos) X(`test.${eco}`, `Tests ${ecoName(e, eco)}`, `No unit tests for ${ecoName(e, eco)} apps.`);
  X('e2e','E2E tests','No end-to-end tests.');
  X('ci','CI','No CI pipeline.');
  X('deploy','Deploy','Deployment is out of scope for this bootstrap.');
  const customs = [];
  for (const q of QUESTIONS) if (isCustom(e[q.id])) customs.push({id:e[q.id], area:q.label, en:q.id, s:q.s, q:q.id});
  for (const a of e.apps){
    if (a.framework === 'custom') customs.push({id:a.fw, area:`Framework · ${a.name}`, en:`${a.name} framework`, s:'apps', q:a.id});
    if (a.eco === 'other') customs.push({id:null, name:a.customEco, area:`Language · ${a.name}`, en:`${a.name} language`, s:'apps', q:a.id});
  }
  return {reqs, gaps, ex, customs, free:c.customRequirements};
}

export { analyze };
