// The scopes of work a stack adds up to: what each language brings, what one choice asks of the others, and what holds whatever is chosen.
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { ecosForRole, frameworksFor, T, techsForSlot } from '../src/catalog/tech.ts';
import { APP_ROLES, type AppRole, type Eco } from '../src/catalog/vocabulary.ts';
import { normalize } from '../src/form/configuration.js';
import { planFromConfig } from '../src/form/plan.ts';
import { applicable, availableOpts, QUESTIONS } from '../src/form/questions.js';
import { parseDocument, serialize } from '../src/model/serialize.ts';
import { app, defaults, GO_WORKER, planOf, type Config, type Plan } from './helpers.ts';

/** An application of a language: with its first framework, or one the user names when the catalog has none. */
const appIn = (id: string, name: string, role: AppRole, eco: Eco, framework = frameworksFor(role, eco)[0]) =>
  framework
    ? app(id, name, role, eco, framework)
    : app(id, name, role, eco, 'custom', {
        ...(eco === 'other' ? { customEco: 'Elixir' } : {}),
        custom: { name: 'Phoenix' },
      });

const NAMED = { orm: { name: 'Ecto' }, validation: { name: 'Changesets' } };
const web = app('a1', 'web', 'web', 'ts', 'nextjs');
const STACKS: [string, Config][] = [
  ['the example', {}],
  ['one web application', { layout: 'single', apps: [web] }],
  ...ecosForRole('api').map((eco): [string, Config] => [
    `a ${eco} API with a worker`,
    {
      apps: [
        web,
        appIn('a2', 'api', 'api', eco),
        ...(ecosForRole('worker').includes(eco) ? [appIn('a3', 'worker', 'worker', eco)] : []),
      ],
      custom: NAMED,
      ...(eco === 'other' ? { orm: 'custom', validation: 'custom' } : {}),
    },
  ]),
];

/** Each stack with each answer the form offers there, one change at a time. */
function* everyAnswer(): Generator<{ name: string; plan: Plan; chosen: string | null }> {
  for (const [stack, answers] of STACKS) {
    const c = normalize(defaults(answers)) as Config;
    for (const q of QUESTIONS.filter((x: any) => applicable(x, c)))
      for (const { v } of availableOpts(q, c)) {
        const named = v === 'custom' ? { custom: { ...c.custom, [q.id]: { name: 'Homegrown' } } } : {};
        yield {
          name: `${stack}, ${q.id}: ${v}`,
          plan: planFromConfig({ ...c, ...named, [q.id]: Array.isArray(c[q.id]) ? [v] : v }),
          chosen: v === 'custom' ? 'Homegrown' : T(v).slot === q.id.split('.')[0] ? T(v).label! : null,
        };
      }
  }
}
/** Every framework of the catalog as the only application. */
function* everyFramework(): Generator<{ name: string; plan: Plan; chosen: string | null }> {
  for (const role of APP_ROLES)
    for (const eco of ecosForRole(role))
      for (const framework of frameworksFor(role, eco)) {
        yield {
          name: `${framework} as ${role}`,
          plan: planFromConfig(defaults({ layout: 'single', apps: [appIn('a1', 'main', role, eco, framework)] })),
          chosen: T(framework).label!,
        };
      }
}

test('whatever is chosen, the prompt names it, in order and without gaps', () => {
  let prompts = 0;
  for (const { name, plan, chosen } of [...everyAnswer(), ...everyFramework()]) {
    const text = serialize(plan.doc);
    assert.equal(serialize(parseDocument(text)), text, `${name}: its document can be read back`);
    if (!plan.prompt) {
      assert.ok(plan.errs.length || plan.blockers.length, `${name}: says why there is no prompt`);
      continue;
    }
    prompts++;
    const prompt = plan.prompt.text;
    const gap = prompt.search(/undefined|NaN|\bnull\b|\[object|\(\)|(?<!`)``(?!`)/);
    assert.equal(gap < 0 ? '' : prompt.slice(gap - 60, gap + 20), '', `${name}: has a gap`);
    if (chosen) assert.ok(prompt.includes(chosen), `${name}: names ${chosen}`);
    const done = new Set<string>();
    for (const pr of plan.prs as any[]) {
      for (const u of pr.units) done.add(u.id);
      for (const u of pr.units) for (const id of u.deps) assert.ok(done.has(id), `${name}: ${u.id} comes before ${id}`);
    }
    assert.deepEqual([...done].sort(), plan.units.map((u) => u.id).sort(), `${name}: builds every scope`);
    const toolchains = plan.units.filter((u) => u.id.startsWith('tool:')).map((u) => u.tech);
    for (const id of techsForSlot('pm').filter((x) => !toolchains.includes(x)))
      for (const command of [T(id).install, T(id).run]) {
        if (command) assert.ok(!prompt.includes('`' + command), `${name}: runs ${command} without ${id}`);
      }
  }
  assert.ok(prompts > 1000, `${prompts} prompts`);
});

const unit = (p: Plan, id: string) => p.units.find((u) => u.id === id);
const act = (p: Plan, id: string) => unit(p, id)!.act.join('\n');

describe('each language in its own terms', () => {
  /** Of an API and an admin API of the language: a line of its setup, what is at the root, the manifest, where a shared module goes and what proves it healthy. */
  const LANGUAGES: Record<
    string,
    { setup: string; root: string[]; manifest: string; module: string; checks: string[] }
  > = {
    ts: {
      setup: 'Configure pnpm workspaces for `apps/*` and `packages/*`.',
      root: ['.nvmrc', 'package.json', 'pnpm-workspace.yaml'],
      manifest: 'package.json',
      module: 'packages/env/index.ts',
      checks: [
        'pnpm install --frozen-lockfile',
        'pnpm run lint',
        'pnpm run typecheck',
        'pnpm run test',
        'pnpm run build',
      ],
    },
    python: {
      setup: 'Create one `pyproject.toml` per Python app (`apps/api`, `apps/admin`) managed by uv.',
      root: [],
      manifest: 'pyproject.toml',
      module: 'apps/api/app/env.py',
      checks: [
        'uv sync --frozen',
        'uv run ruff check . && uv run ruff format --check . && uv run mypy .',
        'uv run pytest',
      ],
    },
    go: {
      setup: 'Add a root `go.work` that includes every Go module.',
      root: ['go.work'],
      manifest: 'go.mod',
      module: 'apps/api/internal/env/env.go',
      checks: ['golangci-lint run ./...', 'go test ./...', 'go build ./...'],
    },
    rust: {
      setup: 'Create a root Cargo workspace that includes every Rust crate.',
      root: ['Cargo.toml'],
      manifest: 'Cargo.toml',
      module: 'apps/api/src/env.rs',
      checks: ['cargo fmt --check && cargo clippy --all-targets -- -D warnings', 'cargo test', 'cargo build --release'],
    },
    php: {
      setup: 'Create `composer.json` for `apps/api`, `apps/admin` with an explicit PHP version constraint.',
      root: [],
      manifest: 'composer.json',
      module: 'apps/api/app/Support/Env.php',
      checks: ['composer install', 'vendor/bin/pint --test && vendor/bin/phpstan analyse'],
    },
    jvm: {
      setup: 'Use the Gradle wrapper with the Kotlin DSL in `apps/api`, `apps/admin`.',
      root: [],
      manifest: 'build.gradle.kts',
      module: 'apps/api/src/main/java/app/env/Env.java',
      checks: ['./gradlew test', './gradlew build'],
    },
    dotnet: {
      setup: 'Pin the SDK with `global.json` and add a solution file that includes every .NET project.',
      root: ['Acme.sln', 'global.json'],
      manifest: 'Api.csproj',
      module: 'apps/api/Infrastructure/Env.cs',
      checks: ['dotnet restore', 'dotnet format --verify-no-changes', 'dotnet test', 'dotnet build'],
    },
    ruby: {
      setup: 'Pin Ruby with `.ruby-version` and commit `Gemfile.lock`.',
      root: [],
      manifest: 'Gemfile',
      module: 'apps/api/lib/env.rb',
      checks: ['bundle install', 'bundle exec rubocop', 'bundle exec rspec'],
    },
  };
  for (const eco of ecosForRole('api').filter((x) => x !== 'other'))
    test(eco, () => {
      const p = planOf({ apps: [appIn('a1', 'api', 'api', eco), appIn('a2', 'admin', 'api', eco)] }),
        expected = LANGUAGES[eco];
      assert.ok(expected, `${eco} needs its row in LANGUAGES`);
      assert.ok(unit(p, `tool:${eco}`)!.act.includes(expected.setup), act(p, `tool:${eco}`));
      assert.deepEqual(unit(p, `tool:${eco}`)!.files, expected.root);
      assert.equal(unit(p, 'app:a1')!.files[0], `apps/api/${expected.manifest}`);
      assert.deepEqual(unit(p, 'env')!.files, [expected.module]);
      for (const check of expected.checks) assert.ok(p.prompt!.text.includes('`' + check + '`'), check);
    });
  test('one application needs no workspace', () => {
    for (const eco of ['go', 'rust'] as const)
      assert.deepEqual(unit(planOf({ apps: [appIn('a1', 'api', 'api', eco)] }), `tool:${eco}`)!.files, []);
    assert.match(
      act(planOf({ apps: [appIn('a1', 'api', 'api', 'rust')] }), 'tool:rust'),
      /Create the crate in `apps\/api`/,
    );
  });
  test('a toolchain the user names, and one that is already there', () => {
    const p = planOf({ repoType: 'existing', 'pm.ts': 'custom', custom: { 'pm.ts': { name: 'Rush' } } });
    assert.match(
      act(p, 'tool:ts'),
      /^Reuse existing manifests and lockfiles; add only what is missing\.\nUse Rush \(user-specified\) as the TypeScript toolchain for `apps\/web`/,
    );
  });
  test('a language outside the catalog is named, and no command is made up for it', () => {
    const { text } = planOf(STACKS.find(([name]) => name.startsWith('a other'))![1]).prompt!;
    assert.match(text, /- \*\*Elixir:\*\* standard toolchain of the language/);
    assert.match(text, /the standard build, lint and test commands of the language/);
  });
});

describe('what one choice asks of the others', () => {
  const stations = (p: Plan, flow: string) => p.flows.find((f) => f.id === flow)?.stations.map((s: any) => s.label);

  test('a technology is offered only where it runs', () => {
    const offered = (question: string, answers: Config) =>
      availableOpts(
        QUESTIONS.find((q) => q.id === question)!,
        normalize(defaults(answers)),
      ).map((o: any) => o.v);
    const django = { apps: [app('a1', 'api', 'api', 'python', 'django')] };
    assert.ok(offered('jobs', { apps: [web] }).includes('pg-boss'));
    assert.ok(!offered('jobs', { apps: [web], db: 'mysql' }).includes('pg-boss'), 'its queue lives in Postgres');
    assert.deepEqual(offered('orm', { apps: [web], db: 'mongodb' }), ['prisma', 'mongoose', 'custom']);
    assert.ok(!offered('orm', { apps: [web] }).includes('mongoose'));
    assert.ok(
      offered('orm', { apps: [web], db: 'custom', custom: { db: { name: 'CockroachDB' } } }).includes('drizzle'),
    );
    assert.deepEqual(offered('orm', django), ['django-orm', 'custom']);
    assert.ok(!offered('orm', { apps: [app('a1', 'api', 'api', 'python', 'fastapi')] }).includes('django-orm'));
  });
  test('one Redis serves everything that asks for it, and leaves with the last one', () => {
    const p = planOf();
    assert.match(act(p, 'redis'), /shared by: server cache, rate limiting\./);
    assert.deepEqual(unit(p, 'ratelimit')!.deps, ['app:a2', 'redis']);
    assert.match(act(planOf({ serverCache: 'none' }), 'redis'), /shared by: rate limiting\./);
    assert.equal(unit(planOf({ serverCache: 'none', rateLimit: 'none' }), 'redis'), undefined);
  });
  test('a queue runs where it is consumed, with its storage where it lives', () => {
    const withWorker = (jobs: string, more: Config = {}) =>
      planOf({ apps: [...defaults().apps, GO_WORKER], jobs, ...more });
    assert.deepEqual(stations(withWorker('river'), 'jobs'), ['api', 'PostgreSQL', 'worker', 'Result']);
    assert.deepEqual(stations(withWorker('asynq'), 'jobs'), ['api', 'Redis', 'worker', 'Result']);
    const kafka = withWorker('custom', { custom: { jobs: { name: 'Kafka' } } });
    assert.deepEqual(stations(kafka, 'jobs'), ['api', 'Kafka', 'worker', 'Result']);
    assert.deepEqual(unit(kafka, 'jobs')!.deps, ['app:a2', 'app:a3']);
    assert.equal(stations(planOf(), 'jobs'), undefined);
  });
  test('an identity provider keeps the users; a library keeps them in the database and needs its own OAuth keys', () => {
    const own = planOf({ apps: [web], auth: 'better-auth', authMethods: ['magic', 'oauth'], authSession: 'jwt' });
    assert.deepEqual(unit(own, 'auth')!.deps, ['app:a1', 'db']);
    assert.ok(unit(own, 'auth')!.env.includes('GOOGLE_CLIENT_SECRET'));
    assert.match(act(own, 'auth'), /Send magic links through the email module/);
    assert.match(act(own, 'auth'), /Generate auth tables through the data layer migration flow/);
    assert.match(act(own, 'auth'), /short-lived signed access tokens/);
    const managed = planOf({ authMethods: ['magic', 'oauth'] });
    assert.deepEqual(unit(managed, 'auth')!.env, ['CLERK_SECRET_KEY', 'CLERK_PUBLISHABLE_KEY']);
    assert.match(act(managed, 'auth'), /This is a managed service: never create accounts or keys/);
    assert.match(act(planOf({ auth: 'keycloak' }), 'auth'), /The identity provider runs separately/);
  });
  test('tenants are isolated after membership is checked', () => {
    const p = planOf({ authz: 'org', tenancy: 'rls' });
    assert.deepEqual(unit(p, 'tenancy')!.deps, ['db', 'authz']);
    assert.match(act(p, 'tenancy'), /row-level security/);
    assert.equal(p.analysis.evaluation.requirements.auth!.met, true);
    assert.equal(
      planOf({ authz: 'org', tenancy: 'rls', requirements: ['teams'] }).analysis.evaluation.requirements.teams!.met,
      true,
    );
  });
  test('each system has the flows of what it does', () => {
    const flows = (answers: Config = {}) => planOf(answers).flows.map((f) => f.id);
    assert.deepEqual(flows(), ['request', 'write', 'auth', 'delivery']);
    assert.deepEqual(flows({ payments: 'stripe' }), ['request', 'write', 'auth', 'webhook', 'delivery']);
    assert.deepEqual(flows({ layout: 'single', apps: [app('a1', 'web', 'web', 'ts', 'vite-react')] }), [
      'request',
      'delivery',
    ]);
    assert.deepEqual(stations(planOf({ layout: 'single', apps: [app('a2', 'api', 'api', 'go', 'gin')] }), 'request'), [
      'HTTP client',
      'api',
      'PostgreSQL',
      'Integrations',
    ]);
  });
  test('a deployment is a release for the tracker that has them', () => {
    const last = (answers: Config) =>
      planOf(answers)
        .flows.at(-1)!
        .stations.at(-1)
        .checks.map((k: any) => k.label);
    assert.ok(last({ deploy: 'fly' }).includes('Sentry release'));
    assert.equal(last({ deploy: 'fly', errorTracking: 'none' }).length, 1);
  });
  test('each requirement nothing meets leads to the section that solves it', () => {
    const { an } = planOf({
      requirements: ['payments', 'uploads', 'marketing', 'mobile', 'teams'],
      deferrals: undefined,
    });
    assert.deepEqual(
      an.gaps.map((g: any) => `${g.id} ${g.s} ${g.cat}`),
      [
        'gap:teams data data',
        'gap:uploads integrations integ',
        'gap:payments integrations integ',
        'gap:marketing apps app',
        'gap:mobile apps app',
        'gap:deploy delivery deliv',
      ],
    );
  });
  test('what the host and the tracker are shown as', () => {
    const p = planOf({ deploy: 'cloudflare', tracing: 'opentelemetry' }),
      request = p.flows[0]!;
    assert.equal(request.stations.find((s: any) => s.id === 'edge').icon, 'cloudflare');
    assert.deepEqual(request.rails[0].values, ['logs', 'Sentry', 'OTel']);
  });
  test('the web host does not deploy a mobile app', () => {
    const { doc } = planOf({
      apps: [...defaults().apps, app('a3', 'phone', 'mobile', 'ts', 'expo')],
      deploy: 'vercel',
    });
    assert.deepEqual(
      doc.connections.filter((c) => c.kind === 'deploys').map((c) => c.to),
      ['web', 'api'],
    );
  });
});
