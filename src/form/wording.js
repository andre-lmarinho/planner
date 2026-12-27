/* What each strategy the user can choose means, in every place that talks about it: `name` in the selections of the
   prompt, `short` on the map, `summary` in the prompt's overview, `act` as an instruction, and the flow's own lines. */

export const METHODS = {
  password: { text: 'email and password', short: 'password', screen: 'Email + password' },
  magic: { text: 'magic link', short: 'magic link', screen: 'Magic link' },
  oauth: { text: 'OAuth (Google and GitHub)', short: 'OAuth', screen: 'Google / GitHub' },
  passkey: { text: 'passkeys (WebAuthn)', short: 'passkey', screen: 'Passkey' },
};
/** The variables a sign-in with Google or GitHub needs when the app itself runs it. */
export const OAUTH_ENV = ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GITHUB_CLIENT_ID', 'GITHUB_CLIENT_SECRET'];

/** `steps`: label, detail and the scope each one belongs to. */
export const SESSIONS = {
  'db-session': {
    summary: 'database-backed, revocable, httpOnly cookie',
    act: 'Use database-backed sessions in an httpOnly, Secure, SameSite=Lax cookie so any session can be revoked immediately.',
    title: 'Database session',
    steps: [
      ['Session stored in the database', 'The session row is stored in the database.', 'db'],
      ['Cookie httpOnly · Secure · Lax', 'The session id travels in an httpOnly, Secure, SameSite=Lax cookie.', 'auth'],
    ],
    signOut: ['Deletes the session: revoked at once', 'Signing out deletes the session row, revoking it immediately.'],
  },
  jwt: {
    summary: 'short-lived JWT access tokens with rotating refresh tokens',
    act: 'Use short-lived signed access tokens (≤ 15 min) with rotating refresh tokens in httpOnly cookies; never store tokens in localStorage.',
    title: 'JWT',
    steps: [
      ['Access token ≤ 15 min', 'Access tokens are short-lived.', 'auth'],
      ['Rotating refresh in a cookie', 'Refresh tokens rotate on use and live in httpOnly cookies.', 'auth'],
    ],
    signOut: [
      'Revokes the refresh; access expires',
      'Signing out revokes the refresh token; the access token expires on its own.',
    ],
  },
  managed: {
    summary: 'managed by the provider',
    act: 'Session lifecycle is handled by the provider; only verify it on the server.',
    title: 'Provider session',
    steps: [
      ['Issued by the provider', 'The provider issues and rotates the session.', 'auth'],
      ['The server only verifies', 'The server only verifies the session token.', 'auth'],
    ],
    signOut: ['Revoked at the provider', 'Sign-out and revocation happen at the provider.'],
  },
};

/** `host`: the name of the main server, as inline code. */
export const BOUNDARIES = {
  server: {
    summary: () => 'on the server in every protected page/route',
    short: 'per-route check',
    act: () =>
      'Check the session explicitly in every protected page and route handler on the server, never only in layouts.',
  },
  middleware: {
    summary: () => 'by middleware as a fast path and re-checked on the server',
    short: 'middleware + recheck',
    act: () =>
      'Add middleware redirects for unauthenticated users as a fast path, and re-check the session on the server wherever data is read; middleware is not the security boundary.',
  },
  'api-guard': {
    summary: (host) => `by an API guard in ${host}`,
    short: 'API guard',
    act: (host) =>
      `Protect ${host} routes with an auth guard/middleware; the web app forwards the session cookie or token and never trusts client-side checks.`,
  },
};

export const AUTHZ = {
  ownership: {
    name: 'Ownership checks',
    short: 'Resource owner',
    act: 'Add one ownership helper used by server modules; every query on user-owned data filters by owner id.',
  },
  rbac: {
    name: 'Role-based access control',
    short: 'RBAC',
    act: 'Add a role on the user and one central policy module (`can(user, action)`); handlers never compare role strings themselves.',
  },
  org: {
    name: 'Organizations with roles',
    short: 'Organizations + roles',
    act: 'Model organizations, memberships and roles; each request resolves an active organization and checks membership before any data access.',
  },
};

export const TENANCY = {
  'tenant-column': {
    name: 'Shared schema with tenant id',
    short: 'Shared tenantId',
    act: 'Add a tenant id to every tenant-owned table and enforce it in one data-access helper; queries without a tenant filter are not allowed.',
  },
  rls: {
    name: 'Postgres row-level security',
    short: 'Postgres RLS',
    act: 'Enable Postgres row-level security on tenant-owned tables and set the current tenant per transaction from the resolved organization.',
  },
  schema: {
    name: 'Schema per tenant',
    short: 'Schema per tenant',
    act: 'Create one schema per tenant and resolve the schema per request; migrations run for every tenant schema.',
  },
};

export const RENDERING = {
  hybrid: {
    short: 'Hybrid',
    summary: 'hybrid static + revalidation',
    act: 'Render public pages statically with time-based revalidation; render authenticated pages dynamically.',
  },
  ssr: {
    short: 'SSR',
    summary: 'server-rendered per request',
    act: 'Render pages on the server per request; never cache personalized HTML.',
  },
  spa: {
    short: 'SPA',
    summary: 'client-rendered SPA',
    act: 'Serve the web app as a static SPA; all data comes from the server contract.',
  },
};

export const INVALIDATION = {
  ttl: {
    short: 'TTL',
    summary: 'by TTL',
    by: 'by TTL',
    act: 'Invalidate by TTL only; document the default TTL per kind of data.',
    step: ['Entries expire by TTL', 'Cached entries expire by TTL; reads may be stale until then.'],
  },
  tags: {
    short: 'tags',
    summary: 'by tags in the mutating module',
    by: 'by tags',
    act: 'Tag cached entries and invalidate those tags in the same server module that performs the mutation.',
    step: [
      'Invalidates the mutation tags',
      'The mutating module invalidates the cache tags it affected, right after commit.',
    ],
  },
  events: {
    short: 'events',
    summary: 'by invalidation events after writes',
    by: 'by events',
    act: 'Publish an invalidation event after each successful write; subscribers drop the affected keys.',
    step: [
      'Publishes an invalidation event',
      'An invalidation event is published after commit; subscribers drop affected keys.',
    ],
  },
};

export const RATE_LIMIT = {
  redis: {
    name: 'Redis rate limiter',
    short: 'Redis · sliding window',
    store: 'Redis',
    summary: 'Redis sliding window shared by all instances',
    act: 'Add a sliding-window rate limiter backed by the shared Redis client.',
  },
  memory: {
    name: 'In-memory rate limiter',
    short: 'memory · per instance',
    store: 'memory',
    summary: 'in-memory per instance',
    act: 'Add an in-memory rate limiter and document that limits are per instance.',
  },
};
