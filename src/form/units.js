import { ECOSYSTEMS } from '../catalog/ecosystems.js';
import { ROLES } from '../catalog/roles.js';
import { T } from '../catalog/tech.ts';
import { unique } from '../shared/data.ts';
import { code as C } from '../shared/text.ts';
import { chosen, customNote, docsOf, isCustom, nameOf } from './answers.js';
import { languageOf } from './configuration.js';
import { isManaged } from './predicates.js';
import {
  AUTHZ,
  BOUNDARIES,
  INVALIDATION,
  METHODS,
  OAUTH_ENV,
  RATE_LIMIT,
  RENDERING,
  SESSIONS,
  TENANCY,
} from './wording.js';

const prefix = (a) => (a.path === '.' ? '' : a.path + '/');

/** Where a shared server module lives: a workspace package for TS monorepos, otherwise inside the host app. */
function modulePath(e, name) {
  const h = e.host || e.apps[0];
  if (!h) return name;
  if (h.eco === 'ts' && e.isMono) return `packages/${name}/index.ts`;
  return prefix(h) + ECOSYSTEMS[h.eco].mod(name, h.framework);
}

/** What the toolchain of a language asks for and leaves at the root of the repository. */
function toolchain(e, eco, pm) {
  const apps = e.apps.filter((a) => a.eco === eco),
    paths = apps.map((a) => C(a.path)).join(', '),
    { setup, files } = ECOSYSTEMS[eco];
  const x = {
    mono: e.isMono,
    several: e.isMono && apps.length > 1,
    paths,
    pm,
    tool: nameOf(pm),
    language: e.ecoName(eco),
    project: e.name,
  };
  return {
    files: files ? files(x) : [],
    act: [
      ...(e.repoType === 'existing' ? ['Reuse existing manifests and lockfiles; add only what is missing.'] : []),
      ...(isCustom(pm)
        ? [
            `Use ${x.tool} (user-specified) as the ${x.language} toolchain for ${paths}; follow its official documentation.`,
          ]
        : []),
      ...setup(x),
    ],
  };
}

/** What reports errors and traces: the question, its answer and its short name on the map. */
export const observabilityTools = (e) =>
  [
    {
      q: 'errorTracking',
      tech: e.errorTracking,
      use: 'for error tracking in every app; stay disabled when unconfigured',
    },
    { q: 'tracing', tech: e.tracing, use: 'for tracing in server apps' },
  ]
    .filter((x) => chosen(x.tech))
    .map((x) => ({ ...x, short: T(x.tech).short || nameOf(x.tech) }));

const REDIS_USE = {
  serverCache: { short: 'cache', en: 'server cache' },
  rateLimit: { short: 'rate limit', en: 'rate limiting' },
  jobs: { short: 'queues', en: 'job queues' },
};

/** What each contract between the web app `w` and the server (the API `a`, or `w` itself) leaves in the repository and asks for. */
const CONTRACTS = {
  trpc: (e, w, a) => ({
    files: [modulePath(e, 'trpc')],
    act: [
      `Create ${C(modulePath(e, 'trpc'))} with a root router and one ${C('health')} procedure.`,
      `Mount it in ${C((a || w).path)} and wire a typed client into ${C(w.path)}.`,
    ],
  }),
  graphql: (e, w, a) => ({
    act: [
      `Expose a GraphQL endpoint in ${C(a.path)} using the idiomatic ${languageOf(a)} server library, with a single ${C('health')} query.`,
      `Generate typed operations for ${C(w.path)} with a reproducible codegen script.`,
    ],
  }),
  connect: (e, w, a) => ({
    files: ['proto/health/v1/health.proto', 'buf.yaml'],
    act: [
      `Define a ${C('proto/')} folder with a ${C('HealthService')} and generate ${languageOf(a)} server stubs with Buf.`,
      `Generate a Connect-Web client for ${C(w.path)}; generation must be reproducible via a script.`,
    ],
  }),
  openapi: (e, w, a) => ({
    act: [
      `Maintain an OpenAPI document for ${C('/health')} next to ${C(a.path)} (generated from code or written spec-first, whichever is idiomatic for ${nameOf(a.fw)}).`,
      `Generate a typed client consumed by ${C(w.path)}; generation must be reproducible via a script.`,
    ],
  }),
};
const customContract = (e, w, a) => ({
  act: [
    `Use ${nameOf(e.apiLayer)} (user-specified) as the contract between ${C(w.path)} and ${C((a || w).path)} with a single health operation.`,
  ],
});

/**
 * The scopes of work the answers add up to. `area` is what a scope is, `name` what was chosen for it; `files` and
 * `env` are what it leaves in the repository; `uses` is drawn on the map without ordering the work.
 */
export function buildUnits(e) {
  const U = [];
  const add = (u) => U.push(u);
  const has = (id) => U.some((u) => u.id === id);
  const hasMono = chosen(e.mono);
  const host = e.host,
    hostDep = host ? ['app:' + host.id] : [];
  const appIds = (apps) => apps.map((a) => 'app:' + a.id);
  const mainTool = 'tool:' + e.mainEco;
  const serverDeps = appIds(e.servers.filter((a) => a.kind !== 'worker'));
  const toolDeps = () => e.ecos.map((x) => 'tool:' + x).concat(has('ts') ? ['ts'] : []);

  for (const eco of e.ecos) {
    const pm = e[`pm.${eco}`] || null;
    const install = pm && !isCustom(pm) && T(pm).install;
    add({
      id: 'tool:' + eco,
      cat: 'found',
      q: pm ? `pm.${eco}` : null,
      tech: pm,
      eco,
      area: `${e.ecoName(eco)} toolchain`,
      label: eco === 'ts' && e.isMono ? `${nameOf(pm)} workspaces` : pm ? nameOf(pm) : e.ecoName(eco),
      en: `${e.ecoName(eco)} toolchain${pm ? ` (${nameOf(pm)})` : ''}`,
      sub: eco === 'ts' ? 'Node.js' : e.ecoName(eco),
      ...toolchain(e, eco, pm),
      val: [install ? `${C(install)} succeeds on a clean checkout.` : 'Dependencies install on a clean checkout.'],
    });
  }
  if (hasMono)
    add({
      id: 'mono',
      cat: 'found',
      q: 'mono',
      tech: e.mono,
      files: [T(e.mono).file],
      area: 'Task orchestration',
      label: nameOf(e.mono),
      sub: 'root tasks',
      deps: e.ecos.map((x) => 'tool:' + x),
      act: [
        `Configure ${nameOf(e.mono)}${customNote(e.mono)} tasks for ${C('dev')}, ${C('build')}, ${C('lint')}, ${C('test')} across every app, with correct dependency ordering.`,
        'Expose those tasks from the repository root so every app runs through the orchestrator, whatever its language.',
        'Leave remote caching disconnected unless credentials are provided; do not invent tokens.',
      ],
      val: ['Running the root build task builds every app.'],
    });
  if (e.ecos.includes('ts'))
    add({
      id: 'ts',
      cat: 'found',
      q: 'tsStrict',
      tech: 'typescript',
      files: [e.isMono ? 'packages/tsconfig/base.json' : 'tsconfig.json'],
      area: 'TypeScript configuration',
      label: 'TypeScript',
      sub: e.tsStrict === 'strict' ? 'strict+' : 'strict',
      deps: ['tool:ts'],
      act: [
        e.isMono
          ? 'Create a shared `packages/tsconfig` package with base, library and app presets.'
          : 'Create a root `tsconfig.json`.',
        e.tsStrict === 'strict'
          ? 'Enable `strict`, `noUncheckedIndexedAccess` and `noImplicitOverride`.'
          : 'Enable `strict`.',
        `Add a ${C('typecheck')} script to every TypeScript app.`,
      ],
      val: ['Typecheck passes in every TypeScript app.'],
    });
  if (e.env === 'typed')
    add({
      id: 'env',
      cat: 'found',
      q: 'env',
      area: 'Configuration',
      label: 'Typed env',
      en: 'Typed environment',
      sub: 'validated at startup',
      files: [modulePath(e, 'env')],
      deps: toolDeps(),
      act: [
        ...e.ecos.map(
          (eco) =>
            `${e.ecoName(eco)} apps parse their environment at startup with ${eco === 'ts' && T(e.validation).eco === 'ts' ? nameOf(e.validation) + ' schemas' : ECOSYSTEMS[eco].env} and fail fast with a readable message.`,
        ),
        'Separate server-only variables from public ones; public variables never include secrets.',
        'Every other scope registers its variables in the matching `.env.example` (names only).',
      ],
      val: ['Starting an app with a missing required variable fails with a clear message.'],
    });

  const appBase = (a) =>
    ['tool:' + a.eco].concat(
      a.eco === 'ts' && has('ts') ? ['ts'] : [],
      hasMono ? ['mono'] : [],
      has('env') ? ['env'] : [],
    );
  for (const a of e.apps) {
    const k = ROLES[a.kind],
      t = T(a.fw),
      custom = isCustom(a.fw);
    const manifest = ECOSYSTEMS[a.eco].manifest(e[`pm.${a.eco}`], a);
    const act =
      a.kind === 'worker'
        ? [
            `Create ${C(a.path)} as a ${nameOf(a.fw)}${custom ? ' (user-specified)' : ''} process${t.init ? ` (${C(t.init)})` : ''}.`,
            'Log a ready message on start and shut down gracefully on SIGTERM; no jobs yet.',
          ]
        : [
            `Scaffold ${C(a.path)} as a ${nameOf(a.fw)} ${k.en.toLowerCase()}${custom ? ` (user-specified framework, ${languageOf(a)})` : ''} using its official generator${t.init ? ` (${C(t.init)})` : ''}, then remove generated sample content.`,
            a.kind === 'api'
              ? 'Expose a single `GET /health` endpoint; no domain endpoints.'
              : 'Keep a minimal home screen; no product features.',
          ];
    if (custom && docsOf(a.fw)) act.push(`Framework documentation: ${docsOf(a.fw)}`);
    if (a.eco === 'ts')
      act.push(
        `Extend the shared TypeScript preset and register ${C('dev')}, ${C('build')}, ${C('typecheck')} scripts${hasMono ? ' in the task graph' : ''}.`,
      );
    else if (hasMono)
      act.push(
        `Expose ${C('dev')}, ${C('build')}, ${C('lint')} and ${C('test')} tasks for ${C(a.name)} through ${nameOf(e.mono)}.`,
      );
    if (a.port) act.push(`Use dev port ${C(String(a.port))}.`);
    add({
      id: 'app:' + a.id,
      cat: 'app',
      tech: a.fw,
      area: k.en,
      kind: a.kind,
      eco: a.eco,
      label: a.name,
      sub: nameOf(a.fw),
      deps: appBase(a),
      app: a,
      act,
      files: (manifest ? [manifest] : [])
        .concat(a.eco === 'ts' && e.isMono ? ['tsconfig.json'] : [], '.env.example')
        .map((f) => prefix(a) + f),
      val:
        a.kind === 'worker'
          ? [`${C(a.name)} starts and stops cleanly.`]
          : a.kind === 'mobile'
            ? [`${C(a.name)} dev server starts and its checks pass.`]
            : [
                `${C(a.name)} builds.`,
                `${C(a.name)} starts on port ${a.port}${a.kind === 'api' ? ' and `/health` returns 200' : ''}.`,
              ],
    });
  }

  const coreDeps = () => [mainTool].concat(hasMono ? ['mono'] : [], has('env') ? ['env'] : []);
  if (chosen(e.db)) {
    const ormT = T(e.orm),
      ormFile = !ormT.file
        ? null
        : host.eco === 'ts' && e.isMono
          ? `packages/database/${ormT.file.split('/').pop()}`
          : prefix(host) + ormT.file;
    add({
      id: 'db',
      cat: 'data',
      q: 'db',
      tech: e.db,
      area: 'Database',
      label: nameOf(e.db),
      sub: `via ${nameOf(e.orm)}`,
      deps: coreDeps(),
      uses: hostDep,
      files: [ormFile],
      env: ['DATABASE_URL'],
      act: [
        `Set up ${nameOf(e.orm)}${customNote(e.orm)} for ${nameOf(e.db)}${customNote(e.db)}${ormFile ? ` (${C(ormFile)})` : ''} with one shared client/connection pool.`,
        ormT.migrate
          ? `Manage schema changes with ${ormT.migrate}; add an empty initial migration and do not invent domain tables.`
          : 'Do not invent collections or domain models; add only connection setup and index management.',
        `Read ${C('DATABASE_URL')} from the environment; document it in ${C('.env.example')} without a value.`,
        'Do not provision a hosted database. A local instance (e.g. Docker Compose) may be documented, not required.',
      ],
      val: [
        'The data layer connects to a local database when one is available; otherwise report the check as skipped.',
      ],
    });
  }

  const redisUsers = e.redisUsers.map((q) => REDIS_USE[q]),
    redisClient = ECOSYSTEMS[e.mainEco].redis;
  if (redisUsers.length)
    add({
      id: 'redis',
      cat: 'data',
      q: e.redisUsers[0],
      tech: 'redis',
      area: 'Shared in-memory store',
      label: 'Redis',
      sub: redisUsers.map((x) => x.short).join(' · '),
      usersEn: redisUsers.map((x) => x.en),
      files: [modulePath(e, 'redis')],
      env: T('redis').env,
      deps: [mainTool].concat(hasMono ? ['mono'] : []),
      act: [
        `Create ${C(modulePath(e, 'redis'))} with one shared Redis client${redisClient ? ` (${nameOf(redisClient)})` : ''} that reads ${C('REDIS_URL')} and closes cleanly on shutdown.`,
        `This single client is shared by: ${redisUsers.map((x) => x.en).join(', ')}. Do not open separate connections per feature.`,
        'Document a local Redis service for development; do not provision hosted Redis.',
      ],
      val: ['The client connects to a local Redis when available; otherwise report the check as skipped.'],
    });

  if (chosen(e.auth)) {
    const t = T(e.auth),
      managed = isManaged(e),
      ownOAuth = e.authMethods.includes('oauth') && !managed;
    add({
      id: 'auth',
      cat: 'data',
      q: 'auth',
      tech: e.auth,
      area: 'Authentication',
      label: nameOf(e.auth),
      sub: e.authMethods.map((m) => METHODS[m].short).join(' · ') || 'no methods',
      env: [...(t.env || []), ...(ownOAuth ? OAUTH_ENV : [])],
      deps: hostDep.concat(t.needsDb && has('db') ? ['db'] : []),
      act: [
        `Integrate ${nameOf(e.auth)}${customNote(e.auth)} in ${C(host.path)} following its official setup guide${docsOf(e.auth) ? ` (${docsOf(e.auth)})` : ''}.`,
        `Enable only these sign-in methods: ${e.authMethods.map((m) => METHODS[m].text).join(', ')}. Sign-up, sign-in and sign-out only; no profile pages.`,
        SESSIONS[e.authSession].act,
        BOUNDARIES[e.authBoundary].act(C(host.name)),
        ownOAuth
          ? `Register OAuth client ids/secrets as environment variable names only (${OAUTH_ENV.map(C).join(', ')}).`
          : null,
        e.authMethods.includes('magic') && !managed
          ? 'Send magic links through the email module from the Integrations scope; until it exists, log the link in development.'
          : null,
        managed
          ? t.runBy === 'self-hosted'
            ? 'The identity provider runs separately: document realm/client configuration, never create accounts or keys.'
            : 'This is a managed service: never create accounts or keys; leave dashboard configuration to the user.'
          : 'Generate auth tables through the data layer migration flow, not by hand.',
        (t.env || []).length ? `Document ${t.env.map(C).join(', ')} in ${C('.env.example')} without values.` : null,
      ].filter(Boolean),
      val: [
        'A local sign-up → sign-in → sign-out round trip works when credentials are present.',
        'An anonymous request to a protected route is rejected with 401 or a redirect.',
      ],
    });
  }
  if (has('auth') && chosen(e.authz)) {
    add({
      id: 'authz',
      cat: 'data',
      q: 'authz',
      name: AUTHZ[e.authz].name,
      area: 'Authorization',
      label: 'Authorization',
      sub: AUTHZ[e.authz].short,
      deps: ['auth'].concat(has('db') ? ['db'] : []),
      act: [
        AUTHZ[e.authz].act,
        'Authorization failures raise a FORBIDDEN application error, mapped to 403 at the boundary.',
      ],
      val: ['A unit test proves a user cannot read a resource they do not own or are not allowed to access.'],
    });
  }
  if (e.tenancy && e.tenancy !== 'single' && has('db')) {
    add({
      id: 'tenancy',
      cat: 'data',
      q: 'tenancy',
      name: TENANCY[e.tenancy].name,
      area: 'Tenant isolation',
      label: 'Multi-tenant',
      en: 'Tenant isolation',
      sub: TENANCY[e.tenancy].short,
      deps: ['db'].concat(has('authz') ? ['authz'] : []),
      act: [TENANCY[e.tenancy].act],
      val: ['A test proves a query made for tenant A never returns tenant B rows.'],
    });
  }
  if (chosen(e.apiLayer)) {
    const w = e.web.find((x) => x.eco === 'ts'),
      a = e.api[0];
    add({
      id: 'apiLayer',
      cat: 'data',
      q: 'apiLayer',
      tech: e.apiLayer,
      area: 'Web ↔ server contract',
      label: nameOf(e.apiLayer),
      sub: a ? `${w.name} → ${a.name}` : `in ${w.name}`,
      ...(isCustom(e.apiLayer) ? customContract : CONTRACTS[e.apiLayer])(e, w, a),
      deps: ['app:' + w.id].concat(a ? ['app:' + a.id] : []),
      val: [`${C(w.name)} calls the ${C('health')} contract with full type checking.`],
    });
  }

  const uiIds = appIds(e.apps.filter((a) => a.kind === 'web' || a.kind === 'site'));
  if (uiIds.length) {
    add({
      id: 'cdn',
      cat: 'runtime',
      q: e.rendering ? 'rendering' : 'cdn',
      name: 'Rendering & HTTP cache',
      area: 'Rendering & HTTP caching',
      label: 'Render & cache HTTP',
      en: 'Rendering & HTTP caching',
      sub: [e.rendering && RENDERING[e.rendering].short, e.cdn === 'swr' ? 'CDN + SWR' : 'assets only']
        .filter(Boolean)
        .join(' · '),
      deps: uiIds,
      act: [
        e.rendering ? RENDERING[e.rendering].act : 'Serve the public site statically.',
        e.cdn === 'swr'
          ? 'Set `Cache-Control: public, s-maxage=…, stale-while-revalidate=…` only on public, non-personalized responses; personalized responses are `private, no-store`.'
          : 'Cache only fingerprinted static assets as immutable; HTML and data responses are not cached at the CDN.',
        'Centralize these headers in one helper per app so the policy is visible in one place.',
      ],
      val: ['Response headers match the policy for one public and one authenticated route.'],
    });
  }
  if (chosen(e.serverCache)) {
    const inv = INVALIDATION[e.invalidation],
      builtIn = e.serverCache === 'framework',
      memory = ECOSYSTEMS[host.eco].memory;
    const tech = builtIn ? host.framework : e.serverCache === 'memory' ? memory : e.serverCache;
    const name = builtIn ? T(host.framework).cache : tech ? nameOf(tech) : 'memory';
    add({
      id: 'cache',
      cat: 'runtime',
      q: 'serverCache',
      tech,
      area: 'Server cache',
      label: 'Server cache',
      sub: `${name} · ${inv.short}`,
      backedBy: name,
      files: builtIn ? [] : [modulePath(e, 'cache')],
      deps: hostDep.concat(e.serverCache === 'redis' && has('redis') ? ['redis'] : []),
      act: builtIn
        ? [
            `Use ${name} with explicit expirations and tags on every cached read; do not rely on implicit defaults.`,
            inv.act,
          ]
        : [
            `Create ${C(modulePath(e, 'cache'))} with a cache-aside helper (get-or-set with a TTL and a loader) backed by ${name}${customNote(e.serverCache)} and namespaced keys.`,
            'Never cache per-user data under shared keys; include the user or tenant in the key when data is scoped.',
            inv.act,
          ],
      val: ['A unit test covers hit, miss and invalidation.'],
    });
  }
  if (chosen(e.clientCache)) {
    const ids = appIds(e.apps.filter((a) => (a.kind === 'web' || a.kind === 'mobile') && T(a.framework).react));
    add({
      id: 'clientCache',
      cat: 'runtime',
      q: 'clientCache',
      tech: e.clientCache,
      area: 'Client data cache',
      label: 'Client cache',
      en: 'Client data cache',
      sub: nameOf(e.clientCache),
      deps: ids.concat(has('apiLayer') ? ['apiLayer'] : []),
      act: [
        `Configure one ${nameOf(e.clientCache)} client per app with explicit stale times and retries only for network errors.`,
        'Add one global handler that surfaces failed mutations to the user.',
        'After every mutation, invalidate the affected queries; never patch unrelated cache entries.',
      ],
      val: ['The provider is mounted at the app root and the app checks pass.'],
    });
  }
  if (host) {
    add({
      id: 'errors',
      cat: 'runtime',
      q: e.errors === 'typed' ? 'errors' : 'validation',
      tech: e.validation,
      area: 'Errors & input validation',
      label: 'Errors & validation',
      en: 'Errors & input validation',
      sub: e.errors === 'typed' ? `AppError · ${nameOf(e.validation)}` : nameOf(e.validation),
      deps: serverDeps.concat(has('apiLayer') ? ['apiLayer'] : []),
      act: [
        `Validate every external input (body, params, query, webhooks) with ${nameOf(e.validation)}${customNote(e.validation)} at the boundary and reject invalid input with 400.`,
      ].concat(
        e.errors === 'typed'
          ? [
              'Create an application error type with semantic codes (NOT_FOUND, CONFLICT, FORBIDDEN, …) raised by server modules without transport dependencies.',
              'Convert application errors to HTTP/RPC errors exactly once at the boundary; never leak stack traces or internal messages.',
            ]
          : ['Use the framework default error handling; do not add a custom error hierarchy.'],
      ),
      val: [
        'Invalid input returns 400 with field errors; an unexpected error returns a generic 500 without internals.',
      ],
    });
  }
  if (chosen(e.logging) && e.logging !== 'plain' && e.servers.length) {
    const loggerOf = (eco) => (isCustom(e.logging) ? e.logging : ECOSYSTEMS[eco].logger);
    const loggers = unique(e.servers.map((a) => a.eco)).map((eco) => ({ eco, lib: loggerOf(eco) }));
    add({
      id: 'logging',
      cat: 'runtime',
      q: 'logging',
      tech: loggerOf(e.mainEco),
      area: 'Structured logging',
      label: 'Logs',
      en: 'Structured logging',
      sub: `${loggers.map((l) => (l.lib ? nameOf(l.lib) : 'structured')).join(' · ')} · request id`,
      files: [modulePath(e, 'logger')],
      deps: appIds(e.servers),
      act: [
        `Use one structured logger per server app: ${loggers.map((l) => `${l.lib ? nameOf(l.lib) : 'a structured logger'} in ${e.ecoName(l.eco)}`).join(', ')}; JSON in production, human-readable in development.`,
        'Attach a request id to every log line of a request and propagate it to downstream calls.',
        'Never log secrets, tokens, cookies or full request bodies.',
      ],
      val: ['Each server app logs one structured line per request with a request id.'],
    });
  }
  const signals = observabilityTools(e);
  if (signals.length) {
    add({
      id: 'observability',
      cat: 'runtime',
      q: signals[0].q,
      tech: signals[0].tech,
      area: 'Observability',
      label: 'Observability',
      sub: signals.map((x) => x.short).join(' + '),
      env: signals.flatMap((x) => T(x.tech).env || []),
      deps: appIds(e.apps).concat(has('logging') ? ['logging'] : []),
      act: [
        ...signals.map(({ tech, use }) =>
          isCustom(tech) ? `Integrate ${nameOf(tech)} (user-specified) ${use}.` : T(tech).setup,
        ),
        has('logging') ? 'Include the trace/request id in logs so errors, traces and logs can be correlated.' : null,
      ].filter(Boolean),
      val: ['Apps start normally with observability variables unset.'],
    });
  }
  if (chosen(e.rateLimit))
    add({
      id: 'ratelimit',
      cat: 'runtime',
      q: 'rateLimit',
      name: RATE_LIMIT[e.rateLimit].name,
      area: 'Rate limiting',
      label: 'Rate limit',
      en: 'Rate limiting',
      sub: RATE_LIMIT[e.rateLimit].short,
      deps: hostDep.concat(e.rateLimit === 'redis' && has('redis') ? ['redis'] : []),
      act: [
        RATE_LIMIT[e.rateLimit].act,
        'Apply it to authentication endpoints and public write endpoints; respond 429 with `Retry-After`.',
      ],
      val: ['A test proves the limiter returns 429 after the limit is exceeded.'],
    });

  const jt = T(e.jobs),
    worker = e.queueWorker;
  if (chosen(e.jobs))
    add({
      id: 'jobs',
      cat: 'integ',
      q: 'jobs',
      tech: e.jobs,
      area: 'Background jobs',
      label: nameOf(e.jobs),
      files: worker ? [modulePath(e, 'jobs')] : [],
      env: jt.env,
      sub: worker ? `consumed by ${worker.name}` : jt.backend === 'managed' ? 'managed runtime' : 'in process',
      deps: hostDep.concat(
        worker ? ['app:' + worker.id] : [],
        jt.backend === 'redis' && has('redis') ? ['redis'] : [],
        (jt.backend === 'postgres' || jt.backend === 'db') && has('db') ? ['db'] : [],
      ),
      act: [
        worker
          ? `Define jobs in ${C(modulePath(e, 'jobs'))}; producers enqueue from server modules only and ${C(worker.name)} runs ${nameOf(e.jobs)}${customNote(e.jobs)} to consume them.`
          : jt.backend === 'managed'
            ? `Install the ${nameOf(e.jobs)} SDK, expose its serve endpoint in ${C(host.name)} and define no business functions yet.`
            : `Run ${nameOf(e.jobs)}${customNote(e.jobs)} inside ${C(host.name)} with its storage in the main database.`,
        jt.backend === 'temporal'
          ? 'Point workers at a Temporal Server (local dev server or Temporal Cloud) through `TEMPORAL_ADDRESS`; do not provision it.'
          : null,
        'Jobs carry ids, not full records, are enqueued after the database transaction commits, and must be idempotent and safe to retry.',
      ].filter(Boolean),
      val: ['The job runtime starts and connects to its backend; one no-op job runs once.'],
    });
  if (chosen(e.storage))
    add({
      id: 'storage',
      cat: 'integ',
      q: 'storage',
      tech: e.storage,
      files: [modulePath(e, 'storage')],
      env: T(e.storage).env,
      area: 'File storage',
      label: nameOf(e.storage),
      sub: 'signed URLs',
      deps: hostDep,
      act: [
        `Create ${C(modulePath(e, 'storage'))} that issues signed, expiring upload and download URLs through ${nameOf(e.storage)}${customNote(e.storage)}; files never stream through the server.`,
        'Validate content type and size before issuing an upload URL.',
      ],
      val: ['Signed URL generation is unit tested with a mocked client.'],
    });
  if (chosen(e.email))
    add({
      id: 'email',
      cat: 'integ',
      q: 'email',
      tech: e.email,
      files: [modulePath(e, 'email')],
      env: T(e.email).env,
      area: 'Transactional email',
      label: nameOf(e.email),
      sub: e.authMethods.includes('magic') ? 'transactional · magic link' : 'transactional',
      deps: hostDep,
      act: [
        `Create ${C(modulePath(e, 'email'))} with one send function using ${nameOf(e.email)}${customNote(e.email)}; templates live in one folder.`,
        'When the provider is unconfigured (development), log the email instead of sending it.',
      ],
      val: ['A unit test asserts the development fallback logs instead of sending.'],
    });
  if (chosen(e.payments))
    add({
      id: 'payments',
      cat: 'integ',
      q: 'payments',
      tech: e.payments,
      env: T(e.payments).env,
      area: 'Payments',
      label: nameOf(e.payments),
      sub: 'idempotent webhooks',
      deps: hostDep.concat(has('db') ? ['db'] : [], has('auth') ? ['auth'] : []),
      act: [
        `Add the ${nameOf(e.payments)}${customNote(e.payments)} SDK and one webhook route that verifies signatures on the raw body and stores processed event ids for idempotency.`,
        'Do not create products, prices or checkout flows.',
      ],
      val: ['Webhook signature verification is unit tested; unsigned requests are rejected.'],
    });

  for (const eco of e.ecos) {
    const lint = e[`lint.${eco}`],
      test = e[`test.${eco}`],
      ofEco = e.apps.filter((a) => a.eco === eco);
    const configFile = (tool) =>
      T(tool).file && [(eco === 'ts' || ofEco.length > 1 ? '' : prefix(ofEco[0])) + T(tool).file];
    if (lint)
      add({
        id: 'lint:' + eco,
        cat: 'qual',
        q: `lint.${eco}`,
        tech: lint,
        eco,
        files: configFile(lint),
        area: `Lint & format (${e.ecoName(eco)})`,
        label: nameOf(lint),
        sub: `lint · ${e.ecoName(eco)}`,
        en: `${e.ecoName(eco)} lint & format (${nameOf(lint)})`,
        deps: appIds(ofEco),
        act: [
          T(lint).setup ||
            `Configure ${nameOf(lint)}${isCustom(lint) ? ' (user-specified)' : ''} for every ${e.ecoName(eco)} app.`,
          'Fix only formatting in files created by this bootstrap.',
        ],
        val: ['The linter reports zero errors.'],
      });
    if (chosen(test))
      add({
        id: 'test:' + eco,
        cat: 'qual',
        q: `test.${eco}`,
        tech: test,
        eco,
        files: configFile(test),
        area: `Unit testing (${e.ecoName(eco)})`,
        label: nameOf(test),
        sub: `tests · ${e.ecoName(eco)}`,
        en: `${e.ecoName(eco)} tests (${nameOf(test)})`,
        deps: appIds(ofEco),
        act: [
          `Configure ${nameOf(test)}${customNote(test)} for every ${e.ecoName(eco)} app.`,
          'Add one meaningful test per application; no snapshot padding.',
        ],
        val: ['The test suite passes.'],
      });
  }
  const lintIds = U.filter((u) => u.id.startsWith('lint:')).map((u) => u.id);
  if (chosen(e.hooks))
    add({
      id: 'hooks',
      cat: 'qual',
      q: 'hooks',
      tech: e.hooks,
      files: [T(e.hooks).file],
      area: 'Git hooks',
      label: nameOf(e.hooks),
      sub: 'pre-commit',
      deps: lintIds.length ? lintIds : e.ecos.map((x) => 'tool:' + x),
      act: [
        `Install ${nameOf(e.hooks)}${customNote(e.hooks)} and run each ecosystem's linter on staged files at pre-commit.`,
      ],
      val: ['A commit with a lint error is blocked locally.'],
    });
  if (chosen(e.e2e))
    add({
      id: 'e2e',
      cat: 'qual',
      q: 'e2e',
      tech: e.e2e,
      files: [T(e.e2e).file],
      area: 'End-to-end testing',
      label: nameOf(e.e2e),
      sub: 'smoke e2e',
      deps: uiIds,
      act: [
        `Configure ${nameOf(e.e2e)}${customNote(e.e2e)} to start each UI application before the run.`,
        'Add one smoke test per UI application that loads its home page.',
        `Add a ${C('test:e2e')} entry point.`,
      ],
      val: ['End-to-end tests pass in headless mode.'],
    });
  if (chosen(e.ci)) {
    const deps = lintIds.concat(
      U.filter((u) => u.id.startsWith('test:')).map((u) => u.id),
      has('ts') ? ['ts'] : [],
      has('e2e') ? ['e2e'] : [],
    );
    const file = T(e.ci).file;
    add({
      id: 'ci',
      cat: 'deliv',
      q: 'ci',
      tech: e.ci,
      files: [file],
      area: 'Continuous integration',
      label: nameOf(e.ci),
      sub: e.ciMode === 'parallel' ? 'parallel jobs' : 'single job',
      deps: deps.length ? deps : e.ecos.map((x) => 'tool:' + x),
      act: [
        file
          ? `Add ${C(file)} triggered on pull/merge requests and pushes to the default branch.`
          : `Configure ${nameOf(e.ci)} (user-specified) on pull/merge requests and pushes to the default branch.`,
        e.ciMode === 'parallel'
          ? 'Run install, lint, type checks, unit tests, e2e and build as separate parallel jobs per ecosystem.'
          : 'Run install, lint, type checks, tests and build sequentially in one job.',
        `Set up each toolchain with dependency caching: ${e.ecos.map((x) => e.ecoName(x)).join(', ')}.`,
        has('redis') || has('db') ? 'Start service containers (database/Redis) only for jobs that need them.' : null,
        'Reference secrets by name only and list every required secret in the completion report.',
      ].filter(Boolean),
      val: ['The pipeline definition is valid.', 'All jobs pass on the PR that introduces them.'],
    });
  }
  if (chosen(e.deploy))
    add({
      id: 'deploy',
      cat: 'deliv',
      q: 'deploy',
      tech: e.deploy,
      area: 'Deployment',
      label: nameOf(e.deploy),
      sub: 'deploy',
      deps: has('ci') ? ['ci'] : appIds(e.apps),
      files: T(e.deploy).file && [...e.apps.map((a) => prefix(a) + 'Dockerfile'), T(e.deploy).file],
      act: [
        T(e.deploy).setup ||
          `Add ${nameOf(e.deploy)}${customNote(e.deploy)} configuration per deployable app (build command, root directory, runtime) without linking projects or creating tokens.`,
        'Document required environment variables per app. Do not push images or trigger deployments.',
      ],
      val: ['Each deployable app builds with the documented command.'],
    });
  return U.map((u, order) => ({
    ...u,
    order,
    tech: u.tech || null,
    name: u.name || nameOf(u.tech),
    en: u.en || u.label,
    custom: isCustom(u.tech),
    docs: docsOf(u.tech),
    skill: T(u.tech).skill,
    deps: unique((u.deps || []).filter(has)),
    files: (u.files || []).filter(Boolean),
    env: u.env || [],
  }));
}
