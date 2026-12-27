import { T } from '../catalog/tech.ts';
import { nameOf } from './answers.js';
import { isManaged } from './predicates.js';
import { observabilityTools } from './units.js';
import { AUTHZ, BOUNDARIES, INVALIDATION, METHODS, RATE_LIMIT, SESSIONS } from './wording.js';

/** How the system behaves at run time: one flow per concern, a list of stations with what each one checks. */
export const FLOW_META = {
  request: { label: 'Read', title: 'Request lifecycle (read)', fwd: '↓ request', back: 'response ↑' },
  write: { label: 'Write', title: 'Write path & invalidation', fwd: '↓ mutation', back: 'response ↑' },
  auth: { label: 'Sign-in & session', title: 'Sign-in & session', fwd: '↓ login', back: 'session ↑' },
  jobs: { label: 'Jobs', title: 'Background jobs', fwd: '↓ job' },
  webhook: { label: 'Webhooks', title: 'Incoming webhooks', fwd: '↓ event', back: '2xx ↑' },
  delivery: { label: 'Delivery', title: 'Delivery pipeline', fwd: '↓ change' },
};
const chk = (kind, label, detail, ref, extra) => ({ kind, label, detail, ref, ...extra });

function buildRails(e, has) {
  const rails = [];
  const obs = [...(has('logging') ? ['logs'] : []), ...observabilityTools(e).map((x) => x.short)];
  if (obs.length)
    rails.push({
      id: 'obs',
      label: 'Observability',
      values: obs,
      refs: [has('logging') && 'logging', has('observability') && 'observability'].filter(Boolean),
      detail: `Every step emits ${obs.join(', ')} signals correlated by request id.`,
    });
  if (has('env'))
    rails.push({
      id: 'cfg',
      label: 'Configuration',
      values: ['typed env', 'fails at startup'],
      refs: ['env'],
      detail: 'Configuration is validated at startup; apps fail fast on missing variables.',
    });
  return rails;
}
function hostChecks(e, has, st, { write } = {}) {
  const host = e.host;
  if (has('ratelimit'))
    st.checks.push(
      chk(
        'guard',
        `Rate limit (${RATE_LIMIT[e.rateLimit].store})`,
        'Rate limiting runs first on auth and public write endpoints and answers 429 with Retry-After.',
        'ratelimit',
        { code: '429' },
      ),
    );
  if (has('errors'))
    st.checks.push(
      chk(
        'guard',
        `Input validated · ${nameOf(e.validation)}`,
        `Every external input is validated with ${nameOf(e.validation)}; invalid input gets 400.`,
        'errors',
        { code: '400' },
      ),
    );
  if (has('auth')) {
    const web = e.web[0];
    const label =
      e.authBoundary === 'api-guard'
        ? 'Guard verifies the session'
        : host !== web
          ? 'Verifies the session again'
          : e.authBoundary === 'middleware'
            ? 'Session rechecked on the server'
            : 'Session verified in the route';
    st.checks.push(
      chk(
        'auth',
        label,
        'The session is verified on the server before any data is read or written; callers are never trusted.',
        'auth',
        { code: '401' },
      ),
    );
  }
  if (has('authz'))
    st.checks.push(
      chk(
        'auth',
        `Authorization: ${AUTHZ[e.authz].short}`,
        `Authorization (${AUTHZ[e.authz].name.toLowerCase()}) is checked before any data access.`,
        'authz',
        { code: '403' },
      ),
    );
  if (has('tenancy') && e.tenancy !== 'rls')
    st.checks.push(
      chk('guard', 'Tenant scope applied', 'Every data access is scoped to the resolved tenant.', 'tenancy'),
    );
  if (!write && has('cache'))
    st.checks.push(
      chk(
        'cache',
        e.serverCache === 'framework' ? `${T(host.framework).cache}: a HIT answers` : 'Cache-aside: a HIT answers',
        `Reads go through the server cache (${e.serverCache === 'framework' ? nameOf(host.framework) : e.serverCache === 'memory' ? 'In memory' : nameOf(e.serverCache)}); a hit returns without touching the database.`,
        'cache',
        { hit: 'server HIT' },
      ),
    );
  if (has('jobs'))
    st.checks.push(
      chk(
        'info',
        'Slow work → queue',
        'Slow or retryable work is enqueued instead of running inside the request.',
        'jobs',
      ),
    );
  if (has('errors') && e.errors === 'typed')
    st.checks.push(
      chk(
        'err',
        'AppError → HTTP once',
        'Application errors are converted to HTTP/RPC errors exactly once at the boundary; internals never leak.',
        'errors',
      ),
    );
}
function clientStation(e, label) {
  const ui = e.web[0] || e.site[0] || e.mobile[0];
  return {
    id: 'client',
    kicker: 'Client',
    label: !ui ? 'HTTP client' : label || (ui.kind === 'mobile' ? 'Mobile app' : 'Browser'),
    sub: ui ? `${ui.name} · ${nameOf(ui.fw)}` : 'partners, integrations',
    icon: ui ? ui.fw : null,
    checks: [],
  };
}
function serverStation(e, kicker) {
  const h = e.host;
  return {
    id: 'server',
    kicker: kicker || (h.kind === 'api' ? 'API' : 'Server'),
    label: h.name,
    sub: nameOf(h.fw),
    icon: h.fw,
    checks: [],
  };
}

function buildRequestFlow(e, has, unit) {
  if (!e.apps.length) return null;
  const S = [],
    webApp = e.web[0],
    host = e.host;
  const client = clientStation(e);
  if (has('clientCache'))
    client.checks.push(
      chk(
        'cache',
        `${nameOf(e.clientCache)}: cache + dedupe`,
        `${nameOf(e.clientCache)} serves cached data, dedupes in-flight requests and invalidates queries after mutations.`,
        'clientCache',
      ),
    );
  if (e.rendering === 'spa')
    client.checks.push(
      chk(
        'info',
        'SPA: renders in the browser',
        'The SPA renders on the client and fetches data from the server contract.',
        'cdn',
      ),
    );
  S.push(client);
  if (has('cdn')) {
    const edge = {
      id: 'edge',
      kicker: 'Edge',
      label: 'CDN',
      sub: e.cdn === 'swr' ? 'stale-while-revalidate' : 'immutable assets',
      icon: T(e.deploy).cdn ? e.deploy : null,
      checks: [],
    };
    if (e.cdn === 'swr')
      edge.checks.push(
        chk(
          'cache',
          'HIT on public pages (SWR)',
          'The CDN serves public, non-personalized responses from cache with stale-while-revalidate; personalized responses bypass it.',
          'cdn',
          { hit: 'HIT CDN' },
        ),
      );
    else
      edge.checks.push(
        chk(
          'info',
          'Only static assets cached',
          'The CDN caches fingerprinted static assets only; HTML and data always reach the app.',
          'cdn',
        ),
      );
    if (e.authBoundary === 'middleware' && has('auth'))
      edge.checks.push(
        chk(
          'auth',
          'Middleware: no session → redirect',
          'Middleware redirects requests without a session as a fast path (not the security boundary).',
          'auth',
          { code: '302' },
        ),
      );
    S.push(edge);
  }
  let hostStation = null;
  if (webApp) {
    const w = { id: 'web', kicker: 'Web app', label: webApp.name, sub: nameOf(webApp.fw), icon: webApp.fw, checks: [] };
    if (e.rendering && e.rendering !== 'spa')
      w.checks.push(
        chk(
          'info',
          e.rendering === 'hybrid' ? 'Static render + revalidation' : 'Server render per request',
          e.rendering === 'hybrid'
            ? 'Public pages render statically and revalidate; authenticated pages render dynamically.'
            : 'Pages render on the server for every request.',
          'cdn',
        ),
      );
    if (has('auth') && host && host !== webApp)
      w.checks.push(
        chk(
          'info',
          'Forwards the session',
          'The web app forwards the session cookie/token to the API and never trusts client-side checks.',
          'auth',
        ),
      );
    S.push(w);
    if (host === webApp) hostStation = w;
  }
  if (has('apiLayer'))
    S.push({
      id: 'contract',
      kicker: 'Contract',
      label: nameOf(e.apiLayer),
      sub: unit('apiLayer').sub,
      icon: e.apiLayer,
      checks: [
        chk(
          'guard',
          'End-to-end types',
          `Requests and responses are typed end to end through ${nameOf(e.apiLayer)}.`,
          'apiLayer',
        ),
      ],
    });
  if (host) {
    if (!hostStation) {
      hostStation = serverStation(e);
      S.push(hostStation);
    }
    hostChecks(e, has, hostStation);
  }
  dataStation(e, has, unit, S);
  if (has('jobs'))
    S.push({
      id: 'async',
      async: true,
      kicker: 'Async',
      label: unit('jobs').label,
      sub: unit('jobs').sub,
      icon: e.jobs,
      checks: [
        chk('info', 'Idempotent jobs, ids only', 'Jobs carry ids only, are idempotent and safe to retry.', 'jobs'),
      ],
    });
  const ext = [];
  if (has('email'))
    ext.push(
      chk(
        'info',
        `${nameOf(e.email)}: transactional email`,
        `Transactional email is sent through ${nameOf(e.email)} from one module.`,
        'email',
      ),
    );
  if (has('storage'))
    ext.push(
      chk(
        'info',
        `${nameOf(e.storage)}: signed direct upload`,
        `Files go directly to ${nameOf(e.storage)} through signed URLs.`,
        'storage',
      ),
    );
  if (has('payments'))
    ext.push(
      chk(
        'guard',
        `${nameOf(e.payments)}: signed webhook`,
        `${nameOf(e.payments)} webhooks are signature-verified and processed idempotently.`,
        'payments',
      ),
    );
  if (ext.length)
    S.push({
      id: 'ext',
      async: true,
      kicker: 'External services',
      label: 'Integrations',
      sub: 'outside the request',
      checks: ext,
    });
  return { id: 'request', stations: S };
}
function dataStation(e, has, unit, S, extra) {
  if (!has('db') && !has('redis')) return;
  const d = {
    id: 'data',
    kicker: 'Data',
    label: has('db') ? nameOf(e.db) : 'Redis',
    sub: has('db') ? `via ${nameOf(e.orm)}` : 'key-value',
    icon: has('db') ? e.db : 'redis',
    checks: [],
  };
  (extra || []).forEach((x) => d.checks.push(x));
  if (!extra && has('db'))
    d.checks.push(
      chk(
        'info',
        `${nameOf(e.orm)} → ${nameOf(e.db)}`,
        `Server modules read and write ${nameOf(e.db)} through ${nameOf(e.orm)} with explicit selects.`,
        'db',
      ),
    );
  if (has('tenancy') && e.tenancy === 'rls')
    d.checks.push(
      chk(
        'guard',
        'RLS isolates tenants',
        'Postgres row-level security isolates tenants inside the database.',
        'tenancy',
      ),
    );
  const r = unit('redis');
  if (r && !extra)
    d.checks.push(chk('info', `Redis: ${r.sub}`, `One shared Redis client backs ${r.usersEn.join(', ')}.`, 'redis'));
  S.push(d);
}
function buildWriteFlow(e, has, unit) {
  if (!e.host || !has('db')) return null;
  const S = [];
  const client = clientStation(e, 'Form / action');
  if (has('clientCache'))
    client.checks.push(
      chk(
        'cache',
        'Optimistic update (optional)',
        'The UI may apply an optimistic update and roll it back if the mutation fails.',
        'clientCache',
      ),
    );
  S.push(client);
  if (has('apiLayer'))
    S.push({
      id: 'contract',
      kicker: 'Contract',
      label: nameOf(e.apiLayer),
      sub: 'typed mutation',
      icon: e.apiLayer,
      checks: [chk('guard', 'Typed input', 'The mutation input is typed end to end.', 'apiLayer')],
    });
  const st = serverStation(e);
  hostChecks(e, has, st, { write: true });
  S.push(st);
  dataStation(e, has, unit, S, [
    chk('guard', 'Transaction: all or nothing', 'Writes that change several rows run inside one transaction.', 'db'),
    ...(has('errors') && e.errors === 'typed'
      ? [
          chk(
            'err',
            'Conflict → 409',
            'Unique-constraint violations become a CONFLICT application error (409).',
            'errors',
            { code: '409' },
          ),
        ]
      : []),
  ]);
  const inv = [];
  if (has('cache')) inv.push(chk('cache', ...INVALIDATION[e.invalidation].step, 'cache'));
  if (has('cdn') && e.cdn === 'swr')
    inv.push(
      chk(
        'cache',
        'Revalidates public pages',
        'Public pages that show the changed data are revalidated or purged at the CDN.',
        'cdn',
      ),
    );
  if (has('clientCache'))
    inv.push(
      chk(
        'cache',
        'Invalidates client queries',
        'The client invalidates the queries affected by the mutation.',
        'clientCache',
      ),
    );
  if (inv.length)
    S.push({
      id: 'invalidate',
      kicker: 'Invalidation',
      label: 'Caches',
      sub: e.invalidation ? INVALIDATION[e.invalidation].by : 'after commit',
      checks: inv,
    });
  const fx = [];
  if (has('jobs')) fx.push(chk('info', 'Enqueues side effects', 'Side effects are enqueued after commit.', 'jobs'));
  if (has('email'))
    fx.push(chk('info', 'Confirmation email', `Confirmation emails go through ${nameOf(e.email)}.`, 'email'));
  if (fx.length)
    S.push({
      id: 'effects',
      async: true,
      kicker: 'After commit',
      label: 'Side effects',
      sub: 'outside the request',
      checks: fx,
    });
  return { id: 'write', stations: S };
}
function buildAuthFlow(e, has) {
  if (!has('auth')) return null;
  const t = T(e.auth),
    managed = isManaged(e),
    S = [];
  const user = clientStation(e, 'Sign-in screen');
  user.kicker = 'User';
  e.authMethods.forEach((m) =>
    user.checks.push(chk('auth', METHODS[m].screen, `Users can sign in with ${METHODS[m].text}.`, 'auth')),
  );
  S.push(user);
  const p = {
    id: 'provider',
    kicker: managed ? (t.runBy === 'self-hosted' ? 'Self-hosted IdP' : 'Managed provider') : 'Auth library',
    label: nameOf(e.auth),
    sub: managed ? 'outside the app' : `in ${e.host.name}`,
    icon: e.auth,
    checks: [],
  };
  if (has('ratelimit'))
    p.checks.push(
      chk('guard', 'Rate limit on sign-in', 'Sign-in and sign-up endpoints are rate limited.', 'ratelimit', {
        code: '429',
      }),
    );
  if (e.authMethods.includes('password') && !managed)
    p.checks.push(
      chk('guard', 'Strong hash (argon2id / bcrypt)', 'Passwords are stored only as strong adaptive hashes.', 'auth'),
    );
  if (e.authMethods.includes('oauth'))
    p.checks.push(
      chk('auth', 'OAuth: redirect → callback', 'OAuth uses the authorization code flow with state and PKCE.', 'auth'),
    );
  if (e.authMethods.includes('magic'))
    p.checks.push(
      chk(
        'info',
        managed ? 'Magic link by the provider' : `Magic link via ${nameOf(e.email)}`,
        'Magic links are single-use and expire quickly.',
        managed || !has('email') ? 'auth' : 'email',
      ),
    );
  if (e.authMethods.includes('passkey'))
    p.checks.push(chk('auth', 'WebAuthn challenge', 'Passkeys use a WebAuthn challenge bound to the origin.', 'auth'));
  p.checks.push(
    chk(
      'err',
      'Invalid credentials',
      'Invalid credentials return 401 without revealing which part was wrong.',
      'auth',
      { code: '401' },
    ),
  );
  S.push(p);
  const session = SESSIONS[e.authSession];
  S.push({
    id: 'session',
    kicker: 'Session',
    label: session.title,
    sub: 'created at sign-in',
    checks: session.steps.map(([l, d, r]) => chk('auth', l, d, has(r) ? r : 'auth')),
  });
  const next = serverStation(e, 'Next requests');
  next.sub = BOUNDARIES[e.authBoundary].short;
  next.checks.push(
    chk('auth', 'Session verified', 'Every protected request verifies the session on the server.', 'auth', {
      code: '401',
    }),
  );
  if (has('authz'))
    next.checks.push(
      chk(
        'auth',
        `Authorization: ${AUTHZ[e.authz].short}`,
        `Authorization (${AUTHZ[e.authz].name.toLowerCase()}) is checked before data access.`,
        'authz',
        { code: '403' },
      ),
    );
  S.push(next);
  S.push({
    id: 'signout',
    kicker: 'Sign-out',
    label: 'Sign-out',
    sub: 'revocation',
    checks: [chk('info', ...session.signOut, 'auth')],
  });
  return { id: 'auth', stations: S };
}
function buildJobsFlow(e, has) {
  if (!has('jobs')) return null;
  const t = T(e.jobs),
    worker = e.queueWorker,
    S = [];
  const prod = serverStation(e, 'Producer');
  prod.checks.push(
    chk('info', 'Enqueues ids only', 'Producers enqueue ids, never full records.', 'jobs'),
    chk(
      'guard',
      'Only after commit',
      'Jobs are enqueued after the database transaction commits, never before.',
      'jobs',
    ),
  );
  S.push(prod);
  const backend = {
    redis: ['Redis', 'redis'],
    postgres: [nameOf(e.db), e.db],
    db: [nameOf(e.db), e.db],
    managed: [nameOf(e.jobs), e.jobs],
    temporal: ['Temporal Server', e.jobs],
  }[t.backend] || [nameOf(e.jobs), e.jobs];
  S.push({
    id: 'queue',
    kicker: 'Queue',
    label: backend[0],
    sub: nameOf(e.jobs),
    icon: backend[1],
    checks: [chk('info', 'Persisted, survives deploys', 'Queued jobs survive restarts and deploys.', 'jobs')],
  });
  S.push({
    id: 'worker',
    kicker: 'Execution',
    label: worker ? worker.name : nameOf(e.jobs),
    sub: worker ? nameOf(worker.fw) : t.backend === 'managed' ? 'managed runtime' : `inside ${e.host.name}`,
    icon: worker ? worker.fw : e.jobs,
    checks: [
      chk('guard', 'Idempotent', 'Each job can run more than once without duplicating effects.', 'jobs'),
      chk('info', 'Retry with exponential backoff', 'Failures retry with exponential backoff and jitter.', 'jobs'),
      chk(
        'err',
        'Exhausted → dead-letter',
        'Jobs that exhaust retries move to a visible, replayable dead-letter state.',
        'jobs',
        { code: 'DLQ' },
      ),
    ],
  });
  const fx = [];
  if (has('db')) fx.push(chk('info', 'Updates the database', 'Jobs write results to the database.', 'db'));
  if (has('email')) fx.push(chk('info', `Sends via ${nameOf(e.email)}`, 'Jobs send transactional email.', 'email'));
  if (has('storage'))
    fx.push(chk('info', `Processes files (${nameOf(e.storage)})`, 'Jobs process uploaded files.', 'storage'));
  if (fx.length)
    S.push({ id: 'effects', async: true, kicker: 'Effects', label: 'Result', sub: 'idempotent', checks: fx });
  return { id: 'jobs', stations: S };
}
function buildWebhookFlow(e, has) {
  if (!has('payments')) return null;
  const S = [];
  S.push({
    id: 'provider',
    kicker: 'Provider',
    label: nameOf(e.payments),
    sub: 'signed event',
    icon: e.payments,
    checks: [
      chk(
        'info',
        'Retries until it gets a 2xx',
        'The provider retries delivery until it receives a 2xx response.',
        'payments',
      ),
    ],
  });
  const ep = serverStation(e, 'Endpoint');
  ep.label = `${e.host.name} /webhooks`;
  ep.checks.push(
    chk(
      'info',
      'Reads the raw body',
      'The raw request body is used for signature verification before any parsing.',
      'payments',
    ),
    chk('guard', 'Signature verified', 'Requests with a missing or invalid signature are rejected.', 'payments', {
      code: '400',
    }),
  );
  S.push(ep);
  S.push({
    id: 'idempotency',
    kicker: 'Idempotency',
    label: nameOf(e.db),
    sub: 'processed event ids',
    icon: e.db,
    checks: [
      chk(
        'cache',
        'Repeated event → 200 with no effect',
        'Already processed event ids return 200 without side effects.',
        'payments',
        { hit: 'duplicate → 200' },
      ),
    ],
  });
  const proc = [chk('info', 'Writes the new state', 'The new subscription state is written in one transaction.', 'db')];
  if (has('jobs')) proc.push(chk('info', 'Slow work → queue', 'Slow follow-up work is enqueued.', 'jobs'));
  if (has('email')) proc.push(chk('info', 'Receipt by email', 'Receipts go out through the email module.', 'email'));
  S.push({ id: 'process', kicker: 'Processing', label: 'Subscription', sub: 'answers 2xx fast', checks: proc });
  return { id: 'webhook', stations: S };
}
function buildDeliveryFlow(e, has) {
  const S = [];
  S.push({
    id: 'commit',
    kicker: 'Local',
    label: 'Commit',
    sub: has('hooks') ? nameOf(e.hooks) : 'no hooks',
    icon: has('hooks') ? e.hooks : null,
    checks: has('hooks')
      ? [chk('guard', 'Lint on staged files', 'Pre-commit hooks lint staged files.', 'hooks', { code: 'blocked' })]
      : [],
  });
  S.push({
    id: 'review',
    kicker: 'Review',
    label: 'Pull request',
    sub: has('ci') ? nameOf(e.ci) : 'no CI',
    icon: has('ci') ? e.ci : null,
    checks: [],
  });
  if (has('ci')) {
    const checks = [];
    for (const eco of e.ecos) {
      if (has('lint:' + eco))
        checks.push(
          chk('guard', `Lint · ${e.ecoName(eco)}`, `${e.ecoName(eco)} lint and format checks run.`, 'lint:' + eco),
        );
      if (eco === 'ts' && has('ts'))
        checks.push(chk('guard', 'Types · TypeScript', 'TypeScript typecheck runs.', 'ts'));
      if (has('test:' + eco))
        checks.push(chk('guard', `Tests · ${e.ecoName(eco)}`, `${e.ecoName(eco)} tests run.`, 'test:' + eco));
    }
    if (has('e2e')) checks.push(chk('guard', `E2E · ${nameOf(e.e2e)}`, 'End-to-end smoke tests run headless.', 'e2e'));
    checks.push(chk('err', 'A failure blocks the merge', 'A failing job blocks the merge.', 'ci', { code: 'fail' }));
    S.push({
      id: 'ci',
      kicker: 'CI',
      label: nameOf(e.ci),
      sub: e.ciMode === 'parallel' ? 'parallel jobs' : 'single job',
      icon: e.ci,
      checks,
    });
  }
  S.push({ id: 'merge', kicker: 'Main branch', label: 'Merge', sub: 'main', checks: [] });
  if (has('deploy')) {
    const d = [
      chk(
        'info',
        'Secrets by name, at the provider',
        'Secrets live in the hosting provider and are referenced by name.',
        'deploy',
      ),
    ];
    if (T(e.errorTracking).releases)
      d.push(
        chk(
          'info',
          `${nameOf(e.errorTracking)} release`,
          `Each deployment creates a ${nameOf(e.errorTracking)} release so errors map to commits.`,
          'observability',
        ),
      );
    S.push({
      id: 'deploy',
      kicker: 'Deploy',
      label: nameOf(e.deploy),
      sub: 'no automatic deploy in the bootstrap',
      icon: e.deploy,
      checks: d,
    });
  } else if (e.deploy === 'undecided') {
    S.push({
      id: 'deploy',
      kicker: 'Deploy',
      label: 'To decide',
      sub: 'pending decision',
      checks: [
        chk(
          'guard',
          'Target not decided yet',
          'The deployment target is unresolved; no hosting is configured.',
          'gap:deploy',
        ),
      ],
    });
  }
  return { id: 'delivery', stations: S };
}
export function buildFlows(e, units) {
  const byId = new Map(units.map((u) => [u.id, u])),
    has = (id) => byId.has(id),
    unit = (id) => byId.get(id);
  const rails = buildRails(e, has);
  const flows = [buildRequestFlow, buildWriteFlow, buildAuthFlow, buildJobsFlow, buildWebhookFlow, buildDeliveryFlow]
    .map((f) => f(e, has, unit))
    .filter(Boolean);
  return flows.map((f) => ({ ...f, ...FLOW_META[f.id], rails }));
}
