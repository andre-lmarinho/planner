import { ECOSYSTEMS } from '../catalog/ecosystems.js';
import { T, isCustom, tl, docsOf } from '../catalog/tech.js';
import { REACT, APP_KINDS } from '../catalog/taxonomy.js';
import { ecoName, appEcoLabel } from '../configuration/normalize.js';
/* =========================================================================
   planner/ — implementation units, dependencies, strategies
   ========================================================================= */
const C = s => '`' + s + '`';
const RENDER = {hybrid:'Híbrida', ssr:'SSR', spa:'SPA'};
const AUTHZ = {ownership:['Dono do recurso','Ownership checks'], rbac:['RBAC','Role-based access control'], org:['Organizações + papéis','Organizations with roles']};
const TENANCY = {'tenant-column':['tenantId compartilhado','Shared schema with tenant id'], rls:['Postgres RLS','Postgres row-level security'], schema:['Schema por tenant','Schema per tenant']};
const METHODS = {password:'email and password', magic:'magic link', oauth:'OAuth (Google and GitHub)', passkey:'passkeys (WebAuthn)'};
const METHOD_LABELS = {password:'senha', magic:'magic link', oauth:'OAuth', passkey:'passkey'};
const prefix = a => a.path === '.' ? '' : a.path + '/';
const customNote = id => isCustom(id) ? ' (user-specified, not in the catalog)' : '';

/** Where a shared server module lives: a workspace package for TS monorepos, otherwise inside the host app. */
function modulePath(e, name){
  const h = e.host || e.apps[0];
  if (!h) return name;
  if (h.eco === 'ts' && e.isMono) return `packages/${name}/index.ts`;
  return prefix(h) + ECOSYSTEMS[h.eco].mod(name, h.framework);
}

function toolchainActs(e, eco, pm){
  const apps = e.apps.filter(a => a.eco === eco), paths = apps.map(a => C(a.path)).join(', ');
  const acts = [];
  if (e.repoType === 'existing') acts.push('Reuse existing manifests and lockfiles; add only what is missing.');
  if (isCustom(pm)) acts.push(`Use ${tl(pm)} (user-specified) as the ${ecoName(e, eco)} toolchain for ${paths}; follow its official documentation.`);
  ({
    ts:     () => acts.push(e.isMono ? `Configure ${tl(pm)} workspaces for ${C('apps/*')} and ${C('packages/*')}.` : 'Keep a single package at the repository root.',
                                'Pin the Node.js version (`.nvmrc` and the `engines` field) and set the `packageManager` field.', 'Commit the lockfile.'),
    python: () => acts.push(`Create one ${C('pyproject.toml')} per Python app (${paths}) managed by ${tl(pm)}.`, 'Pin the Python version (`.python-version` and `requires-python`) and commit the lockfile.'),
    go:     () => acts.push(`Initialize one Go module per Go app (${paths}) with a meaningful module path.`, ...(apps.length > 1 ? ['Add a root `go.work` that includes every Go module.'] : []), 'Pin the Go version with the `go` and `toolchain` directives.'),
    rust:   () => acts.push(apps.length > 1 ? 'Create a root Cargo workspace that includes every Rust crate.' : `Create the crate in ${paths}.`, 'Pin the toolchain with `rust-toolchain.toml` and commit `Cargo.lock`.'),
    php:    () => acts.push(`Create ${C('composer.json')} for ${paths} with an explicit PHP version constraint.`, 'Commit `composer.lock`.'),
    jvm:    () => acts.push(pm === 'maven' ? `Use the Maven wrapper (${C('mvnw')}) in ${paths}.` : `Use the Gradle wrapper with the Kotlin DSL in ${paths}.`, 'Pin the JDK version with toolchains.'),
    dotnet: () => acts.push('Pin the SDK with `global.json` and add a solution file that includes every .NET project.', 'Enable nullable reference types and treat warnings as errors in `Directory.Build.props`.'),
    ruby:   () => acts.push('Pin Ruby with `.ruby-version` and commit `Gemfile.lock`.'),
    dart:   () => acts.push('Pin the Flutter SDK version (document it or use `.fvmrc`) and commit `pubspec.lock`.'),
    other:  () => acts.push(`Use the standard package manager, project layout and version pinning of ${ecoName(e, 'other')} for ${paths}.`, 'Configure its standard formatter, linter and test runner and expose them as tasks.'),
  })[eco]();
  return acts;
}

function buildUnits(e){
  const U = [];
  const add = u => { u.deps = u.deps || []; u.en = u.en || u.label; U.push(u); return u; };
  const has = id => U.some(u => u.id === id);
  const hasMono = !!e.mono && e.mono !== 'none';
  const host = e.host, hostDep = host ? ['app:'+host.id] : [];
  const mainTool = 'tool:' + e.mainEco;
  const serverDeps = e.servers.filter(a => a.kind !== 'worker').map(a => 'app:'+a.id);
  const toolDeps = () => e.ecos.map(x => 'tool:'+x).concat(has('ts') ? ['ts'] : []);

  // foundation: one toolchain per ecosystem in the repo
  for (const eco of e.ecos){
    const pm = e[`pm.${eco}`] || null;
    const install = pm && !isCustom(pm) && T(pm).install;
    add({id:'tool:'+eco, cat:'found', q: pm ? `pm.${eco}` : null, tech: pm, icon: pm || eco, eco, area:`${ecoName(e, eco)} toolchain`,
      label: eco === 'ts' && e.isMono ? `${tl(pm)} workspaces` : pm ? tl(pm) : ecoName(e, eco),
      en:`${ecoName(e, eco)} toolchain${pm ? ` (${tl(pm)})` : ''}`, sub: eco === 'ts' ? 'Node.js' : ecoName(e, eco),
      act: toolchainActs(e, eco, pm),
      val:[install ? `${C(install)} succeeds on a clean checkout.` : 'Dependencies install on a clean checkout.']});
  }
  if (hasMono) add({id:'mono', cat:'found', q:'mono', tech:e.mono, area:'Task orchestration', label:tl(e.mono), sub:'tarefas na raiz', deps:e.ecos.map(x => 'tool:'+x),
    act:[`Configure ${tl(e.mono)}${customNote(e.mono)} tasks for ${C('dev')}, ${C('build')}, ${C('lint')}, ${C('test')} across every app, with correct dependency ordering.`,
      'Expose those tasks from the repository root so every app runs through the orchestrator, whatever its language.',
      'Leave remote caching disconnected unless credentials are provided; do not invent tokens.'],
    val:['Running the root build task builds every app.']});
  if (e.ecos.includes('ts')) add({id:'ts', cat:'found', q:'tsStrict', tech:'typescript', area:'TypeScript configuration', label:'TypeScript', sub:e.tsStrict==='strict'?'strict+':'strict', deps:['tool:ts'],
    act:[ e.isMono ? 'Create a shared `packages/tsconfig` package with base, library and app presets.' : 'Create a root `tsconfig.json`.',
      e.tsStrict==='strict' ? 'Enable `strict`, `noUncheckedIndexedAccess` and `noImplicitOverride`.' : 'Enable `strict`.',
      `Add a ${C('typecheck')} script to every TypeScript app.`],
    val:['Typecheck passes in every TypeScript app.']});
  if (e.env === 'typed') add({id:'env', cat:'found', q:'env', tech:null, area:'Configuration', label:'Env tipado', en:'Typed environment', sub:'validado no boot', deps:toolDeps(),
    act:[ ...e.ecos.map(eco => `${ecoName(e, eco)} apps parse their environment at startup with ${eco === 'ts' && e.validation && T(e.validation).eco === 'ts' ? tl(e.validation) + ' schemas' : ECOSYSTEMS[eco].env} and fail fast with a readable message.`),
      'Separate server-only variables from public ones; public variables never include secrets.',
      'Every other scope registers its variables in the matching `.env.example` (names only).'],
    val:['Starting an app with a missing required variable fails with a clear message.']});

  const appBase = a => ['tool:'+a.eco].concat(a.eco === 'ts' && has('ts') ? ['ts'] : [], hasMono ? ['mono'] : [], has('env') ? ['env'] : []);
  for (const a of e.apps){
    const k = APP_KINDS[a.kind], t = T(a.framework), custom = a.framework === 'custom';
    const act = a.kind === 'worker'
      ? [`Create ${C(a.path)} as a ${tl(a.fw)}${custom ? ' (user-specified)' : ''} process${t.init ? ` (${C(t.init)})` : ''}.`, 'Log a ready message on start and shut down gracefully on SIGTERM; no jobs yet.']
      : [`Scaffold ${C(a.path)} as a ${tl(a.fw)} ${k.en.toLowerCase()}${custom ? ` (user-specified framework, ${appEcoLabel(a)})` : ''} using its official generator${t.init ? ` (${C(t.init)})` : ''}, then remove generated sample content.`,
         a.kind === 'api' ? 'Expose a single `GET /health` endpoint; no domain endpoints.' : 'Keep a minimal home screen; no product features.'];
    if (custom && docsOf(a.fw)) act.push(`Framework documentation: ${docsOf(a.fw)}`);
    if (a.eco === 'ts') act.push(`Extend the shared TypeScript preset and register ${C('dev')}, ${C('build')}, ${C('typecheck')} scripts${hasMono ? ' in the task graph' : ''}.`);
    else if (hasMono) act.push(`Expose ${C('dev')}, ${C('build')}, ${C('lint')} and ${C('test')} tasks for ${C(a.name)} through ${tl(e.mono)}.`);
    if (a.port) act.push(`Use dev port ${C(String(a.port))}.`);
    add({id:'app:'+a.id, cat:'app', q:null, s:'apps', tech:a.fw, icon: custom ? a.fw : a.framework, area:k.en, kind:a.kind, eco:a.eco, label:a.name, sub:tl(a.fw), deps:appBase(a), app:a, act,
      val: a.kind === 'worker' ? [`${C(a.name)} starts and stops cleanly.`] : a.kind === 'mobile' ? [`${C(a.name)} dev server starts and its checks pass.`]
        : [`${C(a.name)} builds.`, `${C(a.name)} starts on port ${a.port}${a.kind === 'api' ? ' and `/health` returns 200' : ''}.`]});
  }

  const coreDeps = () => [mainTool].concat(hasMono ? ['mono'] : [], has('env') ? ['env'] : []);
  if (e.db && e.db !== 'none'){
    const ormT = T(e.orm), ormFile = isCustom(e.orm) ? null : (host && host.eco === 'ts' && e.isMono ? `packages/database/${(ormT.file || 'index.ts').split('/').pop()}` : (host ? prefix(host) : '') + ormT.file);
    add({id:'db', cat:'data', q:'db', tech:e.db, area:'Database', label:tl(e.db), sub:`via ${tl(e.orm)}`, deps:coreDeps(), uses:hostDep,
      act:[ `Set up ${tl(e.orm)}${customNote(e.orm)} for ${tl(e.db)}${customNote(e.db)}${ormFile ? ` (${C(ormFile)})` : ''} with one shared client/connection pool.`,
        ormT.migrate ? `Manage schema changes with ${ormT.migrate}; add an empty initial migration and do not invent domain tables.` : 'Do not invent collections or domain models; add only connection setup and index management.',
        `Read ${C('DATABASE_URL')} from the environment; document it in ${C('.env.example')} without a value.`,
        'Do not provision a hosted database. A local instance (e.g. Docker Compose) may be documented, not required.'],
      val:['The data layer connects to a local database when one is available; otherwise report the check as skipped.']});
  }

  const redisUsers = [e.serverCache==='redis' && 'cache', e.rateLimit==='redis' && 'rate limit', T(e.jobs).backend==='redis' && 'filas'].filter(Boolean);
  const REDIS_EN = {cache:'server cache', 'rate limit':'rate limiting', filas:'job queues'};
  const redisClient = ECOSYSTEMS[e.mainEco].redis;
  if (redisUsers.length) add({id:'redis', cat:'data', q:e.serverCache==='redis' ? 'serverCache' : e.rateLimit==='redis' ? 'rateLimit' : 'jobs', tech:'redis', area:'Shared in-memory store', label:'Redis', sub:redisUsers.join(' · '),
    usersEn:redisUsers.map(x => REDIS_EN[x]), deps:[mainTool].concat(hasMono ? ['mono'] : []),
    act:[`Create ${C(modulePath(e, 'redis'))} with one shared Redis client${redisClient ? ` (${tl(redisClient)})` : ''} that reads ${C('REDIS_URL')} and closes cleanly on shutdown.`,
      `This single client is shared by: ${redisUsers.map(x => REDIS_EN[x]).join(', ')}. Do not open separate connections per feature.`,
      'Document a local Redis service for development; do not provision hosted Redis.'],
    val:['The client connects to a local Redis when available; otherwise report the check as skipped.']});

  if (e.auth && e.auth !== 'none' && host){
    const t = T(e.auth);
    const sess = {'db-session':'Use database-backed sessions in an httpOnly, Secure, SameSite=Lax cookie so any session can be revoked immediately.',
      jwt:'Use short-lived signed access tokens (≤ 15 min) with rotating refresh tokens in httpOnly cookies; never store tokens in localStorage.',
      managed:'Session lifecycle is handled by the provider; only verify it on the server.'}[e.authSession];
    const bound = {server:'Check the session explicitly in every protected page and route handler on the server, never only in layouts.',
      middleware:'Add middleware redirects for unauthenticated users as a fast path, and re-check the session on the server wherever data is read; middleware is not the security boundary.',
      'api-guard':`Protect ${C(host.name)} routes with an auth guard/middleware; the web app forwards the session cookie or token and never trusts client-side checks.`}[e.authBoundary];
    add({id:'auth', cat:'data', q:'auth', tech:e.auth, area:'Authentication', label:tl(e.auth), sub:e.authMethods.map(m => METHOD_LABELS[m]).join(' · ') || 'sem métodos',
      deps:hostDep.concat(t.needsDb && has('db') ? ['db'] : []),
      act:[`Integrate ${tl(e.auth)}${customNote(e.auth)} in ${C(host.path)} following its official setup guide${docsOf(e.auth) ? ` (${docsOf(e.auth)})` : ''}.`,
        `Enable only these sign-in methods: ${e.authMethods.map(m => METHODS[m]).join(', ')}. Sign-up, sign-in and sign-out only; no profile pages.`,
        sess, bound,
        e.authMethods.includes('oauth') && !t.managed ? 'Register OAuth client ids/secrets as environment variable names only (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`).' : null,
        e.authMethods.includes('magic') && !t.managed ? 'Send magic links through the email module from the Integrations scope; until it exists, log the link in development.' : null,
        t.managed ? (t.selfHosted ? 'The identity provider runs separately: document realm/client configuration, never create accounts or keys.' : 'This is a managed service: never create accounts or keys; leave dashboard configuration to the user.') : 'Generate auth tables through the data layer migration flow, not by hand.',
        (t.env || []).length ? `Document ${t.env.map(C).join(', ')} in ${C('.env.example')} without values.` : null].filter(Boolean),
      val:['A local sign-up → sign-in → sign-out round trip works when credentials are present.', 'An anonymous request to a protected route is rejected with 401 or a redirect.']});
  }
  if (has('auth') && e.authz && e.authz !== 'none'){
    add({id:'authz', cat:'data', q:'authz', tech:'authz:'+e.authz, area:'Authorization', label:'Autorização', en:'Authorization', sub:AUTHZ[e.authz][0], deps:['auth'].concat(has('db') ? ['db'] : []),
      act:{ownership:['Add one ownership helper used by server modules; every query on user-owned data filters by owner id.'],
        rbac:['Add a role on the user and one central policy module (`can(user, action)`); handlers never compare role strings themselves.'],
        org:['Model organizations, memberships and roles; each request resolves an active organization and checks membership before any data access.']}[e.authz]
        .concat(['Authorization failures raise a FORBIDDEN application error, mapped to 403 at the boundary.']),
      val:['A unit test proves a user cannot read a resource they do not own or are not allowed to access.']});
  }
  if (e.tenancy && e.tenancy !== 'single' && has('db')){
    add({id:'tenancy', cat:'data', q:'tenancy', tech:'tenancy:'+e.tenancy, area:'Tenant isolation', label:'Multi-tenant', en:'Tenant isolation', sub:TENANCY[e.tenancy][0], deps:['db'].concat(has('authz') ? ['authz'] : []),
      act:{'tenant-column':['Add a tenant id to every tenant-owned table and enforce it in one data-access helper; queries without a tenant filter are not allowed.'],
        rls:['Enable Postgres row-level security on tenant-owned tables and set the current tenant per transaction from the resolved organization.'],
        schema:['Create one schema per tenant and resolve the schema per request; migrations run for every tenant schema.']}[e.tenancy],
      val:['A test proves a query made for tenant A never returns tenant B rows.']});
  }
  if (e.apiLayer && e.apiLayer !== 'none' && e.web.length){
    const w = e.web.find(x => x.eco === 'ts') || e.web[0], a = e.api[0];
    add({id:'apiLayer', cat:'data', q:'apiLayer', tech:e.apiLayer, area:'Web ↔ server contract', label:tl(e.apiLayer), sub: a ? `${w.name} → ${a.name}` : `em ${w.name}`,
      deps:['app:'+w.id].concat(a ? ['app:'+a.id] : []),
      act: e.apiLayer === 'trpc' ? [`Create ${C(modulePath(e, 'trpc'))} with a root router and one ${C('health')} procedure.`, `Mount it in ${C((a || w).path)} and wire a typed client into ${C(w.path)}.`]
        : e.apiLayer === 'graphql' ? [`Expose a GraphQL endpoint in ${C(a.path)} using the idiomatic ${appEcoLabel(a)} server library, with a single ${C('health')} query.`, `Generate typed operations for ${C(w.path)} with a reproducible codegen script.`]
        : e.apiLayer === 'connect' ? [`Define a ${C('proto/')} folder with a ${C('HealthService')} and generate ${appEcoLabel(a)} server stubs with Buf.`, `Generate a Connect-Web client for ${C(w.path)}; generation must be reproducible via a script.`]
        : e.apiLayer === 'openapi' ? [`Maintain an OpenAPI document for ${C('/health')} next to ${C(a.path)} (generated from code or written spec-first, whichever is idiomatic for ${tl(a.fw)}).`, `Generate a typed client consumed by ${C(w.path)}; generation must be reproducible via a script.`]
        : [`Use ${tl(e.apiLayer)} (user-specified) as the contract between ${C(w.path)} and ${C((a || w).path)} with a single health operation.`],
      val:[`${C(w.name)} calls the ${C('health')} contract with full type checking.`]});
  }

  // cross-cutting runtime: the glue
  const uiIds = e.apps.filter(a => a.kind === 'web' || a.kind === 'site').map(a => 'app:'+a.id);
  if (uiIds.length){
    const rend = e.rendering;
    add({id:'cdn', cat:'runtime', q: rend ? 'rendering' : 'cdn', tech:'http-cache', area:'Rendering & HTTP caching', label:'Render & cache HTTP', en:'Rendering & HTTP caching',
      sub:[rend && RENDER[rend], e.cdn === 'swr' ? 'CDN + SWR' : 'só assets'].filter(Boolean).join(' · '), deps:uiIds,
      act:[ rend === 'hybrid' ? 'Render public pages statically with time-based revalidation; render authenticated pages dynamically.'
          : rend === 'ssr' ? 'Render pages on the server per request; never cache personalized HTML.'
          : rend === 'spa' ? 'Serve the web app as a static SPA; all data comes from the server contract.' : 'Serve the public site statically.',
        e.cdn === 'swr' ? 'Set `Cache-Control: public, s-maxage=…, stale-while-revalidate=…` only on public, non-personalized responses; personalized responses are `private, no-store`.'
          : 'Cache only fingerprinted static assets as immutable; HTML and data responses are not cached at the CDN.',
        'Centralize these headers in one helper per app so the policy is visible in one place.'],
      val:['Response headers match the policy for one public and one authenticated route.']});
  }
  if (e.serverCache && e.serverCache !== 'none' && host){
    const inv = {ttl:'Invalidate by TTL only; document the default TTL per kind of data.',
      tags:'Tag cached entries and invalidate those tags in the same server module that performs the mutation.',
      events:'Publish an invalidation event after each successful write; subscribers drop the affected keys.'}[e.invalidation];
    const fwCache = T(host.framework).cache, memLib = ECOSYSTEMS[host.eco].memory;
    const tech = e.serverCache === 'redis' ? 'redis' : e.serverCache === 'memory' ? memLib : e.serverCache === 'framework' ? host.framework : e.serverCache;
    const name = e.serverCache === 'framework' ? fwCache : e.serverCache === 'memory' ? (memLib ? tl(memLib) : 'memória') : tl(e.serverCache);
    add({id:'cache', cat:'runtime', q:'serverCache', tech, area:'Server cache', label:'Cache de servidor', en:'Server cache', sub:`${name} · ${({ttl:'TTL', tags:'tags', events:'eventos'})[e.invalidation] || ''}`,
      deps:hostDep.concat(e.serverCache === 'redis' && has('redis') ? ['redis'] : []),
      act: e.serverCache === 'framework'
        ? [`Use ${fwCache} with explicit expirations and tags on every cached read; do not rely on implicit defaults.`, inv]
        : [`Create ${C(modulePath(e, 'cache'))} with a cache-aside helper (get-or-set with a TTL and a loader) backed by ${name}${customNote(e.serverCache)} and namespaced keys.`, 'Never cache per-user data under shared keys; include the user or tenant in the key when data is scoped.', inv],
      val:['A unit test covers hit, miss and invalidation.']});
  }
  if (e.clientCache && e.clientCache !== 'none'){
    const ids = e.apps.filter(a => (a.kind === 'web' || a.kind === 'mobile') && REACT.has(a.framework)).map(a => 'app:'+a.id);
    add({id:'clientCache', cat:'runtime', q:'clientCache', tech:e.clientCache, area:'Client data cache', label:'Cache no cliente', en:'Client data cache', sub:tl(e.clientCache),
      deps:ids.concat(has('apiLayer') ? ['apiLayer'] : []),
      act:[`Configure one ${tl(e.clientCache)} client per app with explicit stale times and retries only for network errors.`,
        'Add one global handler that surfaces failed mutations to the user.', 'After every mutation, invalidate the affected queries; never patch unrelated cache entries.'],
      val:['The provider is mounted at the app root and the app checks pass.']});
  }
  if (host){
    add({id:'errors', cat:'runtime', q: e.errors === 'typed' ? 'errors' : 'validation', tech:e.validation, area:'Errors & input validation', label:'Erros & validação', en:'Errors & input validation',
      sub: e.errors === 'typed' ? `AppError · ${tl(e.validation)}` : tl(e.validation), deps:serverDeps.concat(has('apiLayer') ? ['apiLayer'] : []),
      act:[`Validate every external input (body, params, query, webhooks) with ${tl(e.validation)}${customNote(e.validation)} at the boundary and reject invalid input with 400.`].concat(
        e.errors === 'typed' ? ['Create an application error type with semantic codes (NOT_FOUND, CONFLICT, FORBIDDEN, …) raised by server modules without transport dependencies.', 'Convert application errors to HTTP/RPC errors exactly once at the boundary; never leak stack traces or internal messages.']
          : ['Use the framework default error handling; do not add a custom error hierarchy.']),
      val:['Invalid input returns 400 with field errors; an unexpected error returns a generic 500 without internals.']});
  }
  if (e.logging && e.logging !== 'plain' && e.servers.length){
    const loggers = [...new Set(e.servers.map(a => a.eco))].map(eco => ({eco, lib: isCustom(e.logging) ? e.logging : ECOSYSTEMS[eco].logger}));
    add({id:'logging', cat:'runtime', q:'logging', tech: isCustom(e.logging) ? e.logging : ECOSYSTEMS[e.mainEco].logger, area:'Structured logging', label:'Logs', en:'Structured logging',
      sub:`${loggers.map(l => l.lib ? tl(l.lib) : 'estruturado').join(' · ')} · request id`, deps:e.servers.map(a => 'app:'+a.id),
      act:[`Use one structured logger per server app: ${loggers.map(l => `${l.lib ? tl(l.lib) : 'a structured logger'} in ${ecoName(e, l.eco)}`).join(', ')}; JSON in production, human-readable in development.`,
        'Attach a request id to every log line of a request and propagate it to downstream calls.', 'Never log secrets, tokens, cookies or full request bodies.'],
      val:['Each server app logs one structured line per request with a request id.']});
  }
  const obsTech = (e.errorTracking && e.errorTracking !== 'none') ? e.errorTracking : (e.tracing && e.tracing !== 'none') ? e.tracing : null;
  if (obsTech){
    const parts = [e.errorTracking && e.errorTracking !== 'none' && tl(e.errorTracking), e.tracing && e.tracing !== 'none' && (e.tracing === 'opentelemetry' ? 'OTel' : tl(e.tracing))].filter(Boolean);
    add({id:'observability', cat:'runtime', q: e.errorTracking && e.errorTracking !== 'none' ? 'errorTracking' : 'tracing', tech:obsTech, area:'Observability', label:'Observabilidade', en:'Observability', sub:parts.join(' + '),
      deps:e.apps.map(a => 'app:'+a.id).concat(has('logging') ? ['logging'] : []),
      act:[ e.errorTracking === 'sentry' ? 'Initialize Sentry in every app with its official SDK for that language; read `SENTRY_DSN` and stay disabled when it is unset.'
          : isCustom(e.errorTracking) ? `Integrate ${tl(e.errorTracking)} (user-specified) for error tracking in every app; stay disabled when unconfigured.` : null,
        e.tracing === 'opentelemetry' ? 'Add OpenTelemetry instrumentation for HTTP and the database in server apps; export via OTLP only when `OTEL_EXPORTER_OTLP_ENDPOINT` is set.'
          : isCustom(e.tracing) ? `Integrate ${tl(e.tracing)} (user-specified) for tracing in server apps.` : null,
        has('logging') ? 'Include the trace/request id in logs so errors, traces and logs can be correlated.' : null].filter(Boolean),
      val:['Apps start normally with observability variables unset.']});
  }
  if (e.rateLimit && e.rateLimit !== 'none' && host) add({id:'ratelimit', cat:'runtime', q:'rateLimit', tech:'ratelimit:'+e.rateLimit, area:'Rate limiting', label:'Rate limit', en:'Rate limiting',
    sub: e.rateLimit === 'redis' ? 'Redis · janela deslizante' : 'memória · por instância', deps:hostDep.concat(e.rateLimit === 'redis' && has('redis') ? ['redis'] : []),
    act:[ e.rateLimit === 'redis' ? 'Add a sliding-window rate limiter backed by the shared Redis client.' : 'Add an in-memory rate limiter and document that limits are per instance.',
      'Apply it to authentication endpoints and public write endpoints; respond 429 with `Retry-After`.'],
    val:['A test proves the limiter returns 429 after the limit is exceeded.']});

  // integrations
  const jt = T(e.jobs), worker = e.worker.find(w => w.eco === e.mainEco);
  if (e.jobs && e.jobs !== 'none' && host) add({id:'jobs', cat:'integ', q:'jobs', tech:e.jobs, area:'Background jobs', label:tl(e.jobs), sub: worker && jt.worker ? `consumido por ${worker.name}` : jt.backend === 'managed' ? 'runtime gerenciado' : 'no processo',
    deps:hostDep.concat(worker && jt.worker ? ['app:'+worker.id] : [], jt.backend === 'redis' && has('redis') ? ['redis'] : [], (jt.backend === 'postgres' || jt.backend === 'db') && has('db') ? ['db'] : []),
    act:[ jt.worker ? `Define jobs in ${C(modulePath(e, 'jobs'))}; producers enqueue from server modules only and ${C(worker ? worker.name : 'the worker')} runs ${tl(e.jobs)}${customNote(e.jobs)} to consume them.`
        : jt.backend === 'managed' ? `Install the ${tl(e.jobs)} SDK, expose its serve endpoint in ${C(host.name)} and define no business functions yet.`
        : `Run ${tl(e.jobs)}${customNote(e.jobs)} inside ${C(host.name)} with its storage in the main database.`,
      jt.backend === 'temporal' ? 'Point workers at a Temporal Server (local dev server or Temporal Cloud) through `TEMPORAL_ADDRESS`; do not provision it.' : null,
      'Jobs carry ids, not full records, are enqueued after the database transaction commits, and must be idempotent and safe to retry.'].filter(Boolean),
    val:['The job runtime starts and connects to its backend; one no-op job runs once.']});
  if (e.storage && e.storage !== 'none' && host) add({id:'storage', cat:'integ', q:'storage', tech:e.storage, area:'File storage', label:tl(e.storage), sub:'URLs assinadas', deps:hostDep,
    act:[`Create ${C(modulePath(e, 'storage'))} that issues signed, expiring upload and download URLs through ${tl(e.storage)}${customNote(e.storage)}; files never stream through the server.`, 'Validate content type and size before issuing an upload URL.'],
    val:['Signed URL generation is unit tested with a mocked client.']});
  if (e.email && e.email !== 'none' && host) add({id:'email', cat:'integ', q:'email', tech:e.email, area:'Transactional email', label:tl(e.email), sub: e.authMethods.includes('magic') ? 'transacional · magic link' : 'transacional', deps:hostDep,
    act:[`Create ${C(modulePath(e, 'email'))} with one send function using ${tl(e.email)}${customNote(e.email)}; templates live in one folder.`, 'When the provider is unconfigured (development), log the email instead of sending it.'],
    val:['A unit test asserts the development fallback logs instead of sending.']});
  if (e.payments && e.payments !== 'none' && host) add({id:'payments', cat:'integ', q:'payments', tech:e.payments, area:'Payments', label:tl(e.payments), sub:'webhooks idempotentes', deps:hostDep.concat(has('db') ? ['db'] : [], has('auth') ? ['auth'] : []),
    act:[`Add the ${tl(e.payments)}${customNote(e.payments)} SDK and one webhook route that verifies signatures on the raw body and stores processed event ids for idempotency.`, 'Do not create products, prices or checkout flows.'],
    val:['Webhook signature verification is unit tested; unsigned requests are rejected.']});

  // quality, per ecosystem
  for (const eco of e.ecos){
    const lint = e[`lint.${eco}`], test = e[`test.${eco}`], appIds = e.apps.filter(a => a.eco === eco).map(a => 'app:'+a.id);
    if (lint) add({id:'lint:'+eco, cat:'qual', q:`lint.${eco}`, tech:lint, eco, area:`Lint & format (${ecoName(e, eco)})`, label:tl(lint), sub:`lint · ${ecoName(e, eco)}`, en:`${ecoName(e, eco)} lint & format (${tl(lint)})`, deps:appIds,
      act:[ isCustom(lint) ? `Configure ${tl(lint)} (user-specified) for every ${ecoName(e, eco)} app.` : {
          biome:'Add a root `biome.json` covering every TypeScript workspace.', eslint:'Add a flat ESLint config and a Prettier config covering every TypeScript workspace.',
          oxlint:'Add an Oxlint config plus a formatter check covering every TypeScript workspace.', ruff:'Configure Ruff (lint + format) and mypy in each `pyproject.toml`.',
          'golangci-lint':'Add `.golangci.yml` with a curated linter set and gofmt/goimports formatting.', clippy:'Enforce `cargo fmt` and `cargo clippy` with warnings denied.',
          phpstan:'Add Pint and PHPStan (Larastan for Laravel) at a strict level.', psalm:'Add Psalm and PHP-CS-Fixer.',
          spotless:'Add Spotless (google-java-format or ktlint) to the build.', 'dotnet-format':'Enforce `dotnet format` and the built-in analyzers through `.editorconfig`.',
          rubocop:'Add `.rubocop.yml` (with rubocop-rails for Rails apps).', 'dart-analyze':'Use `flutter_lints` in `analysis_options.yaml`.'}[lint],
        'Fix only formatting in files created by this bootstrap.'],
      val:['The linter reports zero errors.']});
    if (test && test !== 'none') add({id:'test:'+eco, cat:'qual', q:`test.${eco}`, tech:test, eco, area:`Unit testing (${ecoName(e, eco)})`, label:tl(test), sub:`testes · ${ecoName(e, eco)}`, en:`${ecoName(e, eco)} tests (${tl(test)})`, deps:appIds,
      act:[`Configure ${tl(test)}${customNote(test)} for every ${ecoName(e, eco)} app.`, 'Add one meaningful test per application; no snapshot padding.'],
      val:['The test suite passes.']});
  }
  const lintIds = U.filter(u => u.id.startsWith('lint:')).map(u => u.id);
  if (e.hooks && e.hooks !== 'none') add({id:'hooks', cat:'qual', q:'hooks', tech:e.hooks, area:'Git hooks', label:tl(e.hooks), sub:'pre-commit', deps:lintIds.length ? lintIds : e.ecos.map(x => 'tool:'+x),
    act:[`Install ${tl(e.hooks)}${customNote(e.hooks)} and run each ecosystem's linter on staged files at pre-commit.`], val:['A commit with a lint error is blocked locally.']});
  if (e.e2e && e.e2e !== 'none' && uiIds.length) add({id:'e2e', cat:'qual', q:'e2e', tech:e.e2e, area:'End-to-end testing', label:tl(e.e2e), sub:'smoke e2e', deps:uiIds,
    act:[`Configure ${tl(e.e2e)}${customNote(e.e2e)} to start each UI application before the run.`, 'Add one smoke test per UI application that loads its home page.', `Add a ${C('test:e2e')} entry point.`],
    val:['End-to-end tests pass in headless mode.']});
  if (e.ci && e.ci !== 'none'){
    const deps = lintIds.concat(U.filter(u => u.id.startsWith('test:')).map(u => u.id), has('ts') ? ['ts'] : [], has('e2e') ? ['e2e'] : []);
    const file = T(e.ci).file;
    add({id:'ci', cat:'deliv', q:'ci', tech:e.ci, area:'Continuous integration', label:tl(e.ci), sub: e.ciMode === 'parallel' ? 'jobs paralelos' : 'job único', deps: deps.length ? deps : e.ecos.map(x => 'tool:'+x),
      act:[ file ? `Add ${C(file)} triggered on pull/merge requests and pushes to the default branch.` : `Configure ${tl(e.ci)} (user-specified) on pull/merge requests and pushes to the default branch.`,
        e.ciMode === 'parallel' ? 'Run install, lint, type checks, unit tests, e2e and build as separate parallel jobs per ecosystem.' : 'Run install, lint, type checks, tests and build sequentially in one job.',
        `Set up each toolchain with dependency caching: ${e.ecos.map(x => ecoName(e, x)).join(', ')}.`,
        has('redis') || has('db') ? 'Start service containers (database/Redis) only for jobs that need them.' : null,
        'Reference secrets by name only and list every required secret in the completion report.'].filter(Boolean),
      val:['The pipeline definition is valid.', 'All jobs pass on the PR that introduces them.']});
  }
  if (e.deploy && !['undecided','none'].includes(e.deploy)){
    add({id:'deploy', cat:'deliv', q:'deploy', tech:e.deploy, area:'Deployment', label:tl(e.deploy), sub:'deploy', deps: has('ci') ? ['ci'] : e.apps.map(a => 'app:'+a.id),
      act:[ e.deploy === 'docker' ? 'Add a multi-stage `Dockerfile` per application and a `docker-compose.yml` for local runs (including database/Redis if selected).'
          : e.deploy === 'kubernetes' ? 'Add a Dockerfile per application and Kubernetes manifests (or a Helm chart) under `deploy/`; do not apply them to any cluster.'
          : `Add ${tl(e.deploy)}${customNote(e.deploy)} configuration per deployable app (build command, root directory, runtime) without linking projects or creating tokens.`,
        'Document required environment variables per app. Do not push images or trigger deployments.'],
      val:['Each deployable app builds with the documented command.']});
  }
  U.forEach((u, i) => { u.order = i; u.docs = docsOf(u.tech); u.skill = T(u.tech).skill; u.custom = isCustom(u.tech); });
  return U;
}

export { C, RENDER, AUTHZ, TENANCY, METHODS, METHOD_LABELS, prefix, customNote, modulePath, toolchainActs, buildUnits };
