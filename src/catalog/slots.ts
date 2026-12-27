import type { Capability, PieceKind } from './vocabulary.ts';

/**
 * The questions of the form answered with a technology. A slot with a kind becomes a piece of the architecture that
 * provides its capabilities, whether the answer is in the catalog or was typed by the user; one without a kind is a
 * setting of the application that uses it.
 */
export const SLOTS = {
  pm: { kind: 'tooling' },
  mono: { kind: 'tooling' },
  db: { kind: 'database', provides: ['persistence'] },
  orm: {},
  apiLayer: {},
  auth: { kind: 'auth', provides: ['auth.sessions'] },
  jobs: { kind: 'queue', provides: ['jobs.background'] },
  storage: { kind: 'storage', provides: ['storage.files'] },
  email: { kind: 'email', provides: ['email.transactional', 'email.auth-messages'] },
  payments: { kind: 'payments', provides: ['payments'] },
  serverCache: { kind: 'cache', provides: ['cache.read', 'cache.shared'] },
  clientCache: {},
  validation: {},
  logging: {},
  errorTracking: { kind: 'observability', provides: ['observability.errors'] },
  tracing: { kind: 'observability', provides: ['observability.errors', 'observability.tracing'] },
  lint: { kind: 'tooling' },
  test: { kind: 'tooling', provides: ['quality.tests'] },
  hooks: { kind: 'tooling' },
  e2e: { kind: 'tooling', provides: ['quality.e2e'] },
  ci: { kind: 'ci', provides: ['delivery.ci'] },
  deploy: { kind: 'hosting', provides: ['hosting'] },
} satisfies Record<string, { kind?: PieceKind; provides?: Capability[] }>;
export type Slot = keyof typeof SLOTS;
