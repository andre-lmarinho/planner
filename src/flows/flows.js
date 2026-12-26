import { T, tl } from '../catalog/tech.js';
import { ecoName } from '../configuration/normalize.js';
import { AUTHZ, METHODS } from '../planner/units.js';
/* =========================================================================
   flows/ — how the glue behaves at run time, one flow per concern
   ========================================================================= */
const FLOW_META = {
  request: {label:'Leitura', title:'Request lifecycle (read)', fwd:'↓ requisição', back:'resposta ↑'},
  write:   {label:'Escrita', title:'Write path & invalidation', fwd:'↓ mutação', back:'resposta ↑'},
  auth:    {label:'Login & sessão', title:'Sign-in & session', fwd:'↓ login', back:'sessão ↑'},
  jobs:    {label:'Jobs', title:'Background jobs', fwd:'↓ job'},
  webhook: {label:'Webhooks', title:'Incoming webhooks', fwd:'↓ evento', back:'2xx ↑'},
  delivery:{label:'Entrega', title:'Delivery pipeline', fwd:'↓ mudança'},
};
const chk = (kind, label, detail, ref, extra) => Object.assign({kind, label, detail, ref}, extra || {});

function buildRails(e, has){
  const rails = [];
  const obs = [has('logging') && 'logs', e.errorTracking && e.errorTracking !== 'none' && tl(e.errorTracking), e.tracing && e.tracing !== 'none' && (e.tracing === 'opentelemetry' ? 'OTel' : tl(e.tracing))].filter(Boolean);
  if (obs.length) rails.push({id:'obs', label:'Observabilidade', values:obs, refs:[has('logging') && 'logging', has('observability') && 'observability'].filter(Boolean),
    detail:`Every step emits ${obs.join(', ')} signals correlated by request id.`});
  if (has('env')) rails.push({id:'cfg', label:'Configuração', values:['env tipado', 'falha no boot'], refs:['env'], detail:'Configuration is validated at startup; apps fail fast on missing variables.'});
  return rails;
}
function hostChecks(e, has, st, {write} = {}){
  const host = e.host;
  if (has('ratelimit')) st.checks.push(chk('guard', `Rate limit (${e.rateLimit === 'redis' ? 'Redis' : 'memória'})`, 'Rate limiting runs first on auth and public write endpoints and answers 429 with Retry-After.', 'ratelimit', {code:'429'}));
  if (has('errors')) st.checks.push(chk('guard', `Entrada validada · ${tl(e.validation)}`, `Every external input is validated with ${tl(e.validation)}; invalid input gets 400.`, 'errors', {code:'400'}));
  if (has('auth')){
    const web = e.web[0];
    const label = e.authBoundary === 'api-guard' ? 'Guard valida a sessão' : host !== web ? 'Revalida a sessão' : e.authBoundary === 'middleware' ? 'Recheck da sessão no servidor' : 'Sessão validada na rota';
    st.checks.push(chk('auth', label, 'The session is verified on the server before any data is read or written; callers are never trusted.', 'auth', {code:'401'}));
  }
  if (has('authz')) st.checks.push(chk('auth', `Autorização: ${AUTHZ[e.authz][0]}`, `Authorization (${AUTHZ[e.authz][1].toLowerCase()}) is checked before any data access.`, 'authz', {code:'403'}));
  if (has('tenancy') && e.tenancy !== 'rls') st.checks.push(chk('guard', 'Escopo do tenant aplicado', 'Every data access is scoped to the resolved tenant.', 'tenancy'));
  if (!write && has('cache')) st.checks.push(chk('cache', e.serverCache === 'framework' ? `${T(host.framework).cache}: HIT responde` : 'Cache-aside: HIT responde', `Reads go through the server cache (${tl(e.serverCache === 'framework' ? host.framework : e.serverCache)}); a hit returns without touching the database.`, 'cache', {hit:'HIT servidor'}));
  if (has('jobs')) st.checks.push(chk('info', 'Trabalho lento → fila', 'Slow or retryable work is enqueued instead of running inside the request.', 'jobs'));
  if (has('errors') && e.errors === 'typed') st.checks.push(chk('err', 'AppError → HTTP uma vez', 'Application errors are converted to HTTP/RPC errors exactly once at the boundary; internals never leak.', 'errors'));
}
function clientStation(e, label){
  const ui = e.web[0] || e.site[0] || e.mobile[0];
  return {id:'client', kicker:'Cliente', label: !ui ? 'Cliente HTTP' : label || (ui.kind === 'mobile' ? 'App mobile' : 'Navegador'),
    sub: ui ? `${ui.name} · ${tl(ui.fw)}` : 'parceiros, integrações', icon: ui ? ui.fw : null, checks:[]};
}
function serverStation(e, kicker){
  const h = e.host;
  return {id:'server', kicker: kicker || (h.kind === 'api' ? 'API' : 'Servidor'), label:h.name, sub:tl(h.fw), icon:h.fw, checks:[]};
}

function buildRequestFlow(e, has, unit){
  if (!e.apps.length) return null;
  const S = [], webApp = e.web[0], host = e.host;
  const client = clientStation(e);
  if (has('clientCache')) client.checks.push(chk('cache', `${tl(e.clientCache)}: cache + dedupe`, `${tl(e.clientCache)} serves cached data, dedupes in-flight requests and invalidates queries after mutations.`, 'clientCache'));
  if (e.rendering === 'spa') client.checks.push(chk('info', 'SPA: render no cliente', 'The SPA renders on the client and fetches data from the server contract.', 'cdn'));
  S.push(client);
  if (has('cdn')){
    const edge = {id:'edge', kicker:'Borda', label:'CDN', sub: e.cdn === 'swr' ? 'stale-while-revalidate' : 'assets imutáveis', icon: ['vercel','cloudflare'].includes(e.deploy) ? e.deploy : null, checks:[]};
    if (e.cdn === 'swr') edge.checks.push(chk('cache', 'HIT em páginas públicas (SWR)', 'The CDN serves public, non-personalized responses from cache with stale-while-revalidate; personalized responses bypass it.', 'cdn', {hit:'HIT CDN'}));
    else edge.checks.push(chk('info', 'Só assets estáticos em cache', 'The CDN caches fingerprinted static assets only; HTML and data always reach the app.', 'cdn'));
    if (e.authBoundary === 'middleware' && has('auth')) edge.checks.push(chk('auth', 'Middleware: sem sessão → redireciona', 'Middleware redirects requests without a session as a fast path (not the security boundary).', 'auth', {code:'302'}));
    S.push(edge);
  }
  let hostStation = null;
  if (webApp){
    const w = {id:'web', kicker:'Aplicação web', label:webApp.name, sub:tl(webApp.fw), icon:webApp.fw, checks:[]};
    if (e.rendering && e.rendering !== 'spa') w.checks.push(chk('info', e.rendering === 'hybrid' ? 'Render estático + revalidação' : 'Render no servidor por requisição', e.rendering === 'hybrid' ? 'Public pages render statically and revalidate; authenticated pages render dynamically.' : 'Pages render on the server for every request.', 'cdn'));
    if (has('auth') && host && host !== webApp) w.checks.push(chk('info', 'Repassa a sessão', 'The web app forwards the session cookie/token to the API and never trusts client-side checks.', 'auth'));
    S.push(w);
    if (host === webApp) hostStation = w;
  }
  if (has('apiLayer')) S.push({id:'contract', kicker:'Contrato', label:tl(e.apiLayer), sub:unit('apiLayer').sub, icon:e.apiLayer, checks:[
    chk('guard', 'Tipos de ponta a ponta', `Requests and responses are typed end to end through ${tl(e.apiLayer)}.`, 'apiLayer')]});
  if (host){
    if (!hostStation){ hostStation = serverStation(e); S.push(hostStation); }
    hostChecks(e, has, hostStation);
  }
  dataStation(e, has, unit, S);
  if (has('jobs')) S.push({id:'async', async:true, kicker:'Assíncrono', label:unit('jobs').label, sub:unit('jobs').sub, icon:e.jobs, checks:[chk('info', 'Jobs idempotentes, só ids', 'Jobs carry ids only, are idempotent and safe to retry.', 'jobs')]});
  const ext = [];
  if (has('email')) ext.push(chk('info', `${tl(e.email)}: e-mail transacional`, `Transactional email is sent through ${tl(e.email)} from one module.`, 'email'));
  if (has('storage')) ext.push(chk('info', `${tl(e.storage)}: upload direto assinado`, `Files go directly to ${tl(e.storage)} through signed URLs.`, 'storage'));
  if (has('payments')) ext.push(chk('guard', `${tl(e.payments)}: webhook assinado`, `${tl(e.payments)} webhooks are signature-verified and processed idempotently.`, 'payments'));
  if (ext.length) S.push({id:'ext', async:true, kicker:'Serviços externos', label:'Integrações', sub:'fora da requisição', checks:ext});
  return {id:'request', stations:S, returns:true};
}
function dataStation(e, has, unit, S, extra){
  if (!has('db') && !has('redis')) return;
  const d = {id:'data', kicker:'Dados', label: has('db') ? tl(e.db) : 'Redis', sub: has('db') ? `via ${tl(e.orm)}` : 'chave-valor', icon: has('db') ? e.db : 'redis', checks:[]};
  (extra || []).forEach(x => d.checks.push(x));
  if (!extra && has('db')) d.checks.push(chk('info', `${tl(e.orm)} → ${tl(e.db)}`, `Server modules read and write ${tl(e.db)} through ${tl(e.orm)} with explicit selects.`, 'db'));
  if (has('tenancy') && e.tenancy === 'rls') d.checks.push(chk('guard', 'RLS isola os tenants', 'Postgres row-level security isolates tenants inside the database.', 'tenancy'));
  const r = unit('redis');
  if (r && !extra) d.checks.push(chk('info', `Redis: ${r.sub}`, `One shared Redis client backs ${r.usersEn.join(', ')}.`, 'redis'));
  S.push(d);
}
function buildWriteFlow(e, has, unit){
  if (!e.host || !has('db')) return null;
  const S = [];
  const client = clientStation(e, 'Formulário / ação');
  if (has('clientCache')) client.checks.push(chk('cache', 'Atualização otimista (opcional)', 'The UI may apply an optimistic update and roll it back if the mutation fails.', 'clientCache'));
  S.push(client);
  if (has('apiLayer')) S.push({id:'contract', kicker:'Contrato', label:tl(e.apiLayer), sub:'mutação tipada', icon:e.apiLayer, checks:[chk('guard', 'Input tipado', 'The mutation input is typed end to end.', 'apiLayer')]});
  const st = serverStation(e); hostChecks(e, has, st, {write:true}); S.push(st);
  dataStation(e, has, unit, S, [
    chk('guard', 'Transação: tudo ou nada', 'Writes that change several rows run inside one transaction.', 'db'),
    ...(has('errors') && e.errors === 'typed' ? [chk('err', 'Conflito → 409', 'Unique-constraint violations become a CONFLICT application error (409).', 'errors', {code:'409'})] : [])]);
  const inv = [];
  if (has('cache')) inv.push(chk('cache', {ttl:'Entradas expiram pelo TTL', tags:'Invalida as tags da mutação', events:'Publica evento de invalidação'}[e.invalidation] || 'Invalida o cache', {ttl:'Cached entries expire by TTL; reads may be stale until then.', tags:'The mutating module invalidates the cache tags it affected, right after commit.', events:'An invalidation event is published after commit; subscribers drop affected keys.'}[e.invalidation] || 'Affected cache entries are invalidated after commit.', 'cache'));
  if (has('cdn') && e.cdn === 'swr') inv.push(chk('cache', 'Revalida páginas públicas', 'Public pages that show the changed data are revalidated or purged at the CDN.', 'cdn'));
  if (has('clientCache')) inv.push(chk('cache', 'Invalida queries no cliente', 'The client invalidates the queries affected by the mutation.', 'clientCache'));
  if (inv.length) S.push({id:'invalidate', kicker:'Invalidação', label:'Caches', sub: e.invalidation ? ({ttl:'por TTL', tags:'por tags', events:'por eventos'})[e.invalidation] : 'após o commit', checks:inv});
  const fx = [];
  if (has('jobs')) fx.push(chk('info', 'Enfileira efeitos colaterais', 'Side effects are enqueued after commit.', 'jobs'));
  if (has('email')) fx.push(chk('info', 'E-mail de confirmação', `Confirmation emails go through ${tl(e.email)}.`, 'email'));
  if (fx.length) S.push({id:'effects', async:true, kicker:'Depois do commit', label:'Efeitos colaterais', sub:'fora da requisição', checks:fx});
  return {id:'write', stations:S, returns:true};
}
function buildAuthFlow(e, has){
  if (!has('auth')) return null;
  const t = T(e.auth), managed = !!t.managed, S = [];
  const user = clientStation(e, 'Tela de login');
  user.kicker = 'Usuário';
  const ML = {password:'E-mail + senha', magic:'Magic link', oauth:'Google / GitHub', passkey:'Passkey'};
  e.authMethods.forEach(m => user.checks.push(chk('auth', ML[m], `Users can sign in with ${METHODS[m]}.`, 'auth')));
  S.push(user);
  const p = {id:'provider', kicker: managed ? (t.selfHosted ? 'IdP self-hosted' : 'Provedor gerenciado') : 'Biblioteca de auth', label:tl(e.auth), sub: managed ? 'fora do app' : `em ${e.host.name}`, icon:e.auth, checks:[]};
  if (has('ratelimit')) p.checks.push(chk('guard', 'Rate limit no login', 'Sign-in and sign-up endpoints are rate limited.', 'ratelimit', {code:'429'}));
  if (e.authMethods.includes('password') && !managed) p.checks.push(chk('guard', 'Hash forte (argon2id / bcrypt)', 'Passwords are stored only as strong adaptive hashes.', 'auth'));
  if (e.authMethods.includes('oauth')) p.checks.push(chk('auth', 'OAuth: redirect → callback', 'OAuth uses the authorization code flow with state and PKCE.', 'auth'));
  if (e.authMethods.includes('magic')) p.checks.push(chk('info', managed ? 'Magic link pelo provedor' : `Magic link via ${tl(e.email)}`, 'Magic links are single-use and expire quickly.', managed || !has('email') ? 'auth' : 'email'));
  if (e.authMethods.includes('passkey')) p.checks.push(chk('auth', 'Desafio WebAuthn', 'Passkeys use a WebAuthn challenge bound to the origin.', 'auth'));
  p.checks.push(chk('err', 'Credenciais inválidas', 'Invalid credentials return 401 without revealing which part was wrong.', 'auth', {code:'401'}));
  S.push(p);
  const SESS = {'db-session':['Sessão em banco', [['Sessão gravada no banco','The session row is stored in the database.','db'], ['Cookie httpOnly · Secure · Lax','The session id travels in an httpOnly, Secure, SameSite=Lax cookie.','auth']]],
    jwt:['JWT', [['Access token ≤ 15 min','Access tokens are short-lived.','auth'], ['Refresh rotativo em cookie','Refresh tokens rotate on use and live in httpOnly cookies.','auth']]],
    managed:['Sessão do provedor', [['Emitida pelo provedor','The provider issues and rotates the session.','auth'], ['Servidor só verifica','The server only verifies the session token.','auth']]]}[e.authSession] || ['Sessão', []];
  S.push({id:'session', kicker:'Sessão', label:SESS[0], sub:'criada no login', checks:SESS[1].map(([l, d, r]) => chk('auth', l, d, has(r) ? r : 'auth'))});
  const next = serverStation(e, 'Próximas requisições');
  next.sub = {server:'checagem por rota', middleware:'middleware + recheck', 'api-guard':'guard na API'}[e.authBoundary] || tl(e.host.fw);
  next.checks.push(chk('auth', 'Sessão verificada', 'Every protected request verifies the session on the server.', 'auth', {code:'401'}));
  if (has('authz')) next.checks.push(chk('auth', `Autorização: ${AUTHZ[e.authz][0]}`, `Authorization (${AUTHZ[e.authz][1].toLowerCase()}) is checked before data access.`, 'authz', {code:'403'}));
  S.push(next);
  const out = {'db-session':['Apaga a sessão: revoga na hora','Signing out deletes the session row, revoking it immediately.'], jwt:['Revoga o refresh; access expira','Signing out revokes the refresh token; the access token expires on its own.'], managed:['Revogação no provedor','Sign-out and revocation happen at the provider.']}[e.authSession];
  if (out) S.push({id:'signout', kicker:'Saída', label:'Logout', sub:'revogação', checks:[chk('info', out[0], out[1], 'auth')]});
  return {id:'auth', stations:S, returns:true};
}
function buildJobsFlow(e, has, unit){
  if (!has('jobs')) return null;
  const t = T(e.jobs), worker = e.worker.find(w => w.eco === e.mainEco), S = [];
  const prod = serverStation(e, 'Produtor');
  prod.checks.push(chk('info', 'Enfileira só ids', 'Producers enqueue ids, never full records.', 'jobs'), chk('guard', 'Só depois do commit', 'Jobs are enqueued after the database transaction commits, never before.', 'jobs'));
  S.push(prod);
  const backend = {redis:['Redis', 'redis'], postgres:[tl(e.db), e.db], db:[tl(e.db), e.db], managed:[tl(e.jobs), e.jobs], temporal:['Temporal Server', e.jobs]}[t.backend] || [tl(e.jobs), e.jobs];
  S.push({id:'queue', kicker:'Fila', label:backend[0], sub:tl(e.jobs), icon:backend[1], checks:[chk('info', 'Persistida, sobrevive a deploys', 'Queued jobs survive restarts and deploys.', 'jobs')]});
  S.push({id:'worker', kicker:'Execução', label: t.worker && worker ? worker.name : tl(e.jobs), sub: t.worker && worker ? tl(worker.fw) : t.backend === 'managed' ? 'runtime gerenciado' : `dentro de ${e.host.name}`, icon: t.worker && worker ? worker.fw : e.jobs, checks:[
    chk('guard', 'Idempotente', 'Each job can run more than once without duplicating effects.', 'jobs'),
    chk('info', 'Retry com backoff exponencial', 'Failures retry with exponential backoff and jitter.', 'jobs'),
    chk('err', 'Esgotou → dead-letter', 'Jobs that exhaust retries move to a visible, replayable dead-letter state.', 'jobs', {code:'DLQ'})]});
  const fx = [];
  if (has('db')) fx.push(chk('info', 'Atualiza o banco', 'Jobs write results to the database.', 'db'));
  if (has('email')) fx.push(chk('info', `Envia via ${tl(e.email)}`, 'Jobs send transactional email.', 'email'));
  if (has('storage')) fx.push(chk('info', `Processa arquivos (${tl(e.storage)})`, 'Jobs process uploaded files.', 'storage'));
  if (fx.length) S.push({id:'effects', async:true, kicker:'Efeitos', label:'Resultado', sub:'idempotente', checks:fx});
  return {id:'jobs', stations:S, returns:false};
}
function buildWebhookFlow(e, has){
  if (!has('payments')) return null;
  const S = [];
  S.push({id:'provider', kicker:'Provedor', label:tl(e.payments), sub:'evento assinado', icon:e.payments, checks:[chk('info', 'Reenvia até receber 2xx', 'The provider retries delivery until it receives a 2xx response.', 'payments')]});
  const ep = serverStation(e, 'Endpoint');
  ep.label = `${e.host.name} /webhooks`;
  ep.checks.push(chk('info', 'Lê o corpo cru', 'The raw request body is used for signature verification before any parsing.', 'payments'), chk('guard', 'Assinatura verificada', 'Requests with a missing or invalid signature are rejected.', 'payments', {code:'400'}));
  S.push(ep);
  S.push({id:'idempotency', kicker:'Idempotência', label:tl(e.db), sub:'ids de eventos processados', icon:e.db, checks:[chk('cache', 'Evento repetido → 200 sem efeito', 'Already processed event ids return 200 without side effects.', 'payments', {hit:'duplicado → 200'})]});
  const proc = [chk('info', 'Grava o novo estado', 'The new subscription state is written in one transaction.', 'db')];
  if (has('jobs')) proc.push(chk('info', 'Trabalho lento → fila', 'Slow follow-up work is enqueued.', 'jobs'));
  if (has('email')) proc.push(chk('info', 'Recibo por e-mail', 'Receipts go out through the email module.', 'email'));
  S.push({id:'process', kicker:'Processamento', label:'Assinatura', sub:'responde 2xx rápido', checks:proc});
  return {id:'webhook', stations:S, returns:true};
}
function buildDeliveryFlow(e, has, unit){
  const S = [];
  S.push({id:'commit', kicker:'Local', label:'Commit', sub: has('hooks') ? tl(e.hooks) : 'sem hooks', icon: has('hooks') ? e.hooks : null,
    checks: has('hooks') ? [chk('guard', 'Lint nos arquivos staged', 'Pre-commit hooks lint staged files.', 'hooks', {code:'bloqueado'})] : []});
  S.push({id:'review', kicker:'Revisão', label:'Pull request', sub: has('ci') ? tl(e.ci) : 'sem CI', icon: has('ci') ? e.ci : null, checks:[]});
  if (has('ci')){
    const checks = [];
    for (const eco of e.ecos){
      if (has('lint:'+eco)) checks.push(chk('guard', `Lint · ${ecoName(e, eco)}`, `${ecoName(e, eco)} lint and format checks run.`, 'lint:'+eco));
      if (eco === 'ts' && has('ts')) checks.push(chk('guard', 'Tipos · TypeScript', 'TypeScript typecheck runs.', 'ts'));
      if (has('test:'+eco)) checks.push(chk('guard', `Testes · ${ecoName(e, eco)}`, `${ecoName(e, eco)} tests run.`, 'test:'+eco));
    }
    if (has('e2e')) checks.push(chk('guard', `E2E · ${tl(e.e2e)}`, 'End-to-end smoke tests run headless.', 'e2e'));
    checks.push(chk('err', 'Falha bloqueia o merge', 'A failing job blocks the merge.', 'ci', {code:'falha'}));
    S.push({id:'ci', kicker:'CI', label:tl(e.ci), sub: e.ciMode === 'parallel' ? 'jobs paralelos' : 'job único', icon:e.ci, checks});
  }
  S.push({id:'merge', kicker:'Branch principal', label:'Merge', sub:'main', checks:[]});
  if (has('deploy')){
    const d = [chk('info', 'Segredos por nome, no provedor', 'Secrets live in the hosting provider and are referenced by name.', 'deploy')];
    if (e.errorTracking === 'sentry') d.push(chk('info', 'Release no Sentry', 'Each deployment creates a Sentry release so errors map to commits.', 'observability'));
    S.push({id:'deploy', kicker:'Deploy', label:tl(e.deploy), sub:'sem deploy automático no bootstrap', icon:e.deploy, checks:d});
  } else if (e.deploy === 'undecided') {
    S.push({id:'deploy', kicker:'Deploy', label:'A decidir', sub:'decisão pendente', checks:[chk('guard', 'Destino ainda não decidido', 'The deployment target is unresolved; no hosting is configured.', 'gap:deploy')]});
  }
  return {id:'delivery', stations:S, returns:false};
}
function buildFlows(e, units){
  const byId = new Map(units.map(u => [u.id, u])), has = id => byId.has(id), unit = id => byId.get(id);
  const rails = buildRails(e, has);
  const flows = [buildRequestFlow, buildWriteFlow, buildAuthFlow, buildJobsFlow, buildWebhookFlow, buildDeliveryFlow]
    .map(f => f(e, has, unit)).filter(Boolean);
  flows.forEach(f => Object.assign(f, FLOW_META[f.id], {rails}));
  return flows;
}

export { FLOW_META, chk, buildRails, hostChecks, clientStation, serverStation, buildRequestFlow, dataStation, buildWriteFlow, buildAuthFlow, buildJobsFlow, buildWebhookFlow, buildDeliveryFlow, buildFlows };
