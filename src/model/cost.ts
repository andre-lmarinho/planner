/* =========================================================================
   model/cost — what bringing a piece costs the team to keep, besides money
   Environment variables (names only), who runs it, and what it adds to
   maintain. No prices, hours or complexity scores. What the catalog does not
   know is reported as unknown, never as zero.
   Variable names are the ones the generated prompt puts in `.env.example`:
   the vendor's name when its docs prescribe one (Ably, Inngest, Trigger.dev,
   Resend, Postmark, OpenTelemetry, Firebase), else the catalog's convention.
   ========================================================================= */
import type { ArchitectureDocument, Piece } from './types.ts';
import { pieceLabel } from './engine.ts';
// @ts-ignore legacy JS module without types
import { TECH } from '../catalog/tech.js';

/** managed: the vendor runs it. self-hosted: the team runs it. either: offered both ways. in-app: runs inside an application. */
export type Run = 'managed' | 'self-hosted' | 'either' | 'in-app';
interface TechCost { run: Run; env?: string[]; upkeep?: string[] }

const JOBS = ['a worker process to run and monitor', 'failed and retried jobs'];
const DB_JOBS = ['failed and retried jobs', 'the jobs tables in the database'];
const INDEX_SYNC = 'keeping the index in sync with the source data';
const DOMAIN = 'the sending domain DNS records (SPF, DKIM)';
const AUTH_LIB = ['the user and session tables', 'rotating the session secret'];
const AUTH_SAAS = ['allowed redirect URLs and settings in the vendor dashboard'];

const COST: Record<string, TechCost> = {
  postgres: { run: 'either', env: ['DATABASE_URL'], upkeep: ['migrations', 'backups'] },
  mysql: { run: 'either', env: ['DATABASE_URL'], upkeep: ['migrations', 'backups'] },
  sqlite: { run: 'in-app', env: ['DATABASE_URL'], upkeep: ['migrations', 'backups of the database file'] },
  mongodb: { run: 'either', env: ['MONGODB_URI'], upkeep: ['indexes', 'backups'] },
  firestore: { run: 'managed', env: ['GOOGLE_APPLICATION_CREDENTIALS'], upkeep: ['security rules', 'composite indexes'] },
  bigquery: { run: 'managed', env: ['GOOGLE_APPLICATION_CREDENTIALS'], upkeep: ['dataset and table schemas', 'the jobs that load data into it'] },
  clickhouse: { run: 'either', env: ['CLICKHOUSE_HOST', 'CLICKHOUSE_USER', 'CLICKHOUSE_PASSWORD'], upkeep: ['table schemas', 'the jobs that load data into it'] },
  duckdb: { run: 'in-app', env: [], upkeep: ['the database file', 'the jobs that load data into it'] },
  redis: { run: 'either', upkeep: ['memory limits and the eviction policy'] },
  'http-cache': { run: 'either', env: [], upkeep: ['cache rules and invalidation'] },
  bullmq: { run: 'in-app', env: [], upkeep: JOBS }, 'pg-boss': { run: 'in-app', env: [], upkeep: JOBS },
  celery: { run: 'in-app', env: [], upkeep: JOBS }, rq: { run: 'in-app', env: [], upkeep: JOBS },
  asynq: { run: 'in-app', env: [], upkeep: JOBS }, river: { run: 'in-app', env: [], upkeep: JOBS },
  apalis: { run: 'in-app', env: [], upkeep: JOBS }, 'laravel-queue': { run: 'in-app', env: [], upkeep: JOBS },
  'symfony-messenger': { run: 'in-app', env: [], upkeep: JOBS }, sidekiq: { run: 'in-app', env: [], upkeep: JOBS },
  'solid-queue': { run: 'in-app', env: [], upkeep: JOBS },
  jobrunr: { run: 'in-app', env: [], upkeep: DB_JOBS }, hangfire: { run: 'in-app', env: [], upkeep: DB_JOBS },
  kafka: { run: 'either', env: ['KAFKA_BROKERS'], upkeep: ['topics and partitions', 'consumer groups and their lag'] },
  inngest: { run: 'managed', upkeep: ['the endpoint Inngest calls to run functions', 'failed runs'] },
  trigger: { run: 'either', upkeep: ['deploying tasks', 'failed runs'] },
  temporal: { run: 'either', upkeep: ['workers to run', 'workflow versioning'] },
  pusher: { run: 'managed', env: ['PUSHER_APP_ID', 'PUSHER_KEY', 'PUSHER_SECRET', 'PUSHER_CLUSTER'], upkeep: ['the channel authorization endpoint'] },
  ably: { run: 'managed', env: ['ABLY_API_KEY'], upkeep: ['the token authentication endpoint'] },
  socketio: { run: 'self-hosted', env: [], upkeep: ['a long-lived server to run', 'an adapter to scale across instances'] },
  'supabase-realtime': { run: 'managed', upkeep: ['channel and table authorization (RLS)'] },
  meilisearch: { run: 'either', env: ['MEILISEARCH_HOST', 'MEILISEARCH_API_KEY'], upkeep: ['index settings', INDEX_SYNC] },
  typesense: { run: 'either', env: ['TYPESENSE_HOST', 'TYPESENSE_API_KEY'], upkeep: ['collection schemas', INDEX_SYNC] },
  opensearch: { run: 'either', env: ['OPENSEARCH_URL'], upkeep: ['index mappings', INDEX_SYNC, 'cluster sizing'] },
  'postgres-fts': { run: 'in-app', env: [], upkeep: ['search indexes in the migrations'] },
  s3: { run: 'either', upkeep: ['bucket permissions and CORS'] },
  gcs: { run: 'managed', upkeep: ['bucket permissions and CORS'] },
  'vercel-blob': { run: 'managed', upkeep: ['access rules for stored files'] },
  uploadthing: { run: 'managed', upkeep: ['the upload route and its file rules'] },
  'supabase-storage': { run: 'managed', upkeep: ['storage policies'] },
  clerk: { run: 'managed', upkeep: AUTH_SAAS }, workos: { run: 'managed', upkeep: AUTH_SAAS }, auth0: { run: 'managed', upkeep: AUTH_SAAS },
  keycloak: { run: 'self-hosted', upkeep: ['an identity server to run and upgrade', 'realm and client settings'] },
  'supabase-auth': { run: 'managed', upkeep: AUTH_SAAS },
  'firebase-auth': { run: 'managed', env: ['GOOGLE_APPLICATION_CREDENTIALS'], upkeep: AUTH_SAAS },
  'better-auth': { run: 'in-app', upkeep: AUTH_LIB }, authjs: { run: 'in-app', upkeep: AUTH_LIB },
  'django-allauth': { run: 'in-app', upkeep: AUTH_LIB }, 'fastapi-users': { run: 'in-app', upkeep: AUTH_LIB },
  authlib: { run: 'in-app', upkeep: AUTH_LIB }, goth: { run: 'in-app', upkeep: AUTH_LIB }, 'axum-login': { run: 'in-app', upkeep: AUTH_LIB },
  'laravel-fortify': { run: 'in-app', upkeep: AUTH_LIB }, 'symfony-security': { run: 'in-app', upkeep: AUTH_LIB },
  'spring-security': { run: 'in-app', upkeep: AUTH_LIB }, 'aspnet-identity': { run: 'in-app', upkeep: AUTH_LIB },
  devise: { run: 'in-app', upkeep: AUTH_LIB }, rodauth: { run: 'in-app', upkeep: AUTH_LIB },
  resend: { run: 'managed', upkeep: [DOMAIN] }, postmark: { run: 'managed', upkeep: [DOMAIN] }, ses: { run: 'managed', upkeep: [DOMAIN, 'bounce and complaint handling'] },
  smtp: { run: 'either', upkeep: [DOMAIN] },
  stripe: { run: 'managed', upkeep: ['the webhook endpoint and the events it handles', 'products and prices in the dashboard'] },
  paddle: { run: 'managed', upkeep: ['the webhook endpoint and the events it handles', 'products and prices in the dashboard'] },
  lemonsqueezy: { run: 'managed', upkeep: ['the webhook endpoint and the events it handles', 'products and prices in the dashboard'] },
  sentry: { run: 'managed', upkeep: ['release and source map uploads', 'alert rules'] },
  opentelemetry: { run: 'either', upkeep: ['a collector or backend that receives the traces'] },
};
const LEGACY = TECH as Record<string, { env?: string[] }>;

/** What one piece costs to keep: null fields are not in the catalog. */
export interface PieceCost { piece: string; run: Run | null; env: string[] | null; upkeep: string[] | null }

export function pieceCost(p: Piece): PieceCost {
  if (p.kind === 'app') return { piece: p.id, run: 'self-hosted', env: [], upkeep: [`a ${p.app?.role || 'new'} application to deploy and monitor`] };
  const c = p.tech === 'custom' ? undefined : COST[p.tech];
  const env = c?.env ?? (p.tech !== 'custom' ? LEGACY[p.tech]?.env : undefined) ?? null;
  return { piece: p.id, run: c?.run ?? null, env, upkeep: c?.upkeep ?? null };
}

export interface DecisionCost {
  pieces: PieceCost[];
  /** Variables the decision adds: not already used by a piece that stays. */
  newEnv: string[];
  /** Pieces whose variables, runner or upkeep the catalog does not know. */
  unknown: { env: string[]; run: string[]; upkeep: string[] };
}

/** The cost of a decision's pieces, together. */
export function decisionCost(doc: ArchitectureDocument, pieceIds: string[], active: (id: string) => boolean): DecisionCost {
  const subject = new Set(pieceIds);
  const pieces = pieceIds.map((id) => doc.pieces.find((p) => p.id === id)).filter((p): p is Piece => !!p).map(pieceCost);
  const kept = new Set(doc.pieces.filter((p) => !subject.has(p.id) && active(p.id)).flatMap((p) => pieceCost(p).env || []));
  const newEnv = [...new Set(pieces.flatMap((c) => c.env || []))].filter((v) => !kept.has(v)).sort();
  const name = (id: string) => { const p = doc.pieces.find((x) => x.id === id); return p ? pieceLabel(p) : id; };
  return {
    pieces, newEnv,
    unknown: { env: pieces.filter((c) => !c.env).map((c) => name(c.piece)), run: pieces.filter((c) => !c.run).map((c) => name(c.piece)), upkeep: pieces.filter((c) => !c.upkeep).map((c) => name(c.piece)) },
  };
}
