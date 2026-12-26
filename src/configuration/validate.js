import { T, tl } from '../catalog/tech.js';
import { QUESTIONS } from '../catalog/questions.js';
import { applicable, ecoName } from './normalize.js';
function validate(c, e){
  const errs = [];
  const E = (s, msg, ref, fix) => errs.push({s, msg, ref, fix});
  if (!c.apps.length) E('apps', 'Adicione pelo menos uma aplicação.', null);
  if (c.layout === 'single' && c.apps.length > 1) E('repo', '“Pacote único” suporta só uma aplicação. Mude para monorepo ou remova apps.', 'app:'+c.apps[1].id, {s:'repo', k:'layout'});
  const seen = new Set();
  for (const a of c.apps){
    if (!/^[a-z][a-z0-9-]{0,30}$/.test(a.name)) E('apps', `Nome inválido “${a.name || ' '}”: use minúsculas, números e hífen.`, 'app:'+a.id, {s:'apps', k:a.id});
    else if (seen.has(a.name)) E('apps', `Nome duplicado “${a.name}”.`, 'app:'+a.id, {s:'apps', k:a.id});
    seen.add(a.name);
    if (a.eco === 'other' && !(a.customEco || '').trim()) E('apps', `Informe a linguagem de “${a.name}”.`, 'app:'+a.id, {s:'apps', k:a.id});
    if (a.framework === 'custom' && !((a.custom || {}).name || '').trim()) E('apps', `Dê um nome ao framework de “${a.name}”.`, 'app:'+a.id, {s:'apps', k:a.id});
  }
  for (const q of QUESTIONS) if (applicable(q, c) && c[q.id] === 'custom' && !((c.custom[q.id] || {}).name || '').trim())
    E(q.s, `Dê um nome à solução personalizada em “${q.label}”.`, null, {s:q.s, k:q.id});
  const managed = T(e.auth).managed;
  if (e.auth && T(e.auth).needsDb && e.db === 'none') E('auth', `${tl(e.auth)} precisa de um banco de dados.`, 'auth', {s:'data', k:'db'});
  if (e.auth && e.auth !== 'none' && !e.authMethods.length) E('auth', 'Escolha pelo menos um método de entrada.', 'auth', {s:'auth', k:'authMethods'});
  if (!managed && e.authMethods.includes('magic') && (!e.email || e.email === 'none')) E('auth', 'Magic link precisa de um provedor de e-mail.', 'auth', {s:'integrations', k:'email'});
  if (e.tenancy && e.tenancy !== 'single' && e.authz !== 'org') E('data', 'Isolamento multi-tenant precisa de autorização por organização.', 'tenancy', {s:'auth', k:'authz'});
  const jt = T(e.jobs);
  if (jt.worker && !e.worker.some(w => w.eco === e.mainEco)) E('integrations', `${tl(e.jobs)} precisa de uma aplicação Worker em ${ecoName(e, e.mainEco)} para consumir a fila.`, 'jobs', {s:'apps', k:'apps'});
  if (jt.backend === 'postgres' && e.db !== 'postgres') E('integrations', `${tl(e.jobs)} usa o Postgres como fila.`, 'jobs', {s:'data', k:'db'});
  if (jt.backend === 'db' && (!e.db || e.db === 'none')) E('integrations', `${tl(e.jobs)} guarda os jobs no banco de dados.`, 'jobs', {s:'data', k:'db'});
  if (e.payments && e.payments !== 'none' && (!e.db || e.db === 'none')) E('integrations', 'Pagamentos precisam de banco para registrar eventos de webhook.', 'payments', {s:'data', k:'db'});
  if (!c.name.trim()) E('product', 'Dê um nome ao projeto.', null);
  return errs;
}

export { validate };
