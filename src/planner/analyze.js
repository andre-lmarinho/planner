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
  if (c.deploy === 'undecided') gaps.push({id:'gap:deploy', label:'Destino de deploy', en:'Deployment target', band:'deliv', s:'delivery', q:'deploy', hint:'Marcado como “decidir depois”.'});
  const ex = [];
  const X = (q, label, en, v='none') => { if (e[q] === v) ex.push({q, label, en}); };
  X('mono','Orquestrador','No task orchestrator: per-app commands.');
  X('db','Banco','No database or data access layer.');
  X('auth','Autenticação','No authentication.');
  X('authz','Autorização','Authenticated users can access everything; no authorization model.');
  X('apiLayer','Contrato','No shared web ↔ server contract layer.');
  X('serverCache','Cache servidor','No server-side cache.');
  X('clientCache','Cache cliente','No client data-cache library.');
  X('jobs','Jobs','No background job system.');
  X('storage','Arquivos','No file storage.');
  X('email','E-mail','No email provider.');
  X('payments','Pagamentos','No payments.');
  X('errorTracking','Erros','No error tracking service.');
  X('tracing','Tracing','No distributed tracing.');
  X('rateLimit','Rate limit','No rate limiting.');
  X('logging','Logs estruturados','No structured logger; plain output.', 'plain');
  X('env','Env tipado','No environment validation at startup.', 'plain');
  X('hooks','Git hooks','No Git hooks.');
  for (const eco of e.ecos) X(`test.${eco}`, `Testes ${ecoName(e, eco)}`, `No unit tests for ${ecoName(e, eco)} apps.`);
  X('e2e','Testes e2e','No end-to-end tests.');
  X('ci','CI','No CI pipeline.');
  X('deploy','Deploy','Deployment is out of scope for this bootstrap.');
  const customs = [];
  for (const q of QUESTIONS) if (isCustom(e[q.id])) customs.push({id:e[q.id], area:q.label, en:q.id, s:q.s, q:q.id});
  for (const a of e.apps){
    if (a.framework === 'custom') customs.push({id:a.fw, area:`Framework · ${a.name}`, en:`${a.name} framework`, s:'apps', q:a.id});
    if (a.eco === 'other') customs.push({id:null, name:a.customEco, area:`Linguagem · ${a.name}`, en:`${a.name} language`, s:'apps', q:a.id});
  }
  return {reqs, gaps, ex, customs, free:c.customRequirements};
}

export { analyze };
