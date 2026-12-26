import { T, tl } from '../catalog/tech.js';
import { QUESTIONS } from '../catalog/questions.js';
import { applicable, ecoName } from './normalize.js';
function validate(c, e){
  const errs = [];
  const E = (s, msg, ref, fix) => errs.push({s, msg, ref, fix});
  if (!c.apps.length) E('apps', 'Add at least one application.', null);
  if (c.layout === 'single' && c.apps.length > 1) E('repo', '“Single package” supports only one application. Switch to a monorepo or remove apps.', 'app:'+c.apps[1].id, {s:'repo', k:'layout'});
  const seen = new Set();
  for (const a of c.apps){
    if (!/^[a-z][a-z0-9-]{0,30}$/.test(a.name)) E('apps', `Invalid name “${a.name || ' '}”: use lowercase letters, digits and hyphens.`, 'app:'+a.id, {s:'apps', k:a.id});
    else if (seen.has(a.name)) E('apps', `Duplicate name “${a.name}”.`, 'app:'+a.id, {s:'apps', k:a.id});
    seen.add(a.name);
    if (a.eco === 'other' && !(a.customEco || '').trim()) E('apps', `Name the language of “${a.name}”.`, 'app:'+a.id, {s:'apps', k:a.id});
    if (a.framework === 'custom' && !((a.custom || {}).name || '').trim()) E('apps', `Name the framework of “${a.name}”.`, 'app:'+a.id, {s:'apps', k:a.id});
  }
  for (const q of QUESTIONS) if (applicable(q, c) && c[q.id] === 'custom' && !((c.custom[q.id] || {}).name || '').trim())
    E(q.s, `Name the custom solution in “${q.label}”.`, null, {s:q.s, k:q.id});
  const managed = T(e.auth).managed;
  if (e.auth && T(e.auth).needsDb && e.db === 'none') E('auth', `${tl(e.auth)} needs a database.`, 'auth', {s:'data', k:'db'});
  if (e.auth && e.auth !== 'none' && !e.authMethods.length) E('auth', 'Choose at least one sign-in method.', 'auth', {s:'auth', k:'authMethods'});
  if (!managed && e.authMethods.includes('magic') && (!e.email || e.email === 'none')) E('auth', 'Magic link needs an email provider.', 'auth', {s:'integrations', k:'email'});
  if (e.tenancy && e.tenancy !== 'single' && e.authz !== 'org') E('data', 'Multi-tenant isolation needs authorization by organization.', 'tenancy', {s:'auth', k:'authz'});
  const jt = T(e.jobs);
  if (jt.worker && !e.worker.some(w => w.eco === e.mainEco)) E('integrations', `${tl(e.jobs)} needs a ${ecoName(e, e.mainEco)} Worker application to consume the queue.`, 'jobs', {s:'apps', k:'apps'});
  if (jt.backend === 'postgres' && e.db !== 'postgres') E('integrations', `${tl(e.jobs)} uses Postgres as its queue.`, 'jobs', {s:'data', k:'db'});
  if (jt.backend === 'db' && (!e.db || e.db === 'none')) E('integrations', `${tl(e.jobs)} stores jobs in the database.`, 'jobs', {s:'data', k:'db'});
  if (e.payments && e.payments !== 'none' && (!e.db || e.db === 'none')) E('integrations', 'Payments need a database to record webhook events.', 'payments', {s:'data', k:'db'});
  if (!c.name.trim()) E('product', 'Name the project.', null);
  return errs;
}

export { validate };
