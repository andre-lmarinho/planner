/* =========================================================================
   model/catalog — what each technology is, provides and requires
   Built from the legacy catalog (src/catalog/tech.js) plus the kinds added in stage 2.
   The rules that validate() hard-codes today (payments without a database, River
   without a worker, tenancy without organizations) live here as data.
   ========================================================================= */
import type { AppRole, Capability, Condition, Eco, PieceKind, TechSpec } from './types.ts';
// @ts-ignore legacy JS module without types
import { TECH } from '../catalog/tech.js';

export const MODEL_CATALOG_VERSION = '0.4.0';

type LegacyTech = { label: string; eco?: Eco; kinds?: string[]; docs?: string; managed?: boolean; needsDb?: boolean; worker?: boolean; backend?: string };
const LEGACY = TECH as Record<string, LegacyTech>;

/** Legacy catalog ids that become pieces, by kind. Ids not listed (ORMs, validators, loggers…) are settings of a piece. */
const LEGACY_SLOTS: Partial<Record<PieceKind, { ids: string[]; provides?: Capability[] }>> = {
  database: { ids: ['postgres', 'mysql', 'sqlite', 'mongodb'], provides: ['persistence'] },
  auth: {
    ids: ['better-auth', 'authjs', 'django-allauth', 'fastapi-users', 'authlib', 'goth', 'axum-login', 'laravel-fortify',
      'symfony-security', 'spring-security', 'aspnet-identity', 'devise', 'rodauth', 'clerk', 'workos', 'auth0', 'keycloak'],
    provides: ['auth.sessions'],
  },
  queue: {
    ids: ['bullmq', 'pg-boss', 'celery', 'rq', 'asynq', 'river', 'apalis', 'laravel-queue', 'symfony-messenger', 'jobrunr',
      'hangfire', 'sidekiq', 'solid-queue', 'temporal', 'inngest', 'trigger'],
    provides: ['jobs.background'],
  },
  storage: { ids: ['s3', 'gcs', 'vercel-blob', 'uploadthing'], provides: ['storage.files'] },
  email: { ids: ['resend', 'postmark', 'ses', 'smtp'], provides: ['email.transactional', 'email.auth-messages'] },
  payments: { ids: ['stripe', 'lemonsqueezy', 'paddle'], provides: ['payments'] },
  cache: { ids: ['redis'], provides: ['cache.read', 'cache.shared', 'ratelimit.shared', 'queue.backend'] },
  ci: { ids: ['github-actions', 'gitlab-ci'], provides: ['delivery.ci'] },
  hosting: { ids: ['vercel', 'cloudflare', 'fly', 'railway', 'render', 'docker', 'kubernetes'], provides: ['hosting'] },
  tooling: {
    ids: ['pnpm', 'npm', 'yarn', 'bun', 'uv', 'poetry', 'go-modules', 'cargo', 'composer', 'gradle', 'maven', 'dotnet-cli', 'bundler', 'pub',
      'typescript', 'turborepo', 'nx', 'moon', 'task', 'husky', 'lefthook', 'pre-commit',
      'biome', 'eslint', 'oxlint', 'ruff', 'golangci-lint', 'clippy', 'phpstan', 'psalm', 'spotless', 'dotnet-format', 'rubocop', 'dart-analyze'],
  },
};
const TEST_TOOLS = ['vitest', 'jest', 'node-test', 'pytest', 'go-test', 'cargo-test', 'nextest', 'pest', 'phpunit', 'junit', 'xunit', 'nunit', 'rspec', 'minitest', 'flutter-test'];
const E2E_TOOLS = ['playwright', 'cypress'];

/** Technologies added with the stage 2 model (not in the legacy form). */
const MODEL_TECH: Record<string, TechSpec> = {
  'http-cache': { kind: 'cache', label: 'CDN / HTTP cache', provides: ['cache.read', 'cache.edge'] },
  sentry: { kind: 'observability', label: 'Sentry', icon: 'sentry', provides: ['observability.errors'], docs: 'https://docs.sentry.io' },
  opentelemetry: { kind: 'observability', label: 'OpenTelemetry', icon: 'opentelemetry', provides: ['observability.errors', 'observability.tracing'], docs: 'https://opentelemetry.io/docs/' },
  supabase: { kind: 'platform', label: 'Supabase', icon: 'supabase', docs: 'https://supabase.com/docs' },
  'supabase-auth': { kind: 'auth', label: 'Supabase Auth', icon: 'supabase', provides: ['auth.sessions', 'auth.oauth', 'auth.magic-link', 'email.auth-messages'], docs: 'https://supabase.com/docs/guides/auth' },
  'supabase-realtime': { kind: 'realtime', label: 'Supabase Realtime', icon: 'supabase', provides: ['realtime.broadcast', 'realtime.db-changes'], docs: 'https://supabase.com/docs/guides/realtime' },
  'supabase-storage': { kind: 'storage', label: 'Supabase Storage', icon: 'supabase', provides: ['storage.files'], docs: 'https://supabase.com/docs/guides/storage' },
  firebase: { kind: 'platform', label: 'Firebase', icon: 'firebase', docs: 'https://firebase.google.com/docs' },
  'firebase-auth': { kind: 'auth', label: 'Firebase Authentication', icon: 'firebase', provides: ['auth.sessions', 'auth.oauth', 'auth.magic-link', 'email.auth-messages'] },
  firestore: { kind: 'database', label: 'Cloud Firestore', icon: 'firebase', provides: ['persistence', 'realtime.db-changes'] },
  pusher: { kind: 'realtime', label: 'Pusher Channels', icon: 'pusher', provides: ['realtime.broadcast'], docs: 'https://pusher.com/docs/channels/' },
  ably: { kind: 'realtime', label: 'Ably', provides: ['realtime.broadcast'], docs: 'https://ably.com/docs' },
  socketio: { kind: 'realtime', label: 'Socket.IO', icon: 'socketdotio', provides: ['realtime.broadcast'], docs: 'https://socket.io/docs/' },
  kafka: { kind: 'queue', label: 'Apache Kafka', icon: 'apachekafka', provides: ['jobs.background', 'events.stream'], docs: 'https://kafka.apache.org/documentation/' },
  meilisearch: { kind: 'search', label: 'Meilisearch', icon: 'meilisearch', provides: ['search.full-text'], docs: 'https://www.meilisearch.com/docs' },
  typesense: { kind: 'search', label: 'Typesense', provides: ['search.full-text'], docs: 'https://typesense.org/docs/' },
  opensearch: { kind: 'search', label: 'OpenSearch', icon: 'opensearch', provides: ['search.full-text'], docs: 'https://opensearch.org/docs/' },
  'postgres-fts': { kind: 'search', label: 'Postgres full-text search', icon: 'postgresql', provides: ['search.full-text'], requires: [{ piece: { tech: 'postgres' } }] },
  clickhouse: { kind: 'analytics-db', label: 'ClickHouse', icon: 'clickhouse', provides: ['analytics.olap'], docs: 'https://clickhouse.com/docs' },
  bigquery: { kind: 'analytics-db', label: 'BigQuery', icon: 'googlebigquery', provides: ['analytics.olap'], docs: 'https://cloud.google.com/bigquery/docs' },
  duckdb: { kind: 'analytics-db', label: 'DuckDB', icon: 'duckdb', provides: ['analytics.olap'], docs: 'https://duckdb.org/docs/' },
};

/** Requirements that come with a capability, whoever provides it (a custom piece included). */
export const CAPABILITY_REQUIRES: Record<Capability, Condition[]> = {
  payments: [{ capability: 'persistence', reason: 'webhook event log' }],
  'tenancy.isolation': [{ capability: 'authz.organizations', reason: 'tenants are organizations' }],
  'auth.magic-link': [{ capability: 'email.auth-messages', reason: 'sends the sign-in link' }],
  'jobs.background': [{ connection: 'consumes', direction: 'in', reason: 'something has to run the jobs' }],
  'realtime.broadcast': [{ connection: 'subscribes', direction: 'in', reason: 'clients receive the messages' }],
  'realtime.db-changes': [{ connection: 'subscribes', direction: 'in', reason: 'clients receive the changes' }],
};

/** Capabilities an app piece provides by role, unless the piece overrides `provides`. */
export const APP_ROLE_PROVIDES: Record<AppRole, Capability[]> = {
  web: ['app.web'],
  site: ['site.public'],
  api: ['api.public'],
  worker: ['app.worker'],
  mobile: ['app.mobile'],
};

function legacySpec(id: string): TechSpec | null {
  const t = LEGACY[id];
  if (!t) return null;
  const base = { label: t.label, ...(t.eco ? { eco: t.eco } : {}), ...(t.docs ? { docs: t.docs } : {}) };
  if (t.kinds) return { kind: 'app', ...base };
  if (TEST_TOOLS.includes(id)) return { kind: 'tooling', ...base, provides: ['quality.tests'] };
  if (E2E_TOOLS.includes(id)) return { kind: 'tooling', ...base, provides: ['quality.e2e'] };
  for (const [kind, slot] of Object.entries(LEGACY_SLOTS) as [PieceKind, { ids: string[]; provides?: Capability[] }][]) {
    if (!slot.ids.includes(id)) continue;
    const provides = [...(slot.provides || [])];
    const requires: Condition[] = [];
    if (kind === 'auth' && t.managed) provides.push('email.auth-messages');
    if (kind === 'auth' && t.needsDb) requires.push({ capability: 'persistence', reason: 'stores users and sessions' });
    if (kind === 'queue' && t.worker) requires.push({ connection: 'consumes', direction: 'in', peer: { kind: 'app', role: 'worker', ...(t.eco ? { eco: t.eco } : {}) }, reason: 'a worker app consumes the queue' });
    if (kind === 'queue' && t.backend === 'redis') requires.push({ capability: 'queue.backend', reason: 'the queue lives in Redis' });
    if (kind === 'queue' && t.backend === 'postgres') requires.push({ piece: { tech: 'postgres' }, reason: 'the queue lives in Postgres' });
    if (kind === 'queue' && t.backend === 'db') requires.push({ capability: 'persistence', reason: 'jobs are stored in the database' });
    return { kind, ...base, provides, ...(requires.length ? { requires } : {}) };
  }
  return null;
}

/** Technologies of a kind, for proposing a piece: the model's own and the legacy ones that become pieces. */
export function techsForKind(kind: PieceKind): { id: string; label: string }[] {
  const ids = [...Object.keys(MODEL_TECH).filter((id) => MODEL_TECH[id]!.kind === kind), ...(LEGACY_SLOTS[kind]?.ids || []).filter((id) => LEGACY[id])];
  return [...new Set(ids)].map((id) => ({ id, label: techSpec(id)!.label })).sort((a, b) => a.label.localeCompare(b.label));
}

/** The catalog entry for a technology id, or null when it is a setting (ORM, validator…) or unknown. */
export function techSpec(id: string): TechSpec | null {
  return MODEL_TECH[id] || legacySpec(id);
}

export const isKnownTech = (id: string) => id === 'custom' || techSpec(id) !== null;

/** Business requirements offered as shortcuts, converted from the legacy list (src/catalog/requirements.js). */
export const CATALOG_REQUIREMENTS: Record<string, { text: string; needs: Capability[]; acceptance: string }> = {
  auth: { text: 'Users can sign up and sign in', needs: ['auth.sessions'], acceptance: 'Sign-up, sign-in and sign-out work, and a protected page redirects anonymous visitors to sign-in.' },
  social: { text: 'Sign in with Google or GitHub', needs: ['auth.oauth'], acceptance: 'A user can sign in with a Google or GitHub account and lands signed in.' },
  roles: { text: 'Roles and permissions', needs: ['authz.roles'], acceptance: 'An action outside a user\'s role is refused on the server, not only hidden in the interface.' },
  teams: { text: 'Teams and organizations (multi-tenant)', needs: ['authz.organizations', 'tenancy.isolation'], acceptance: 'A member of one organization cannot read or change another organization\'s data through any endpoint.' },
  persist: { text: 'Data persists between sessions', needs: ['persistence'], acceptance: 'Data saved by a user is the same after a reload and on another device.' },
  performance: { text: 'Fast reads under load', needs: ['cache.read'], acceptance: 'Repeated reads of the same data are served from a cache, and a write invalidates what it changed.' },
  uploads: { text: 'Users upload files', needs: ['storage.files'], acceptance: 'A user uploads a file and downloads the same file later; the server never streams it through its own memory.' },
  background: { text: 'Background processing', needs: ['jobs.background'], acceptance: 'A slow task runs outside the request, is retried on failure and its result is visible when it ends.' },
  email: { text: 'Transactional email', needs: ['email.transactional'], acceptance: 'A transactional email is sent from a real provider in production and captured locally in development.' },
  payments: { text: 'Billing and subscriptions', needs: ['payments'], acceptance: 'A test payment changes the subscription state through a verified webhook, and replaying the webhook changes nothing.' },
  marketing: { text: 'Public marketing site with SEO', needs: ['site.public'], acceptance: 'Public pages are rendered on the server or at build time and have titles, descriptions and a sitemap.' },
  partners: { text: 'Partners consume an API', needs: ['api.public'], acceptance: 'The API has a published contract and rejects calls without valid credentials.' },
  mobile: { text: 'Mobile app', needs: ['app.mobile'], acceptance: 'The mobile app builds for iOS and Android and signs in against the same backend.' },
  observability: { text: 'Know when something breaks in production', needs: ['observability.errors'], acceptance: 'An unhandled error in production reaches the error tracker with the release and request context.' },
  delivery: { text: 'Frequent, safe releases', needs: ['delivery.ci', 'quality.tests'], acceptance: 'Every pull request runs lint, type checks and tests before it can be merged.' },
};

/** Kinds that are infrastructure for the others: never "unjustified" or "candidate to leave" on their own. */
export const INFRA_KINDS: readonly PieceKind[] = ['app', 'platform', 'tooling', 'ci', 'hosting'];
/** Kinds that do not need a connection to make sense on the map. */
export const UNCONNECTED_KINDS: readonly PieceKind[] = ['platform', 'tooling', 'ci'];
