/** The words an architecture is written in. The arrays are what a document may hold; the types follow them. */

export const ECOS = ['ts', 'python', 'go', 'rust', 'php', 'jvm', 'dotnet', 'ruby', 'dart', 'other'] as const;
export type Eco = (typeof ECOS)[number];

export const APP_ROLES = ['web', 'site', 'api', 'worker', 'mobile'] as const;
export type AppRole = (typeof APP_ROLES)[number];

export const PIECE_KINDS = [
  'app',
  'platform',
  'database',
  'analytics-db',
  'cache',
  'queue',
  'realtime',
  'auth',
  'storage',
  'search',
  'email',
  'payments',
  'external',
  'observability',
  'ci',
  'hosting',
  'tooling',
] as const;
export type PieceKind = (typeof PIECE_KINDS)[number];

export const KIND_LABEL: Record<PieceKind, string> = {
  app: 'Application',
  platform: 'Platform',
  database: 'Database',
  'analytics-db': 'Analytics database',
  cache: 'Cache',
  queue: 'Queue / jobs',
  realtime: 'Real time',
  auth: 'Identity',
  storage: 'Storage',
  search: 'Search',
  email: 'Email',
  payments: 'Payments',
  external: 'External service',
  observability: 'Observability',
  ci: 'CI',
  hosting: 'Hosting',
  tooling: 'Tooling',
};

export const STATUSES = ['existing', 'proposed', 'removing'] as const;
export type Status = (typeof STATUSES)[number];

export const CONNECTION_KINDS = [
  'calls',
  'reads',
  'writes',
  'reads-writes',
  'subscribes',
  'publishes',
  'consumes',
  'authenticates',
  'proxies',
  'deploys',
] as const;
export type ConnectionKind = (typeof CONNECTION_KINDS)[number];

/** Which side of an application that runs on both (Next.js). */
export const SIDES = ['client', 'server'] as const;
export type Side = (typeof SIDES)[number];

/** Most important first. */
export const PRIORITIES = ['must', 'should', 'could'] as const;
export type Priority = (typeof PRIORITIES)[number];
export const byPriority = (a: { priority: Priority }, b: { priority: Priority }): number =>
  PRIORITIES.indexOf(a.priority) - PRIORITIES.indexOf(b.priority);

export const OUTCOMES = ['pending', 'adopt', 'defer', 'reject'] as const;
export type Outcome = (typeof OUTCOMES)[number];

export type Capability = string;

/** Something a technology or a capability needs from the rest of the system. */
export type Condition =
  | { capability: Capability; reason?: string }
  | { tech: string; reason?: string }
  /** Another piece connects to this one. */
  | { connection: ConnectionKind; peer?: { kind?: PieceKind; role?: AppRole; eco?: Eco }; reason?: string };
