// Configurations of the form, by the name of their fixture. Each one edits a fresh copy of the example.
import { REQUIREMENTS } from '../src/catalog/requirements.ts';
import { frameworksFor } from '../src/catalog/tech.ts';
import { DEFAULT } from '../src/form/defaults.js';
import { clone } from '../src/shared/data.ts';

const all = REQUIREMENTS.map((r) => r.id);
const app = (id, name, kind, eco, framework, extra = {}) => ({ id, name, kind, eco, framework, ...extra });

export const SCENARIOS = {
  'default-grouped': (c) => c,
  'default-single': (c) => { c.strategy = 'single'; return c; },
  'default-per-tech': (c) => { c.strategy = 'per-tech'; return c; },
  'all-requirements': (c) => { c.requirements = all; return c; },
  'no-requirements': (c) => { c.requirements = []; return c; },
  'existing-repo': (c) => { c.repoType = 'existing'; return c; },
  ...Object.fromEntries(['ts', 'python', 'rust', 'php', 'jvm', 'dotnet', 'ruby'].map((eco) => [
    `api-${eco}`,
    (c) => {
      c.apps = [app('a1', 'web', 'web', 'ts', 'nextjs'), app('a2', 'api', 'api', eco, frameworksFor('api', eco)[0])];
      c.requirements = all; c.jobs = 'none';
      return c;
    },
  ])),
  'api-other-language': (c) => {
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
  'multi-tenant': (c) => Object.assign(c, {
    layout: 'single', apps: [app('a1', 'web', 'web', 'ts', 'nextjs')], requirements: all,
    auth: 'better-auth', authMethods: ['magic', 'oauth', 'passkey'], authSession: 'jwt', authBoundary: 'middleware', authz: 'org', tenancy: 'rls',
    storage: 's3', deploy: 'kubernetes', serverCache: 'framework', rateLimit: 'memory',
  }),
  'kafka-custom-with-worker': (c) => {
    c.apps = [...c.apps, app('a3', 'worker', 'worker', 'go', 'go-worker')];
    c.requirements = [...c.requirements, 'background']; c.jobs = 'custom'; c.custom = { jobs: { name: 'Kafka' } };
    return c;
  },
  'kafka-custom-without-consumer': (c) => {
    c.requirements = [...c.requirements, 'background']; c.jobs = 'custom'; c.custom = { jobs: { name: 'Kafka' } };
    return c;
  },
};

export const scenario = (name) => SCENARIOS[name](clone(DEFAULT));
