import { APP_ROLE_PROVIDES } from '../catalog/capabilities.ts';
import { requirementById } from '../catalog/requirements.ts';
import { SLOTS, type Slot } from '../catalog/slots.ts';
import { pieceTech } from '../catalog/tech.ts';
import type { AppRole, Capability, ConnectionKind, Eco, PieceKind, Priority } from '../catalog/vocabulary.ts';
import { unique } from '../shared/data.ts';
import { slug } from '../shared/text.ts';
import { pieceById, pieceLabel } from '../model/document.ts';
import { DEFAULT_CONNECTION } from '../model/edit.ts';
import type { ArchitectureDocument, Connection, Decision, Piece, Requirement } from '../model/types.ts';
import { chosen, isCustom } from './answers.js';

type CustomAnswer = { custom: true; name: string; docs: string };
type Answer = string | CustomAnswer | null;
type App = { id: string; name: string; kind: AppRole; eco: Eco; fw: Answer; customEco?: string; path: string };
interface FreeRequirement {
  id: string;
  text: string;
  priority?: Priority;
  acceptance?: string;
  pieces?: string[];
}

/** The piece ids of the form's answers. An application with one of these names gets another id. */
export const PIECE_ID = {
  db: 'database',
  serverCache: 'cache',
  cdn: 'cdn',
  auth: 'auth',
  jobs: 'jobs',
  storage: 'storage',
  email: 'email',
  payments: 'payments',
  errorTracking: 'error-tracking',
  tracing: 'tracing',
  ci: 'ci',
  deploy: 'hosting',
  mono: 'monorepo',
  tsStrict: 'typescript',
  hooks: 'git-hooks',
  e2e: 'e2e',
} as const;
/** The answers that are policies of the system rather than pieces of it, besides how the work is cut into PRs. */
const POLICIES = [
  'repoType',
  'layout',
  'rendering',
  'cdn',
  'invalidation',
  'authSession',
  'authBoundary',
  'authz',
  'tenancy',
  'env',
  'errors',
  'rateLimit',
  'ciMode',
];

/** A free requirement of the form keeps its id in the document, apart from the ids of the catalog's. */
export const freeRequirementId = (id: string): string => `free-${id}`;

/** The configuration names a piece by its id, and an application by its own (`app:a1`): the name a piece takes its id from can change. */
const appRef = (id: string): string => `app:${id}`;

/** What the form's answers add up to as an architecture. */
export interface FormDocument {
  doc: ArchitectureDocument;
  /** The scope of the plan each piece comes from. */
  scopeOf: Map<string, string>;
  /** The reasons recorded to keep a piece the rules question. */
  kept: Decision[];
  /** From a piece of the document to how the configuration names it, and back. */
  refOf(pieceId: string): string;
  pieceOf(ref: string): string;
}

/**
 * The document of a configuration, from its effective view. Every answer is a piece already decided. In an
 * existing repository the scopes not marked as present are proposed, each with its adopted decision. One main server
 * talks to the data and the integrations.
 */
export function documentFromForm(e: Record<string, any>): FormDocument {
  const pieces: Piece[] = [],
    connections: Connection[] = [],
    decisions: Decision[] = [];
  const scopeOf = new Map<string, string>();
  const taken = new Set<string>(Object.values(PIECE_ID));
  const reserve = (id: string) => {
    let x = id;
    while (taken.has(x)) x += '-app';
    taken.add(x);
    return x;
  };

  const custom = (answer: CustomAnswer) => ({ name: answer.name, ...(answer.docs ? { docs: answer.docs } : {}) });
  /** An answer as the setting of an application or a strategy: its id or, for a solution the user named, its name. */
  const setting = (answer: Answer) =>
    !chosen(answer) ? {} : typeof answer === 'string' ? answer : answer!.name || 'custom';
  const settings = (answers: Record<string, Answer>) =>
    Object.fromEntries(
      Object.entries(answers)
        .filter(([, v]) => chosen(v))
        .map(([k, v]) => [k, setting(v) as string]),
    );
  const via = (answer: Answer) => (chosen(answer) ? { via: setting(answer) as string } : {});

  const add = (scope: string, p: Omit<Piece, 'status'> & { status?: Piece['status'] }) => {
    pieces.push({ status: 'existing', ...p });
    scopeOf.set(p.id, scope);
    return p.id;
  };
  const connect = (from: string | null, to: string, kind: ConnectionKind, extra: Partial<Connection> = {}) => {
    if (from) connections.push({ id: `${from}-${kind}-${to}`, from, to, kind, status: 'existing', ...extra });
  };
  /** The piece an answer becomes, when it brings something. `extra` capabilities come from other answers. */
  const addAnswer = (
    scope: string,
    id: string,
    slot: Slot,
    answer: Answer,
    extra: Capability[] = [],
  ): string | null => {
    if (!chosen(answer)) return null;
    const { kind, provides = [] } = SLOTS[slot] as { kind: PieceKind; provides?: Capability[] };
    const own = isCustom(answer)
      ? { tech: 'custom', custom: custom(answer as CustomAnswer) }
      : { tech: answer as string };
    const base = isCustom(answer) ? provides : pieceTech(answer as string)!.provides || [];
    return add(scope, {
      id,
      kind,
      ...own,
      ...((isCustom(answer) && provides.length) || extra.length ? { provides: unique([...base, ...extra]) } : {}),
    });
  };

  const ids = new Map<string, string>(e.apps.map((a: App) => [a.id, reserve(a.name)]));
  const appId = (a: App) => ids.get(a.id)!;
  const byRef = new Map([...ids].map(([id, piece]) => [appRef(id), piece])),
    refs = new Map([...byRef].map(([ref, piece]) => [piece, ref]));
  const pieceOf = (ref: string) => byRef.get(ref) || ref,
    refOf = (pieceId: string) => refs.get(pieceId) || pieceId;
  const host: string | null = e.host && appId(e.host);
  for (const a of e.apps as App[]) {
    const own = settings({
      ...(a.eco === 'other' && a.customEco?.trim() ? { language: a.customEco.trim() } : {}),
      ...(appId(a) === host
        ? {
            apiLayer: e.apiLayer,
            orm: e.orm,
            validation: e.validation,
            logging: e.logging,
            serverCache: e.serverCache,
            rateLimit: e.rateLimit,
          }
        : {}),
      ...(a.kind === 'web' || a.kind === 'mobile' ? { clientCache: e.clientCache } : {}),
      ...(a.kind === 'web' ? { rendering: e.rendering } : {}),
    });
    // A cache inside the main server serves its reads without a piece of its own.
    const cachesReads = appId(a) === host && ['memory', 'framework'].includes(e.serverCache);
    add(appRef(a.id), {
      id: appId(a),
      kind: 'app',
      ...(isCustom(a.fw) ? { tech: 'custom', custom: custom(a.fw as CustomAnswer) } : { tech: a.fw as string }),
      app: { role: a.kind, eco: a.eco, path: a.path },
      ...(Object.keys(own).length ? { settings: own } : {}),
      ...(cachesReads ? { provides: [...APP_ROLE_PROVIDES[a.kind], 'cache.read'] } : {}),
    });
  }
  if (e.host?.kind === 'api')
    for (const a of [...e.web, ...e.site, ...e.mobile] as App[]) connect(appId(a), host!, 'calls', via(e.apiLayer));

  const isolated = e.tenancy && e.tenancy !== 'single';
  if (
    addAnswer(
      'db',
      PIECE_ID.db,
      'db',
      e.db,
      isolated ? ['tenancy.isolation', ...(e.tenancy === 'rls' ? ['authz.row-level'] : [])] : [],
    )
  )
    connect(host, PIECE_ID.db, 'reads-writes', via(e.orm));
  const sharedCache = e.serverCache === 'redis' || isCustom(e.serverCache);
  if (
    sharedCache &&
    addAnswer(e.serverCache === 'redis' ? 'redis' : 'cache', PIECE_ID.serverCache, 'serverCache', e.serverCache)
  )
    connect(host, PIECE_ID.serverCache, 'reads-writes');
  // One Redis serves the rate limiter and the queue too, with or without a cache in it.
  const redisFor = (e.redisUsers as string[]).flatMap((q): Capability[] =>
    q === 'rateLimit' ? ['ratelimit.shared'] : q === 'jobs' ? ['queue.backend'] : [],
  );
  if (redisFor.length && e.serverCache !== 'redis') {
    connect(
      host,
      add('redis', {
        id: sharedCache ? reserve('redis') : PIECE_ID.serverCache,
        kind: 'cache',
        tech: 'redis',
        provides: ['cache.shared', ...redisFor],
      }),
      'reads-writes',
    );
  }
  if (e.cdn === 'swr') {
    add('cdn', { id: PIECE_ID.cdn, kind: 'cache', tech: 'http-cache' });
    for (const a of [...e.web, ...e.site] as App[]) connect(PIECE_ID.cdn, appId(a), 'proxies');
  }

  const has = (method: string) => e.authMethods.includes(method);
  if (
    addAnswer('auth', PIECE_ID.auth, 'auth', e.auth, [
      ...(has('oauth') ? ['auth.oauth'] : []),
      ...(has('magic') ? ['auth.magic-link'] : []),
      ...(has('passkey') ? ['auth.passkey'] : []),
      ...(['rbac', 'org'].includes(e.authz) ? ['authz.roles'] : []),
      ...(e.authz === 'org' ? ['authz.organizations'] : []),
    ])
  )
    connect(host, PIECE_ID.auth, 'authenticates', { side: 'server' });

  if (addAnswer('jobs', PIECE_ID.jobs, 'jobs', e.jobs)) {
    connect(host, PIECE_ID.jobs, 'publishes');
    for (const w of e.consumers as App[]) connect(appId(w), PIECE_ID.jobs, 'consumes');
  }
  for (const slot of ['storage', 'email', 'payments'] as const)
    if (addAnswer(slot, PIECE_ID[slot], slot, e[slot])) connect(host, PIECE_ID[slot], DEFAULT_CONNECTION[slot]!);
  for (const slot of ['errorTracking', 'tracing'] as const)
    if (addAnswer('observability', PIECE_ID[slot], slot, e[slot]))
      connect(host, PIECE_ID[slot], DEFAULT_CONNECTION.observability!);
  addAnswer('ci', PIECE_ID.ci, 'ci', e.ci);
  if (addAnswer('deploy', PIECE_ID.deploy, 'deploy', e.deploy))
    for (const a of e.apps as App[]) if (a.kind !== 'mobile') connect(PIECE_ID.deploy, appId(a), 'deploys');

  for (const eco of e.ecos as Eco[])
    for (const [slot, scope] of [
      ['pm', 'tool'],
      ['lint', 'lint'],
      ['test', 'test'],
    ] as const) {
      if (chosen(e[`${slot}.${eco}`]))
        addAnswer(`${scope}:${eco}`, reserve(`${slot}-${eco}`), slot, e[`${slot}.${eco}`]);
    }
  addAnswer('mono', PIECE_ID.mono, 'mono', e.mono);
  if (e.tsStrict)
    add('ts', { id: PIECE_ID.tsStrict, kind: 'tooling', tech: 'typescript', settings: { strict: e.tsStrict } });
  addAnswer('hooks', PIECE_ID.hooks, 'hooks', e.hooks);
  addAnswer('e2e', PIECE_ID.e2e, 'e2e', e.e2e);

  const existing = e.repoType === 'existing';
  if (existing) {
    const present = new Set<string>(e.present || []);
    for (const p of pieces)
      if (!present.has(scopeOf.get(p.id)!)) {
        p.status = 'proposed';
        decisions.push({
          id: `add-${p.id}`,
          subject: { pieces: [p.id] },
          question: `Add ${pieceLabel(p)}?`,
          reason: `The repository does not have it yet: the form plans ${pieceLabel(p)} as part of this change, and it is not marked as already in the repository.`,
          outcome: 'adopt',
        });
      }
    const isProposed = (id: string) => pieces.some((p) => p.id === id && p.status === 'proposed');
    for (const x of connections) if (isProposed(x.from) || isProposed(x.to)) x.status = 'proposed';
  }
  if (e.deploy === 'undecided') {
    const deferral = e.deployDeferral;
    add('gap:deploy', {
      id: PIECE_ID.deploy,
      kind: 'hosting',
      tech: 'custom',
      custom: { name: 'Deployment target' },
      status: 'proposed',
    });
    decisions.push({
      id: 'choose-hosting',
      subject: { pieces: [PIECE_ID.deploy] },
      question: 'Where is it deployed?',
      ...(deferral
        ? { reason: deferral.reason, outcome: 'defer', condition: deferral.condition }
        : { reason: (e.deferrals?.deploy?.reason || '').trim(), outcome: 'pending' }),
    });
  }
  const decided = new Set(decisions.flatMap((d) => d.subject.pieces));
  const doc = { pieces } as ArchitectureDocument;
  const kept = Object.entries((e.decisions || {}) as Record<string, string>)
    .map(([ref, reason]) => [pieceOf(ref), reason] as const)
    .filter(([id]) => pieceById(doc, id) && !decided.has(id))
    .map(([id, reason]): Decision => ({
      id: `keep-${id}`,
      subject: { pieces: [id] },
      question: `Keep ${pieceLabel(pieceById(doc, id)!)}?`,
      reason: reason.trim(),
      outcome: 'adopt',
    }));

  const requirements: Requirement[] = [
    ...(e.requirements as string[]).map((id): Requirement => {
      const { text, acceptance } = requirementById(id)!,
        own = e.requirementDetails?.[id] || {};
      return {
        id,
        text,
        source: 'catalog',
        catalogId: id,
        priority: own.priority || 'should',
        acceptance: own.acceptance ?? acceptance,
      };
    }),
    ...(e.customRequirements as FreeRequirement[]).map((r): Requirement => ({
      id: freeRequirementId(r.id),
      text: r.text.trim(),
      source: 'free',
      priority: r.priority || 'should',
      acceptance: r.acceptance || '',
      ...(r.pieces ? { pieces: r.pieces.map(pieceOf) } : {}),
    })),
  ];

  const name = String(e.name || '').trim();
  return {
    scopeOf,
    kept,
    refOf,
    pieceOf,
    doc: {
      schemaVersion: 1,
      project: {
        id: slug(name) || 'project',
        name,
        ...(e.description ? { description: String(e.description) } : {}),
        mode: existing ? 'existing' : 'new',
      },
      strategies: settings({ prs: e.strategy, ...Object.fromEntries(POLICIES.map((q) => [q, e[q]])) }),
      pieces,
      connections,
      requirements,
      decisions: [...decisions, ...kept],
      flows: [],
    },
  };
}
