import { T } from '../catalog/tech.ts';
import { chosen, isCustom, nameOf } from './answers.js';
import { isManaged } from './predicates.js';
import { Q_BY_ID, QUESTIONS } from './questions.js';

const answering = (q) => ({ s: Q_BY_ID[q].s, k: q });

/** What stops the form from having a prompt. `ref`: the scope it is about; `fix`: the section and the question (or app) that solve it. */
export function validate(e) {
  const errs = [];
  const E = (s, msg, ref, fix) => errs.push({ s, msg, ref, fix });
  if (!e.apps.length) E('apps', 'Add at least one application.', null);
  if (!e.isMono && e.apps.length > 1)
    E(
      'repo',
      '“Single package” supports only one application. Switch to a monorepo or remove apps.',
      'app:' + e.apps[1].id,
      answering('layout'),
    );
  const seen = new Set();
  for (const a of e.apps) {
    const bad = (msg) => E('apps', msg, 'app:' + a.id, { s: 'apps', k: a.id });
    if (!/^[a-z][a-z0-9-]{0,30}$/.test(a.name))
      bad(`Invalid name “${a.name || ' '}”: use lowercase letters, digits and hyphens.`);
    else if (seen.has(a.name)) bad(`Duplicate name “${a.name}”.`);
    seen.add(a.name);
    if (a.eco === 'other' && !(a.customEco || '').trim()) bad(`Name the language of “${a.name}”.`);
    if (isCustom(a.fw) && !a.fw.name) bad(`Name the framework of “${a.name}”.`);
  }
  for (const q of QUESTIONS)
    if (isCustom(e[q.id]) && !e[q.id].name) E(q.s, `Name the custom solution in “${q.label}”.`, null, answering(q.id));
  const auth = T(e.auth),
    jobs = T(e.jobs),
    db = chosen(e.db);
  if (auth.needsDb && !db) E('auth', `${nameOf(e.auth)} needs a database.`, 'auth', answering('db'));
  if (chosen(e.auth) && !e.authMethods.length)
    E('auth', 'Choose at least one sign-in method.', 'auth', answering('authMethods'));
  if (!isManaged(e) && e.authMethods.includes('magic') && !chosen(e.email))
    E('auth', 'Magic link needs an email provider.', 'auth', answering('email'));
  if (e.tenancy && e.tenancy !== 'single' && e.authz !== 'org')
    E('data', 'Multi-tenant isolation needs authorization by organization.', 'tenancy', answering('authz'));
  if (jobs.worker && !e.queueWorker)
    E(
      'integrations',
      `${nameOf(e.jobs)} needs a ${e.ecoName(e.mainEco)} Worker application to consume the queue.`,
      'jobs',
      { s: 'apps', k: 'apps' },
    );
  if (jobs.backend === 'db' && !db)
    E('integrations', `${nameOf(e.jobs)} stores jobs in the database.`, 'jobs', answering('db'));
  if (chosen(e.payments) && !db)
    E('integrations', 'Payments need a database to record webhook events.', 'payments', answering('db'));
  if (!e.name.trim()) E('product', 'Name the project.', null);
  return errs;
}
