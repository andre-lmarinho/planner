/* =========================================================================
   model/legacy — converts the current form configuration (config.v3) into an
   architecture document. Every answer becomes a piece with status `existing`
   (already decided) in a `new` project; connections follow the legacy rule that
   one main server (the host app) talks to the data and the integrations.
   ========================================================================= */
import type { AppRole, ArchitectureDocument, Capability, Connection, ConnectionKind, Eco, Piece, PieceKind, Priority, Requirement } from './types.ts';

/** A free-text requirement as the form stores it. `pieces` are piece ids of the converted document. */
interface FormRequirement { id: string; text: string; priority?: Priority; acceptance?: string; pieces?: string[] }
import { APP_ROLE_PROVIDES, CATALOG_REQUIREMENTS, MODEL_CATALOG_VERSION, techSpec } from './catalog.ts';
// @ts-ignore legacy JS modules without types
import { normalize, effective } from '../configuration/normalize.js';
// @ts-ignore legacy JS modules without types
import { clone } from '../shared/util.js';
// @ts-ignore legacy JS modules without types
import { TECH as LEGACY_TECH } from '../catalog/tech.js';

type LegacyApp = { id: string; name: string; kind: AppRole; eco: Eco; framework: string; custom?: { name?: string; docs?: string }; customEco?: string; path: string };
type Effective = Record<string, any> & { apps: LegacyApp[]; host: LegacyApp | null; ecos: Eco[]; isMono: boolean };

const NONE = new Set([null, undefined, '', 'none', 'undecided']);

/** Capabilities of a custom answer, by the question it answers: the slot says what the solution is for. */
const CUSTOM_PROVIDES: Record<string, Capability[]> = {
  db: ['persistence'], serverCache: ['cache.read', 'cache.shared'], auth: ['auth.sessions'], jobs: ['jobs.background'],
  storage: ['storage.files'], email: ['email.transactional', 'email.auth-messages'], payments: ['payments'],
  errorTracking: ['observability.errors'], tracing: ['observability.tracing', 'observability.errors'],
  ci: ['delivery.ci'], deploy: ['hosting'], e2e: ['quality.e2e'],
};

export function fromLegacyConfig(input: unknown): ArchitectureDocument {
  return convertLegacy(input).doc;
}

/**
 * The conversion, with the form scope (unit id) each piece comes from. In an existing repository the
 * scopes marked as present stay `existing`; the others become `proposed` pieces with an adopted decision.
 */
export function convertLegacy(input: unknown): { doc: ArchitectureDocument; unitOf: Map<string, string> } {
  const c = normalize(clone(input));
  const e = effective(c) as Effective;
  const pieces: Piece[] = [];
  const connections: Connection[] = [];
  const taken = new Set<string>();

  const appId = (a: LegacyApp) => a.name;
  const infraNames = ['database', 'cache', 'cdn', 'auth', 'jobs', 'storage', 'email', 'payments', 'error-tracking', 'tracing', 'ci', 'hosting', 'monorepo', 'typescript', 'git-hooks', 'e2e'];
  const reserve = (id: string) => { let x = id; while (taken.has(x)) x += '-app'; taken.add(x); return x; };
  for (const n of infraNames) taken.add(n);
  const ids = new Map(e.apps.map((a) => [a.id, reserve(appId(a))]));

  const custom = (slot: string) => {
    const x = (c.custom[slot] || {}) as { name?: string; docs?: string };
    return { name: (x.name || '').trim(), ...(x.docs?.trim() ? { docs: x.docs.trim() } : {}) };
  };
  /** tech + custom for an answer; custom answers arrive from effective() as "custom:<slot>". */
  const techOf = (slot: string, value: string) => value.startsWith('custom:')
    ? { tech: 'custom', custom: custom(slot), provides: CUSTOM_PROVIDES[slot] || [] }
    : { tech: value };
  const settingValue = (slot: string) => {
    const v = e[slot];
    if (NONE.has(v)) return null;
    return String(v).startsWith('custom:') ? custom(slot).name || 'custom' : String(v);
  };
  const add = (p: Omit<Piece, 'status'> & { status?: Piece['status'] }) => { pieces.push({ status: 'existing', ...p } as Piece); return p.id; };
  /** pieceId → the form scope (unit id) it comes from. */
  const unitOf = new Map<string, string>();
  const from = (unit: string, id: string | null) => { if (id) unitOf.set(id, unit); return id; };
  const connect = (from: string, to: string, kind: ConnectionKind, extra: Partial<Connection> = {}) =>
    connections.push({ id: `${from}-${kind}-${to}`, from, to, kind, status: 'existing', ...extra });
  const slotPiece = (id: string, kind: PieceKind, slot: string, extra: Partial<Piece> = {}) => {
    const v = e[slot];
    if (NONE.has(v)) return null;
    const t = techOf(slot, String(v));
    const { provides, ...rest } = t as { tech: string; custom?: Piece['custom']; provides?: Capability[] };
    return add({ id, kind, ...rest, ...(provides ? { provides } : {}), ...extra });
  };

  /* apps */
  const host = e.host ? ids.get(e.host.id)! : null;
  for (const a of e.apps) {
    const id = ids.get(a.id)!;
    const settings: Record<string, string> = {};
    if (a.eco === 'other' && a.customEco?.trim()) settings.language = a.customEco.trim();
    if (id === host) for (const k of ['apiLayer', 'orm', 'validation', 'logging', 'serverCache', 'rateLimit']) { const v = settingValue(k); if (v) settings[k] = v; }
    if (a.kind === 'web' || a.kind === 'mobile') { const v = settingValue('clientCache'); if (v) settings.clientCache = v; }
    if (a.kind === 'web') { const v = settingValue('rendering'); if (v) settings.rendering = v; }
    const isCustom = a.framework === 'custom';
    unitOf.set(id, `app:${a.id}`);
    add({
      id, kind: 'app', tech: isCustom ? 'custom' : a.framework,
      ...(isCustom ? { custom: { name: (a.custom?.name || '').trim(), ...(a.custom?.docs?.trim() ? { docs: a.custom.docs.trim() } : {}) } } : {}),
      app: { role: a.kind, eco: a.eco, path: a.path },
      ...(Object.keys(settings).length ? { settings } : {}),
    });
  }
  const appsWith = (...roles: AppRole[]) => e.apps.filter((a) => roles.includes(a.kind)).map((a) => ids.get(a.id)!);
  // An in-process cache on the host counts as a read cache, as it does for the legacy "Fast reads" requirement.
  if (host && ['memory', 'framework'].includes(e.serverCache)) {
    const h = pieces.find((p) => p.id === host)!;
    h.provides = [...APP_ROLE_PROVIDES[h.app!.role], 'cache.read'];
  }
  if (host) for (const web of appsWith('web', 'site', 'mobile')) if (web !== host && appsWith('api').includes(host)) connect(web, host, 'calls', settingValue('apiLayer') ? { via: settingValue('apiLayer')! } : {});

  /* data */
  const tenancy = e.tenancy && e.tenancy !== 'single';
  if (from('db', slotPiece('database', 'database', 'db'))) {
    const db = pieces.find((p) => p.id === 'database')!;
    if (tenancy) db.provides = [...new Set([...(db.provides || techSpec(db.tech)?.provides || []), 'tenancy.isolation', ...(e.tenancy === 'rls' ? ['authz.row-level'] : [])])];
    if (host) connect(host, 'database', 'reads-writes', settingValue('orm') ? { via: settingValue('orm')! } : {});
  }
  if (e.serverCache === 'redis' || String(e.serverCache || '').startsWith('custom:')) {
    from(e.serverCache === 'redis' ? 'redis' : 'cache', slotPiece('cache', 'cache', 'serverCache'));
    if (host) connect(host, 'cache', 'reads-writes');
  }
  // The form adds one shared Redis for the rate limiter and for queues that live in Redis, cache or not.
  const redisFor = [e.rateLimit === 'redis' && 'ratelimit.shared', (LEGACY_TECH as Record<string, { backend?: string }>)[String(e.jobs)]?.backend === 'redis' && 'queue.backend'].filter(Boolean) as Capability[];
  if (redisFor.length && e.serverCache !== 'redis') {
    const id = pieces.some((p) => p.id === 'cache') ? reserve('redis') : 'cache';
    from('redis', add({ id, kind: 'cache', tech: 'redis', provides: ['cache.shared', ...redisFor] }));
    if (host) connect(host, id, 'reads-writes');
  }
  if (e.cdn === 'swr') {
    from('cdn', add({ id: 'cdn', kind: 'cache', tech: 'http-cache' }));
    for (const web of appsWith('web', 'site')) connect('cdn', web, 'proxies');
  }

  /* auth */
  if (from('auth', slotPiece('auth', 'auth', 'auth'))) {
    const auth = pieces.find((p) => p.id === 'auth')!;
    const methods: string[] = e.authMethods || [];
    auth.provides = [...new Set([
      ...(auth.provides || techSpec(auth.tech)?.provides || []),
      ...(methods.includes('oauth') ? ['auth.oauth'] : []),
      ...(methods.includes('magic') ? ['auth.magic-link'] : []),
      ...(methods.includes('passkey') ? ['auth.passkey'] : []),
      ...(e.authz === 'rbac' || e.authz === 'org' ? ['authz.roles'] : []),
      ...(e.authz === 'org' ? ['authz.organizations'] : []),
    ])];
    if (host) connect(host, 'auth', 'authenticates', { side: 'server' });
  }

  /* integrations */
  if (from('jobs', slotPiece('jobs', 'queue', 'jobs'))) {
    const spec = techSpec(pieces.find((p) => p.id === 'jobs')!.tech);
    const legacy = String(e.jobs);
    if (host) connect(host, 'jobs', 'publishes');
    const workers = e.apps.filter((a) => a.kind === 'worker');
    const workerBased = spec?.requires?.some((r) => 'connection' in r && r.peer?.role === 'worker');
    const consumers = legacy.startsWith('custom:') ? workers
      : workerBased ? workers.filter((w) => w.eco === e.mainEco)
      : (host ? [e.host!] : []);
    for (const w of consumers) connect(ids.get(w.id)!, 'jobs', 'consumes');
  }
  for (const [id, kind, slot] of [['storage', 'storage', 'storage'], ['email', 'email', 'email'], ['payments', 'payments', 'payments']] as const) {
    if (from(id, slotPiece(id, kind, slot)) && host) connect(host, id, kind === 'storage' ? 'writes' : 'calls');
  }

  /* operations and delivery */
  for (const [id, slot] of [['error-tracking', 'errorTracking'], ['tracing', 'tracing']] as const) {
    if (from('observability', slotPiece(id, 'observability', slot)) && host) connect(host, id, 'publishes');
  }
  from('ci', slotPiece('ci', 'ci', 'ci'));
  if (from('deploy', slotPiece('hosting', 'hosting', 'deploy'))) for (const a of e.apps) if (a.kind !== 'mobile') connect('hosting', ids.get(a.id)!, 'deploys');

  /* tooling, per ecosystem */
  for (const eco of e.ecos) {
    for (const slot of ['pm', 'lint', 'test']) {
      const v = e[`${slot}.${eco}`];
      if (NONE.has(v)) continue;
      const t = String(v).startsWith('custom:') ? { tech: 'custom', custom: custom(`${slot}.${eco}`), ...(slot === 'test' ? { provides: ['quality.tests'] } : {}) } : { tech: String(v) };
      from(`${slot === 'pm' ? 'tool' : slot}:${eco}`, add({ id: reserve(`${slot}-${eco}`), kind: 'tooling', ...t }));
    }
  }
  if (e.isMono) from('mono', slotPiece('monorepo', 'tooling', 'mono'));
  if (e.ecos.includes('ts') && !NONE.has(e.tsStrict)) from('ts', add({ id: 'typescript', kind: 'tooling', tech: 'typescript', settings: { strict: String(e.tsStrict) } }));
  from('hooks', slotPiece('git-hooks', 'tooling', 'hooks'));
  from('e2e', slotPiece('e2e', 'tooling', 'e2e'));

  /* an existing repository: what the form marks as present stays; the rest is a change, with its decision */
  const existing = c.repoType === 'existing';
  const present = new Set<string>(existing ? (c.present || []) : []);
  const decisions: ArchitectureDocument['decisions'] = [];
  const labelOf = (p: Piece) => p.label || p.custom?.name || techSpec(p.tech)?.label || p.id;
  if (existing) {
    for (const p of pieces) {
      const unit = unitOf.get(p.id);
      if (!unit || present.has(unit)) continue;
      p.status = 'proposed';
      decisions.push({ id: `add-${p.id}`, subject: { pieces: [p.id] }, question: `Add ${labelOf(p)}?`, reason: `The repository does not have it yet: the form plans ${labelOf(p)} as part of this change, and it is not marked as already in the repository.`, outcome: 'adopt' });
    }
    const proposed = new Set(pieces.filter((p) => p.status === 'proposed').map((p) => p.id));
    for (const x of connections) if (proposed.has(x.from) || proposed.has(x.to)) x.status = 'proposed';
  }

  /* a deployment target nobody chose yet: deferred with its reason and condition, or still to decide */
  if (e.deploy === 'undecided') {
    const def = (c.deferrals || {}).deploy || {};
    const reason = String(def.reason || '').trim(), condition = String(def.condition || '').trim();
    add({ id: 'hosting', kind: 'hosting', tech: 'custom', custom: { name: 'Deployment target' }, status: 'proposed' });
    decisions.push({ id: 'choose-hosting', subject: { pieces: ['hosting'] }, question: 'Where is it deployed?', reason, outcome: reason && condition ? 'defer' : 'pending', ...(reason && condition ? { condition } : {}) });
  }

  /* requirements */
  const requirements: Requirement[] = [
    ...(c.requirements as string[]).filter((id) => CATALOG_REQUIREMENTS[id]).map((id): Requirement => {
      const d = (c.requirementDetails || {})[id] || {};
      return { id, text: CATALOG_REQUIREMENTS[id]!.text, source: 'catalog', catalogId: id, priority: d.priority || 'should', acceptance: d.acceptance ?? CATALOG_REQUIREMENTS[id]!.acceptance };
    }),
    ...(c.customRequirements as FormRequirement[]).map((r): Requirement => ({
      id: `free-${r.id}`, text: r.text.trim(), source: 'free', priority: r.priority || 'should', acceptance: r.acceptance || '', ...(r.pieces?.length ? { pieces: r.pieces } : {}),
    })),
  ];

  const strategies: Record<string, string> = {};
  for (const k of ['strategy', 'repoType', 'layout', 'rendering', 'cdn', 'invalidation', 'authSession', 'authBoundary', 'authz', 'tenancy', 'env', 'errors', 'rateLimit', 'ciMode']) {
    const v = settingValue(k);
    if (v) strategies[k === 'strategy' ? 'prs' : k] = v;
  }

  const name = String(c.name || '').trim();
  return { doc: {
    schemaVersion: 1,
    catalogVersion: MODEL_CATALOG_VERSION,
    project: { id: name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'project', name, ...(c.description ? { description: String(c.description) } : {}), mode: existing ? 'existing' : 'new' },
    strategies,
    pieces,
    connections,
    requirements,
    // A reason recorded in the form keeps a piece the rules question: an adopted decision.
    decisions: [
      ...decisions,
      ...Object.entries((c.decisions || {}) as Record<string, string>).filter(([id]) => pieces.some((p) => p.id === id) && !decisions.some((d) => d.subject.pieces.includes(id))).map(([id, reason]) => {
        const p = pieces.find((x) => x.id === id)!;
        return { id: `keep-${id}`, subject: { pieces: [id] }, question: `Keep ${labelOf(p)}?`, reason: reason.trim(), outcome: 'adopt' as const };
      }),
    ],
    flows: [],
  }, unitOf };
}
