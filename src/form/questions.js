import { ECOS } from '../catalog/vocabulary.ts';
import { ECOSYSTEMS } from '../catalog/ecosystems.js';
import { T, techsForSlot } from '../catalog/tech.ts';
import { chosen, nameOf } from './answers.js';
import {
  hostApp,
  hasHost,
  mainEco,
  mainFw,
  hasEco,
  hasWeb,
  hasApi,
  hasWebUi,
  hasReactUi,
  hasTsWeb,
  ssgWeb,
  ssrWeb,
  isManaged,
  authOn,
  dbSpeaks,
  allTs,
} from './predicates.js';
/* The questions of the form, in the order they are settled: later options depend on earlier answers.
   custom: offers an "Other" option for a solution that is not in the catalog. */

/** The catalog's technologies for a slot, each offered only where it runs; `when` narrows some of them further. */
const techs = (slot, when = {}) =>
  techsForSlot(slot).map((v) => ({ v, when: (c) => runsOnHost(T(v), c) && (!when[v] || when[v](c)) }));
function runsOnHost(t, c) {
  const eco = mainEco(c),
    fw = mainFw(c);
  return (
    (!t.eco || t.eco === eco) &&
    (!t.ecos || t.ecos.includes(eco)) &&
    (!t.fw || t.fw.includes(fw)) &&
    !(t.notFw && t.notFw.includes(fw)) &&
    (!t.db || t.db === 'any' || t.db === dbSpeaks(c)) &&
    (t.backend !== 'postgres' || c.db === 'postgres')
  );
}
/** One question per language of the repository. */
const perEco = (slot, section, cat, label, extra = []) =>
  ECOS.filter((eco) => techsForSlot(slot, eco).length).map((eco) => ({
    id: `${slot}.${eco}`,
    eco,
    s: section,
    cat,
    custom: true,
    label: `${label} · ${ECOSYSTEMS[eco].label}`,
    when: (c) => hasEco(c, eco),
    opts: [...techsForSlot(slot, eco).map((v) => ({ v })), ...extra],
  }));

/** The library a language brings for the job, when the catalog names one. */
const named = (library) => (library ? [nameOf(library)] : []);

const QUESTIONS = [
  {
    id: 'repoType',
    s: 'repo',
    label: 'Starting point',
    opts: [
      { v: 'new', label: 'New repository', desc: 'Start from scratch' },
      { v: 'existing', label: 'Existing repository', desc: 'Inspect and adapt' },
    ],
  },
  {
    id: 'layout',
    s: 'repo',
    label: 'Organization',
    opts: [
      { v: 'monorepo', label: 'Monorepo', desc: 'Several apps + packages' },
      { v: 'single', label: 'Single package', desc: 'One app at the root' },
    ],
  },
  ...perEco('pm', 'workspace', 'found', 'Toolchain'),
  {
    id: 'mono',
    s: 'workspace',
    label: 'Task orchestrator',
    cat: 'found',
    custom: true,
    when: (c) => c.layout === 'monorepo',
    opts: [...techs('mono', { turborepo: allTs }), { v: 'none', label: 'None', desc: 'Per-app commands' }],
  },
  {
    id: 'tsStrict',
    s: 'workspace',
    label: 'TypeScript',
    cat: 'found',
    when: (c) => hasEco(c, 'ts'),
    opts: [
      { v: 'strict', label: 'Strict+', desc: '+ noUncheckedIndexedAccess' },
      { v: 'standard', label: 'Strict', desc: 'strict: true' },
    ],
  },
  {
    id: 'db',
    s: 'data',
    label: 'Database',
    cat: 'data',
    custom: true,
    when: hasHost,
    opts: [...techs('db'), { v: 'none', label: 'None', desc: 'No persistence' }],
  },
  {
    id: 'orm',
    s: 'data',
    label: 'Data access',
    cat: 'data',
    custom: true,
    when: (c) => hasHost(c) && c.db !== 'none',
    opts: techs('orm'),
  },
  {
    id: 'apiLayer',
    s: 'data',
    label: 'Web ↔ server contract',
    cat: 'data',
    custom: true,
    when: (c) => hasTsWeb(c) && (hasApi(c) || (hostApp(c) && hostApp(c).eco === 'ts')),
    opts: [
      ...techs('apiLayer', { openapi: hasApi, graphql: hasApi, connect: hasApi }),
      { v: 'none', label: 'None', desc: 'Direct calls' },
    ],
  },
  {
    id: 'auth',
    s: 'auth',
    label: 'Identity provider',
    cat: 'data',
    custom: true,
    when: hasHost,
    opts: [...techs('auth'), { v: 'none', label: 'None', desc: 'No sign-in' }],
  },
  {
    id: 'authMethods',
    s: 'auth',
    label: 'Sign-in methods',
    cat: 'data',
    multi: true,
    when: authOn,
    opts: [
      { v: 'password', label: 'Email + password', desc: 'Classic' },
      { v: 'magic', label: 'Magic link', desc: 'Needs an email provider' },
      { v: 'oauth', label: 'Google / GitHub', desc: 'Social OAuth' },
      { v: 'passkey', label: 'Passkeys', desc: 'WebAuthn, passwordless' },
    ],
  },
  {
    id: 'authSession',
    s: 'auth',
    label: 'Session model',
    cat: 'data',
    when: authOn,
    hint: 'Decides whether a session can be revoked at once and whether every request looks up state.',
    opts: [
      {
        v: 'db-session',
        label: 'Database session',
        desc: 'httpOnly cookie, revocable',
        when: (c) => !isManaged(c) && c.db !== 'none',
      },
      { v: 'jwt', label: 'JWT stateless', desc: 'Short access + refresh', when: (c) => !isManaged(c) },
      { v: 'managed', label: 'Provider-managed', desc: 'Managed lifecycle', when: isManaged },
    ],
  },
  {
    id: 'authBoundary',
    s: 'auth',
    label: 'Where the request is stopped',
    cat: 'data',
    when: authOn,
    hint: 'This is where authentication connects the front end to the back end.',
    opts: [
      { v: 'server', label: 'On the server, per route', desc: 'Checked where data is read' },
      { v: 'middleware', label: 'Middleware + recheck', desc: 'Redirects early at the edge', when: ssrWeb },
      { v: 'api-guard', label: 'API guard', desc: 'Web forwards cookie/token', when: hasApi },
    ],
  },
  {
    id: 'authz',
    s: 'auth',
    label: 'Authorization',
    cat: 'data',
    when: authOn,
    opts: [
      { v: 'none', label: 'Authenticated only', desc: 'Signed in sees everything' },
      { v: 'ownership', label: 'Resource owner', desc: 'Each user sees their own' },
      { v: 'rbac', label: 'Roles (RBAC)', desc: 'admin, member…' },
      { v: 'org', label: 'Organizations', desc: 'Teams + roles' },
    ],
  },
  {
    id: 'tenancy',
    s: 'data',
    label: 'Isolation between customers',
    cat: 'data',
    when: (c) => chosen(c.db) && authOn(c),
    opts: [
      { v: 'single', label: 'Single-tenant', desc: 'No isolation per customer' },
      { v: 'tenant-column', label: 'Shared tenantId', desc: 'Mandatory filter in queries' },
      { v: 'rls', label: 'Row-Level Security', desc: 'Isolation in Postgres', when: (c) => c.db === 'postgres' },
      { v: 'schema', label: 'Schema per tenant', desc: 'Strong isolation, more ops', when: (c) => c.db === 'postgres' },
    ],
  },
  {
    id: 'jobs',
    s: 'integrations',
    label: 'Background work',
    cat: 'integ',
    custom: true,
    when: hasHost,
    opts: [...techs('jobs'), { v: 'none', label: 'None', desc: 'Everything synchronous' }],
  },
  {
    id: 'storage',
    s: 'integrations',
    label: 'Files',
    cat: 'integ',
    custom: true,
    when: hasHost,
    opts: [...techs('storage'), { v: 'none', label: 'None', desc: 'No uploads' }],
  },
  {
    id: 'email',
    s: 'integrations',
    label: 'Transactional email',
    cat: 'integ',
    custom: true,
    when: hasHost,
    opts: [...techs('email'), { v: 'none', label: 'None', desc: 'No email' }],
  },
  {
    id: 'payments',
    s: 'integrations',
    label: 'Payments',
    cat: 'integ',
    custom: true,
    when: hasHost,
    opts: [...techs('payments'), { v: 'none', label: 'None', desc: 'No billing' }],
  },
  {
    id: 'rendering',
    s: 'cache',
    label: 'Web rendering',
    cat: 'runtime',
    when: hasWeb,
    opts: [
      { v: 'hybrid', label: 'Hybrid', desc: 'Static + revalidation', when: ssgWeb },
      { v: 'ssr', label: 'SSR', desc: 'Server on every request', when: ssrWeb },
      { v: 'spa', label: 'SPA', desc: 'Renders in the browser', when: hasTsWeb },
    ],
  },
  {
    id: 'cdn',
    s: 'cache',
    label: 'HTTP cache / CDN',
    cat: 'runtime',
    when: hasWebUi,
    hint: 'Only public responses can be shared at the CDN.',
    opts: [
      { v: 'swr', label: 'CDN + SWR', desc: 's-maxage + stale-while-revalidate' },
      { v: 'static-only', label: 'Assets only', desc: 'HTML always dynamic' },
    ],
  },
  {
    id: 'serverCache',
    s: 'cache',
    label: 'Server cache',
    cat: 'runtime',
    custom: true,
    when: hasHost,
    opts: [
      { v: 'redis', desc: (c) => ['Shared', ...named(ECOSYSTEMS[mainEco(c)].redis)].join(' · ') },
      {
        v: 'memory',
        label: 'In memory',
        desc: (c) => ['Per instance', ...named(ECOSYSTEMS[mainEco(c)].memory)].join(' · '),
      },
      {
        v: 'framework',
        label: (c) => T(mainFw(c)).cache,
        desc: 'Built-in abstraction',
        icon: (c) => mainFw(c),
        when: (c) => !!T(mainFw(c)).cache,
      },
      { v: 'none', label: 'None', desc: 'Always hits the database' },
    ],
  },
  {
    id: 'clientCache',
    s: 'cache',
    label: 'Client cache',
    cat: 'runtime',
    custom: true,
    when: hasReactUi,
    opts: [...techs('clientCache'), { v: 'none', label: 'None', desc: 'plain fetch' }],
  },
  {
    id: 'invalidation',
    s: 'cache',
    label: 'Invalidation',
    cat: 'runtime',
    when: (c) => (hasHost(c) && chosen(c.serverCache)) || (hasWebUi(c) && c.cdn === 'swr'),
    hint: 'The hard part of caching: when data changes, what stops being valid?',
    opts: [
      { v: 'ttl', label: 'By time (TTL)', desc: 'Simple, eventual' },
      { v: 'tags', label: 'By tags', desc: 'The mutation invalidates what changed' },
      {
        v: 'events',
        label: 'By events',
        desc: 'Publishes invalidation',
        when: (c) => c.serverCache === 'redis' || chosen(c.jobs),
      },
    ],
  },
  {
    id: 'validation',
    s: 'operations',
    label: 'Input validation',
    cat: 'runtime',
    custom: true,
    when: (c) => hasHost(c) || mainEco(c) === 'ts',
    opts: techs('validation'),
  },
  {
    id: 'env',
    s: 'operations',
    label: 'Configuration',
    cat: 'runtime',
    opts: [
      { v: 'typed', label: 'Typed env at startup', desc: 'Fails early and readably' },
      { v: 'plain', label: 'Direct read', desc: 'No validation' },
    ],
  },
  {
    id: 'errors',
    s: 'operations',
    label: 'Errors',
    cat: 'runtime',
    when: hasHost,
    opts: [
      { v: 'typed', label: 'Typed errors at the edge', desc: 'AppError → HTTP once' },
      { v: 'default', label: 'Framework default', desc: 'No convention' },
    ],
  },
  {
    id: 'logging',
    s: 'operations',
    label: 'Logs',
    cat: 'runtime',
    custom: true,
    when: hasHost,
    opts: [
      {
        v: 'structured',
        label: (c) => ['Structured', ...named(ECOSYSTEMS[mainEco(c)].logger)].join(' '),
        desc: 'JSON + request id',
        icon: (c) => ECOSYSTEMS[mainEco(c)].logger,
      },
      { v: 'plain', label: 'Plain output', desc: 'Unstructured' },
    ],
  },
  {
    id: 'errorTracking',
    s: 'operations',
    label: 'Error tracking',
    cat: 'runtime',
    custom: true,
    opts: [...techs('errorTracking'), { v: 'none', label: 'None', desc: 'Logs only' }],
  },
  {
    id: 'tracing',
    s: 'operations',
    label: 'Distributed tracing',
    cat: 'runtime',
    custom: true,
    when: hasHost,
    opts: [...techs('tracing'), { v: 'none', label: 'None', desc: 'No traces' }],
  },
  {
    id: 'rateLimit',
    s: 'operations',
    label: 'Rate limiting',
    cat: 'runtime',
    when: hasHost,
    opts: [
      { v: 'redis', label: 'Redis', desc: 'Sliding window, global' },
      { v: 'memory', label: 'In memory', desc: 'Per instance' },
      { v: 'none', label: 'None', desc: 'No limits' },
    ],
  },
  ...perEco('lint', 'quality', 'qual', 'Lint & formatting'),
  ...perEco('test', 'quality', 'qual', 'Tests', [{ v: 'none', label: 'None', desc: 'Leave out' }]),
  {
    id: 'hooks',
    s: 'quality',
    label: 'Git hooks',
    cat: 'qual',
    custom: true,
    opts: [...techs('hooks', { husky: allTs }), { v: 'none', label: 'None', desc: 'No pre-commit' }],
  },
  {
    id: 'e2e',
    s: 'quality',
    label: 'End-to-end tests',
    cat: 'qual',
    custom: true,
    when: hasWebUi,
    opts: [...techs('e2e'), { v: 'none', label: 'None', desc: 'Leave out' }],
  },
  {
    id: 'ci',
    s: 'delivery',
    label: 'Continuous integration',
    cat: 'deliv',
    custom: true,
    opts: [...techs('ci'), { v: 'none', label: 'None', desc: 'No CI' }],
  },
  {
    id: 'ciMode',
    s: 'delivery',
    label: 'Pipeline shape',
    cat: 'deliv',
    when: (c) => c.ci !== 'none',
    opts: [
      { v: 'parallel', label: 'Parallel jobs', desc: 'lint ‖ types ‖ tests' },
      { v: 'single', label: 'Single job', desc: 'Sequential, simple' },
    ],
  },
  {
    id: 'deploy',
    s: 'delivery',
    label: 'Deployment target',
    cat: 'deliv',
    custom: true,
    opts: [
      ...techs('deploy'),
      { v: 'undecided', label: 'Decide later', desc: 'Stays open' },
      { v: 'none', label: 'Out of scope', desc: 'Leave out' },
    ],
  },
];
const Q_BY_ID = Object.fromEntries(QUESTIONS.map((q) => [q.id, q]));

const applicable = (q, c) => !q.when || q.when(c);
const availableOpts = (q, c) =>
  q.opts
    .filter((o) => !o.when || o.when(c))
    .concat(q.custom ? [{ v: 'custom', label: 'Other…', desc: 'A solution not in the catalog yet' }] : []);

export { QUESTIONS, Q_BY_ID, applicable, availableOpts };
