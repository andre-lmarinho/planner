import { ECO_ORDER, ECOSYSTEMS } from './ecosystems.js';
import { TECH, T, tl } from './tech.js';
import { hostApp, hasHost, mainEco, mainFw, hasEco, hasWeb, hasApi, hasWebUi, hasReactUi, hasTsWeb, ssgWeb, ssrWeb, isManaged, authOn, sqlDb, allTs } from './predicates.js';
/* ---------- questions ----------
   scope 'host': options are filtered by the main server ecosystem/framework (TECH eco | ecos | fw | notFw).
   custom: offers an "Other" option for a solution that is not in the catalog.
   Order matters: normalize() walks this list, and later options depend on earlier answers. */
const ecoQuestions = (kind, section, cat, label) => ECO_ORDER.filter(eco => ECOSYSTEMS[eco].tools).map(eco => ({
  id:`${kind}.${eco}`, s:section, cat, eco, custom:true, label:`${label} · ${ECOSYSTEMS[eco].label}`,
  when:c => hasEco(c, eco), opts: ECOSYSTEMS[eco].tools[kind].concat(kind === 'test' ? [{v:'none', label:'None', desc:'Leave out'}] : []),
}));
const QUESTIONS = [
  {id:'repoType', s:'repo', label:'Starting point', opts:[
    {v:'new', label:'New repository', desc:'Start from scratch'},
    {v:'existing', label:'Existing repository', desc:'Inspect and adapt'}]},
  {id:'layout', s:'repo', label:'Organization', opts:[
    {v:'monorepo', label:'Monorepo', desc:'Several apps + packages'},
    {v:'single', label:'Single package', desc:'One app at the root'}]},
  ...ecoQuestions('pm', 'workspace', 'found', 'Toolchain'),
  {id:'mono', s:'workspace', label:'Task orchestrator', cat:'found', custom:true, when:c=>c.layout==='monorepo', opts:[
    {v:'turborepo', when:allTs}, 'nx', 'moon', 'task', {v:'none', label:'None', desc:'Per-app commands'}]},
  {id:'tsStrict', s:'workspace', label:'TypeScript', cat:'found', when:c=>hasEco(c,'ts'), opts:[
    {v:'strict', label:'Strict+', desc:'+ noUncheckedIndexedAccess'}, {v:'standard', label:'Strict', desc:'strict: true'}]},
  {id:'db', s:'data', label:'Database', cat:'data', custom:true, when:hasHost, opts:[
    'postgres', 'mysql', 'sqlite', 'mongodb', {v:'none', label:'None', desc:'No persistence'}]},
  {id:'orm', s:'data', label:'Data access', cat:'data', scope:'host', custom:true, when:c=>hasHost(c) && c.db!=='none',
    opts: Object.keys(TECH).filter(id => TECH[id].db).map(id => ({v:id, when:c => T(id).db==='any' ? true : T(id).db==='mongo' ? c.db==='mongodb' : sqlDb(c)}))},
  {id:'apiLayer', s:'data', label:'Web ↔ server contract', cat:'data', custom:true,
    when:c => hasTsWeb(c) && (hasApi(c) || (hostApp(c) && hostApp(c).eco==='ts')), opts:[
    {v:'openapi', when:hasApi}, {v:'trpc', when:c => mainEco(c)==='ts'}, {v:'graphql', when:hasApi},
    {v:'connect', when:c => hasApi(c) && ['ts','go','rust','jvm','dotnet','python'].includes(mainEco(c))},
    {v:'none', label:'None', desc:'Direct calls'}]},
  {id:'auth', s:'auth', label:'Identity provider', cat:'data', scope:'host', custom:true, when:hasHost, opts:[
    'better-auth','authjs','django-allauth','fastapi-users','authlib','goth','axum-login','laravel-fortify','symfony-security',
    'spring-security','aspnet-identity','devise','rodauth','clerk','workos','auth0','keycloak', {v:'none', label:'None', desc:'No sign-in'}]},
  {id:'authMethods', s:'auth', label:'Sign-in methods', cat:'data', multi:true, when:authOn, opts:[
    {v:'password', label:'Email + password', desc:'Classic'}, {v:'magic', label:'Magic link', desc:'Needs an email provider'},
    {v:'oauth', label:'Google / GitHub', desc:'Social OAuth'}, {v:'passkey', label:'Passkeys', desc:'WebAuthn, passwordless'}]},
  {id:'authSession', s:'auth', label:'Session model', cat:'data', when:authOn,
    hint:'Decides whether a session can be revoked at once and whether every request looks up state.', opts:[
    {v:'db-session', label:'Database session', desc:'httpOnly cookie, revocable', when:c=>!isManaged(c) && c.db!=='none'},
    {v:'jwt', label:'JWT stateless', desc:'Short access + refresh', when:c=>!isManaged(c)},
    {v:'managed', label:'Provider-managed', desc:'Managed lifecycle', when:isManaged}]},
  {id:'authBoundary', s:'auth', label:'Where the request is stopped', cat:'data', when:authOn,
    hint:'This is where authentication connects the front end to the back end.', opts:[
    {v:'server', label:'On the server, per route', desc:'Checked where data is read'},
    {v:'middleware', label:'Middleware + recheck', desc:'Redirects early at the edge', when:ssrWeb},
    {v:'api-guard', label:'API guard', desc:'Web forwards cookie/token', when:hasApi}]},
  {id:'authz', s:'auth', label:'Authorization', cat:'data', when:authOn, opts:[
    {v:'none', label:'Authenticated only', desc:'Signed in sees everything'}, {v:'ownership', label:'Resource owner', desc:'Each user sees their own'},
    {v:'rbac', label:'Roles (RBAC)', desc:'admin, member…'}, {v:'org', label:'Organizations', desc:'Teams + roles'}]},
  {id:'tenancy', s:'data', label:'Isolation between customers', cat:'data', when:c=>c.db && c.db!=='none' && authOn(c), opts:[
    {v:'single', label:'Single-tenant', desc:'No isolation per customer'},
    {v:'tenant-column', label:'Shared tenantId', desc:'Mandatory filter in queries'},
    {v:'rls', label:'Row-Level Security', desc:'Isolation in Postgres', when:c=>c.db==='postgres'},
    {v:'schema', label:'Schema per tenant', desc:'Strong isolation, more ops', when:c=>c.db==='postgres'}]},
  {id:'jobs', s:'integrations', label:'Background work', cat:'integ', scope:'host', custom:true, when:hasHost, opts:[
    'bullmq', {v:'pg-boss', when:c=>c.db==='postgres'}, 'celery', 'rq', 'asynq', {v:'river', when:c=>c.db==='postgres'}, 'apalis',
    'laravel-queue', 'symfony-messenger', 'jobrunr', 'hangfire', 'sidekiq', 'solid-queue', 'temporal', 'inngest', 'trigger',
    {v:'none', label:'None', desc:'Everything synchronous'}]},
  {id:'storage', s:'integrations', label:'Files', cat:'integ', scope:'host', custom:true, when:hasHost, opts:[
    's3', 'gcs', 'vercel-blob', 'uploadthing', {v:'none', label:'None', desc:'No uploads'}]},
  {id:'email', s:'integrations', label:'Transactional email', cat:'integ', scope:'host', custom:true, when:hasHost, opts:[
    'resend', 'postmark', 'ses', 'smtp', {v:'none', label:'None', desc:'No email'}]},
  {id:'payments', s:'integrations', label:'Payments', cat:'integ', scope:'host', custom:true, when:hasHost, opts:[
    'stripe', 'lemonsqueezy', 'paddle', {v:'none', label:'None', desc:'No billing'}]},
  {id:'rendering', s:'cache', label:'Web rendering', cat:'runtime', when:hasWeb, opts:[
    {v:'hybrid', label:'Hybrid', desc:'Static + revalidation', when:ssgWeb}, {v:'ssr', label:'SSR', desc:'Server on every request', when:ssrWeb},
    {v:'spa', label:'SPA', desc:'Renders in the browser', when:hasTsWeb}]},
  {id:'cdn', s:'cache', label:'HTTP cache / CDN', cat:'runtime', when:hasWebUi,
    hint:'Only public responses can be shared at the CDN.', opts:[
    {v:'swr', label:'CDN + SWR', desc:'s-maxage + stale-while-revalidate'}, {v:'static-only', label:'Assets only', desc:'HTML always dynamic'}]},
  {id:'serverCache', s:'cache', label:'Server cache', cat:'runtime', custom:true, when:hasHost, opts:[
    {v:'redis', desc:c => `Shared · ${tl(ECOSYSTEMS[mainEco(c)].redis) || 'Redis client'}`},
    {v:'memory', desc:c => `Per instance · ${ECOSYSTEMS[mainEco(c)].memory ? tl(ECOSYSTEMS[mainEco(c)].memory) : 'no infrastructure'}`},
    {v:'framework', label:c => T(mainFw(c)).cache, desc:'Built-in abstraction', icon:c => mainFw(c), when:c => !!T(mainFw(c)).cache},
    {v:'none', label:'None', desc:'Always hits the database'}]},
  {id:'clientCache', s:'cache', label:'Client cache', cat:'runtime', custom:true, when:hasReactUi, opts:[
    'tanstack-query', 'swr', {v:'none', label:'None', desc:'plain fetch'}]},
  {id:'invalidation', s:'cache', label:'Invalidation', cat:'runtime',
    when:c=>(hasHost(c) && c.serverCache && c.serverCache!=='none') || (hasWebUi(c) && c.cdn==='swr'),
    hint:'The hard part of caching: when data changes, what stops being valid?', opts:[
    {v:'ttl', label:'By time (TTL)', desc:'Simple, eventual'}, {v:'tags', label:'By tags', desc:'The mutation invalidates what changed'},
    {v:'events', label:'By events', desc:'Publishes invalidation', when:c=>c.serverCache==='redis' || (c.jobs && c.jobs!=='none')}]},
  {id:'validation', s:'operations', label:'Input validation', cat:'runtime', scope:'host', custom:true, opts:[
    'zod','valibot','pydantic','go-validator','validator-rs','framework-validation','bean-validation','fluentvalidation','data-annotations','active-model','dry-validation']},
  {id:'env', s:'operations', label:'Configuration', cat:'runtime', opts:[
    {v:'typed', label:'Typed env at startup', desc:'Fails early and readably'}, {v:'plain', label:'Direct read', desc:'No validation'}]},
  {id:'errors', s:'operations', label:'Errors', cat:'runtime', when:hasHost, opts:[
    {v:'typed', label:'Typed errors at the edge', desc:'AppError → HTTP once'}, {v:'default', label:'Framework default', desc:'No convention'}]},
  {id:'logging', s:'operations', label:'Logs', cat:'runtime', custom:true, when:hasHost, opts:[
    {v:'structured', label:c => `Structured ${tl(ECOSYSTEMS[mainEco(c)].logger || 'structlog')}`, desc:'JSON + request id', icon:c => ECOSYSTEMS[mainEco(c)].logger},
    {v:'plain', label:'Plain output', desc:'Unstructured'}]},
  {id:'errorTracking', s:'operations', label:'Error tracking', cat:'runtime', custom:true, opts:[
    'sentry', {v:'none', label:'None', desc:'Logs only'}]},
  {id:'tracing', s:'operations', label:'Distributed tracing', cat:'runtime', custom:true, when:hasHost, opts:[
    'opentelemetry', {v:'none', label:'None', desc:'No traces'}]},
  {id:'rateLimit', s:'operations', label:'Rate limiting', cat:'runtime', when:hasHost, opts:[
    {v:'redis', label:'Redis', desc:'Sliding window, global'}, {v:'memory', label:'In memory', desc:'Per instance'}, {v:'none', label:'None', desc:'No limits'}]},
  ...ecoQuestions('lint', 'quality', 'qual', 'Lint & formatting'),
  ...ecoQuestions('test', 'quality', 'qual', 'Tests'),
  {id:'hooks', s:'quality', label:'Git hooks', cat:'qual', custom:true, opts:[
    {v:'husky', when:allTs}, 'lefthook', 'pre-commit', {v:'none', label:'None', desc:'No pre-commit'}]},
  {id:'e2e', s:'quality', label:'End-to-end tests', cat:'qual', custom:true, when:hasWebUi, opts:[
    'playwright', 'cypress', {v:'none', label:'None', desc:'Leave out'}]},
  {id:'ci', s:'delivery', label:'Continuous integration', cat:'deliv', custom:true, opts:[
    'github-actions', 'gitlab-ci', {v:'none', label:'None', desc:'No CI'}]},
  {id:'ciMode', s:'delivery', label:'Pipeline shape', cat:'deliv', when:c=>c.ci!=='none', opts:[
    {v:'parallel', label:'Parallel jobs', desc:'lint ‖ types ‖ tests'}, {v:'single', label:'Single job', desc:'Sequential, simple'}]},
  {id:'deploy', s:'delivery', label:'Deployment target', cat:'deliv', custom:true, opts:[
    'vercel', 'cloudflare', 'fly', 'railway', 'render', 'docker', 'kubernetes',
    {v:'undecided', label:'Decide later', desc:'Stays open'}, {v:'none', label:'Out of scope', desc:'Leave out'}]},
].map(q => Object.assign(q, {opts: q.opts.map(o => typeof o === 'string' ? {v:o} : o)}));
const Q_BY_ID = Object.fromEntries(QUESTIONS.map(q => [q.id, q]));

export { ecoQuestions, QUESTIONS, Q_BY_ID };
