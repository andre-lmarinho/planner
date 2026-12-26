// Configurations used by the golden tests. Each builder receives a fresh copy of DEFAULT.
// Keep names stable: they are fixture file names.
const app = (id, name, kind, eco, framework, extra = {}) => ({ id, name, kind, eco, framework, ...extra });

export const SCENARIOS = {
  'default-grouped': (c) => c,
  'default-single': (c) => { c.strategy = 'single'; return c; },
  'default-per-tech': (c) => { c.strategy = 'per-tech'; return c; },
  'all-requirements': (c, all) => { c.requirements = all; return c; },
  'no-requirements': (c) => { c.requirements = []; return c; },
  'existing-repo': (c) => { c.repoType = 'existing'; return c; },
  ...Object.fromEntries(['ts', 'python', 'go', 'rust', 'php', 'jvm', 'dotnet', 'ruby'].map((eco) => [
    `api-${eco}`,
    (c, all, frameworksFor) => {
      c.apps = [app('a1', 'web', 'web', 'ts', 'nextjs'), app('a2', 'api', 'api', eco, frameworksFor('api', eco)[0])];
      c.requirements = all; c.jobs = 'none';
      return c;
    },
  ])),
  'api-other-language': (c, all) => {
    c.apps = [app('a1', 'web', 'web', 'ts', 'nextjs'),
      app('a2', 'api', 'api', 'other', 'custom', { customEco: 'Elixir', custom: { name: 'Phoenix', docs: 'https://hexdocs.pm/phoenix' } })];
    c.requirements = all; c.jobs = 'none';
    c.orm = 'custom'; c.validation = 'custom';
    c.custom = { orm: { name: 'Ecto' }, validation: { name: 'Ecto changesets' } };
    return c;
  },
  'web-only': (c) => { c.layout = 'single'; c.apps = [app('a1', 'web', 'web', 'ts', 'nextjs')]; return c; },
  'spa-only': (c) => { c.layout = 'single'; c.apps = [app('a1', 'web', 'web', 'ts', 'vite-react')]; return c; },
  'api-only': (c) => { c.layout = 'single'; c.apps = [app('a2', 'api', 'api', 'go', 'gin')]; return c; },
  'custom-cache-and-free-requirement': (c) => {
    c.serverCache = 'custom'; c.custom = { serverCache: { name: 'Valkey', docs: 'https://valkey.io' } };
    c.customRequirements = [{ id: 'r1', text: 'Export heavy PDFs without freezing the screen' }];
    return c;
  },
  'python-celery-stripe': (c) => {
    c.apps = [app('a1', 'web', 'web', 'ts', 'nextjs'), app('a2', 'api', 'api', 'python', 'fastapi'), app('a3', 'worker', 'worker', 'python', 'py-worker')];
    c.jobs = 'celery'; c.payments = 'stripe'; c.requirements = [...c.requirements, 'background', 'payments'];
    return c;
  },
  'queue-without-requirement': (c) => {
    c.apps = [...c.apps, app('a3', 'worker', 'worker', 'go', 'go-worker')]; c.jobs = 'river';
    return c;
  },
  'second-python-api': (c) => { c.apps = [...c.apps, app('a4', 'api2', 'api', 'python', 'fastapi')]; return c; },
  'no-redis': (c) => { c.serverCache = 'none'; c.rateLimit = 'none'; return c; },
  'kafka-custom-without-consumer': (c) => {
    c.requirements = [...c.requirements, 'background']; c.jobs = 'custom'; c.custom = { jobs: { name: 'Kafka' } };
    return c;
  },
  'blocked-payments-without-db': (c) => { c.db = 'none'; c.payments = 'stripe'; return c; },
  'blocked-tenancy-without-org': (c) => { c.tenancy = 'tenant-column'; c.authz = 'ownership'; return c; },
  'blocked-river-without-worker': (c) => { c.jobs = 'river'; return c; },
  'blocked-custom-without-name': (c) => { c.serverCache = 'custom'; return c; },
};

export function buildScenario(name, { DEFAULT, clone, REQUIREMENTS, frameworksFor }) {
  return SCENARIOS[name](clone(DEFAULT), REQUIREMENTS.map((r) => r.id), frameworksFor);
}

/** Stable summary of one run; compared field by field in the golden tests. */
export function summarize(r) {
  return {
    errors: r.errs.map((e) => e.msg),
    units: r.units.map((u) => u.id),
    deps: Object.fromEntries(r.units.map((u) => [u.id, [...u.deps]])),
    prs: r.plan.prs ? r.plan.prs.map((p) => ({ n: p.n, title: p.title, level: p.level, units: p.units.map((u) => u.id), direct: p.direct })) : null,
    gaps: r.an.gaps.map((g) => g.id),
    met: r.an.reqs.filter((x) => x.sat).map((x) => x.r.id),
    exclusions: r.an.ex.map((x) => x.en),
    flows: r.flows.map((f) => ({ id: f.id, stations: f.stations.map((s) => s.id) })),
  };
}
