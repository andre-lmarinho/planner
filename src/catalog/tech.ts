import { SLOTS, type Slot } from './slots.ts';
import { ECOS } from './vocabulary.ts';
import type { AppRole, Capability, Condition, Eco, PieceKind } from './vocabulary.ts';

/** The package manager a check runs through, and how that runs a command or script. */
interface Runner { pm: string; run: string }

/**
 * Everything the app knows about a technology. Environment variables carry the vendor's name when its docs
 * prescribe one (Ably, Inngest, Resend, OpenTelemetry…), else the catalog's convention.
 */
export interface Technology {
  label: string;
  /** What a map with little room calls it. */
  short?: string;
  /** Simple Icons slug. */
  icon?: string;
  desc?: string;
  docs?: string;
  /** The question of the form it answers. */
  slot?: Slot;
  /** The kind of piece it becomes; without one it is a setting of a piece (ORM, validator, logger…). */
  kind?: PieceKind;
  provides?: Capability[];
  requires?: Condition[];
  /** Offered only to servers of this language, of these languages, or with (without) these frameworks. */
  eco?: Eco; ecos?: Eco[]; fw?: string[]; notFw?: string[];
  /** managed: the vendor runs it. self-hosted: the team runs it. either: offered both ways. in-app: runs inside an application. */
  runBy?: 'managed' | 'self-hosted' | 'either' | 'in-app';
  env?: string[];
  upkeep?: string[];
  /** The configuration file it adds, what the prompt asks to set it up, the official generator, an optional agent skill. */
  file?: string; setup?: string; init?: string; skill?: string;
  roles?: AppRole[]; server?: boolean; ssg?: boolean; react?: boolean; cache?: string; port?: number;
  /** Toolchains: how it installs, and what goes before a command it runs. Tools: the check, a function when it runs through the package manager. */
  install?: string; run?: string; cmd?: string | ((x: Runner) => string);
  /** Databases: the language they speak. Data access: the ones it works with. */
  speaks?: 'sql' | 'mongo'; db?: 'any' | 'sql' | 'mongo'; migrate?: string;
  /** Identity: it stores users in the database. */
  needsDb?: boolean;
  /** Hosting: it serves through its own CDN. Error tracking: each deployment is a release in it. */
  cdn?: boolean; releases?: boolean;
  /** Jobs: consumed by a worker application of the same language, and where the queue lives. */
  worker?: boolean; backend?: 'redis' | 'postgres' | 'db' | 'temporal' | 'managed';
}
type Entries = Record<string, Technology>;

/** Technologies that answer the same question: they share what the slot says and what the group has in common. */
function slot(name: Slot, entries: Entries, common: Partial<Technology> = {}): Entries {
  const { kind, provides }: { kind?: PieceKind; provides?: Capability[] } = SLOTS[name];
  return Object.fromEntries(Object.entries(entries).map(([id, own]) => {
    const t = { ...common, ...own }, requires = impliedNeeds(t);
    return [id, { ...t, slot: name, ...(kind ? { kind, provides: [...(provides || []), ...(t.provides || [])] } : {}), ...(requires.length ? { requires } : {}) }];
  }));
}
const frameworks = (entries: Entries): Entries => Object.fromEntries(Object.entries(entries).map(([id, t]) => [id, { ...t, kind: 'app' }]));

function impliedNeeds(t: Technology): Condition[] {
  const needs: Condition[] = [];
  if (t.needsDb) needs.push({ capability: 'persistence', reason: 'stores users and sessions' });
  if (t.worker) needs.push({ connection: 'consumes', peer: { kind: 'app', role: 'worker', ...(t.eco ? { eco: t.eco } : {}) }, reason: 'a worker app consumes the queue' });
  if (t.backend === 'redis') needs.push({ capability: 'queue.backend', reason: 'the queue lives in Redis' });
  if (t.backend === 'postgres') needs.push({ tech: 'postgres', reason: 'the queue lives in Postgres' });
  if (t.backend === 'db') needs.push({ capability: 'persistence', reason: 'jobs are stored in the database' });
  return needs;
}

const VENDOR_AUTH = ['allowed redirect URLs and settings in the vendor dashboard'];
const INDEX_SYNC = 'keeping the index in sync with the source data';
const DATA_LOADS = 'the jobs that load data into it';
const SENDING_DOMAIN = 'the sending domain DNS records (SPF, DKIM)';

const TECH: Entries = {
  ...slot('pm', {
    pnpm: { label: 'pnpm', icon: 'pnpm', eco: 'ts', desc: 'Strict lockfile, fast', install: 'pnpm install --frozen-lockfile', run: 'pnpm run', docs: 'https://pnpm.io/workspaces' },
    npm: { label: 'npm', icon: 'npm', eco: 'ts', desc: 'Node default', install: 'npm ci', run: 'npm run', docs: 'https://docs.npmjs.com/cli/using-npm/workspaces' },
    yarn: { label: 'Yarn', icon: 'yarn', eco: 'ts', desc: 'Berry, optional PnP', install: 'yarn install --immutable', run: 'yarn run', docs: 'https://yarnpkg.com/features/workspaces' },
    bun: { label: 'Bun', icon: 'bun', eco: 'ts', desc: 'Runtime + installer', install: 'bun install --frozen-lockfile', run: 'bun run', docs: 'https://bun.sh/docs/install/workspaces' },
    uv: { label: 'uv', icon: 'uv', eco: 'python', desc: 'Fast, lockfile, managed Python', install: 'uv sync --frozen', run: 'uv run', docs: 'https://docs.astral.sh/uv/' },
    poetry: { label: 'Poetry', icon: 'poetry', eco: 'python', desc: 'Dependencies + packaging', install: 'poetry install --sync', run: 'poetry run', docs: 'https://python-poetry.org/docs/' },
    'go-modules': { label: 'Go modules', icon: 'go', eco: 'go', desc: 'go.mod + go.work', install: 'go mod download', docs: 'https://go.dev/ref/mod' },
    cargo: { label: 'Cargo', icon: 'rust', eco: 'rust', desc: 'Workspace + rust-toolchain', install: 'cargo fetch', docs: 'https://doc.rust-lang.org/cargo/' },
    composer: { label: 'Composer', icon: 'composer', eco: 'php', desc: 'composer.json + lock', install: 'composer install', docs: 'https://getcomposer.org/doc/' },
    gradle: { label: 'Gradle', icon: 'gradle', eco: 'jvm', desc: 'Kotlin DSL + wrapper', docs: 'https://docs.gradle.org/current/userguide/userguide.html' },
    maven: { label: 'Maven', icon: 'apachemaven', eco: 'jvm', desc: 'pom.xml + wrapper', docs: 'https://maven.apache.org/guides/' },
    'dotnet-cli': { label: '.NET CLI', icon: 'dotnet', eco: 'dotnet', desc: 'sln + global.json', install: 'dotnet restore', docs: 'https://learn.microsoft.com/dotnet/core/tools/' },
    bundler: { label: 'Bundler', icon: 'rubygems', eco: 'ruby', desc: 'Gemfile + lock', install: 'bundle install', docs: 'https://bundler.io/docs.html' },
    pub: { label: 'pub / Flutter SDK', icon: 'flutter', eco: 'dart', desc: 'pubspec + lock', install: 'flutter pub get', docs: 'https://dart.dev/tools/pub/cmd' },
  }),

  ...slot('mono', {
    turborepo: { label: 'Turborepo', icon: 'turborepo', desc: 'Pipeline + cache (JS/TS)', file: 'turbo.json', skill: 'turborepo', docs: 'https://turborepo.com/docs' },
    nx: { label: 'Nx', icon: 'nx', desc: 'Project graph, polyglot', file: 'nx.json', docs: 'https://nx.dev/getting-started/intro' },
    moon: { label: 'moon', icon: 'moonrepo', desc: 'Polyglot, toolchains', file: '.moon/workspace.yml', docs: 'https://moonrepo.dev/docs' },
    task: { label: 'Task / just', icon: 'task', desc: 'Simple commands at the root', file: 'Taskfile.yml', docs: 'https://taskfile.dev' },
  }),
  ...slot('hooks', {
    husky: { label: 'Husky + lint-staged', icon: 'husky', desc: 'JS ecosystem', file: '.husky/pre-commit', docs: 'https://typicode.github.io/husky/' },
    lefthook: { label: 'Lefthook', icon: 'lefthook', desc: 'Single binary, polyglot', file: 'lefthook.yml', docs: 'https://lefthook.dev' },
    'pre-commit': { label: 'pre-commit', icon: 'precommit', desc: 'Hooks framework', file: '.pre-commit-config.yaml', docs: 'https://pre-commit.com' },
  }),

  // Application frameworks. `server`: answers dynamic requests; `ssg`: static generation; `cache`: its built-in cache.
  ...frameworks({
  nextjs: { label: 'Next.js', icon: 'nextdotjs', roles: ['web', 'site'], eco: 'ts', server: true, ssg: true, cache: 'Next.js data cache', port: 3000, init: 'npx create-next-app@latest', skill: 'vercel-react-best-practices', react: true, docs: 'https://nextjs.org/docs' },
  'react-router': { label: 'React Router', icon: 'reactrouter', roles: ['web'], eco: 'ts', server: true, port: 3000, react: true, docs: 'https://reactrouter.com/home' },
  'tanstack-start': { label: 'TanStack Start', icon: 'tanstack', roles: ['web'], eco: 'ts', server: true, port: 3000, react: true, docs: 'https://tanstack.com/start/latest' },
  'vite-react': { label: 'Vite + React', icon: 'vite', roles: ['web'], eco: 'ts', port: 5173, init: 'npm create vite@latest', react: true, docs: 'https://vite.dev/guide/' },
  sveltekit: { label: 'SvelteKit', icon: 'svelte', roles: ['web'], eco: 'ts', server: true, ssg: true, port: 5173, init: 'npx sv create', docs: 'https://svelte.dev/docs/kit' },
  nuxt: { label: 'Nuxt', icon: 'nuxt', roles: ['web'], eco: 'ts', server: true, ssg: true, port: 3000, init: 'npx nuxi init', docs: 'https://nuxt.com/docs' },
  astro: { label: 'Astro', icon: 'astro', roles: ['site'], eco: 'ts', ssg: true, port: 4321, init: 'npm create astro@latest', docs: 'https://docs.astro.build' },
  nestjs: { label: 'NestJS', icon: 'nestjs', roles: ['api'], eco: 'ts', port: 4000, init: 'npx @nestjs/cli new', docs: 'https://docs.nestjs.com' },
  fastify: { label: 'Fastify', icon: 'fastify', roles: ['api'], eco: 'ts', port: 4000, docs: 'https://fastify.dev/docs/latest/' },
  hono: { label: 'Hono', icon: 'hono', roles: ['api'], eco: 'ts', port: 4000, docs: 'https://hono.dev/docs/' },
  express: { label: 'Express', icon: 'express', roles: ['api'], eco: 'ts', port: 4000, docs: 'https://expressjs.com/' },
  'node-worker': { label: 'Node.js worker', icon: 'nodedotjs', roles: ['worker'], eco: 'ts', docs: 'https://nodejs.org/docs/latest/api/' },
  expo: { label: 'Expo', icon: 'expo', roles: ['mobile'], eco: 'ts', init: 'npx create-expo-app', react: true, docs: 'https://docs.expo.dev' },
  django: { label: 'Django', icon: 'django', roles: ['web', 'api'], eco: 'python', server: true, cache: 'Django cache framework', port: 8000, init: 'django-admin startproject', docs: 'https://docs.djangoproject.com/' },
  fastapi: { label: 'FastAPI', icon: 'fastapi', roles: ['api'], eco: 'python', port: 8000, docs: 'https://fastapi.tiangolo.com/' },
  flask: { label: 'Flask', icon: 'flask', roles: ['api'], eco: 'python', port: 5000, docs: 'https://flask.palletsprojects.com/' },
  'py-worker': { label: 'Python worker', icon: 'python', roles: ['worker'], eco: 'python', docs: 'https://docs.python.org/3/' },
  gin: { label: 'Gin', icon: 'gin', roles: ['api'], eco: 'go', port: 8080, docs: 'https://gin-gonic.com/docs/' },
  echo: { label: 'Echo', icon: 'go', roles: ['api'], eco: 'go', port: 8080, docs: 'https://echo.labstack.com/docs' },
  chi: { label: 'chi', icon: 'go', roles: ['api'], eco: 'go', port: 8080, docs: 'https://go-chi.io/' },
  'go-templ': { label: 'templ + htmx', icon: 'htmx', roles: ['web'], eco: 'go', server: true, port: 8080, docs: 'https://templ.guide/' },
  hugo: { label: 'Hugo', icon: 'hugo', roles: ['site'], eco: 'go', ssg: true, port: 1313, init: 'hugo new site', docs: 'https://gohugo.io/documentation/' },
  'go-worker': { label: 'Go worker', icon: 'go', roles: ['worker'], eco: 'go', docs: 'https://go.dev/doc/' },
  axum: { label: 'Axum', icon: 'rust', roles: ['api'], eco: 'rust', port: 8080, docs: 'https://docs.rs/axum/latest/axum/' },
  actix: { label: 'Actix Web', icon: 'actix', roles: ['api'], eco: 'rust', port: 8080, docs: 'https://actix.rs/docs/' },
  leptos: { label: 'Leptos', icon: 'leptos', roles: ['web'], eco: 'rust', server: true, port: 3000, init: 'cargo leptos new', docs: 'https://book.leptos.dev/' },
  'rust-worker': { label: 'Tokio worker', icon: 'rust', roles: ['worker'], eco: 'rust', docs: 'https://tokio.rs/tokio/tutorial' },
  laravel: { label: 'Laravel', icon: 'laravel', roles: ['web', 'api'], eco: 'php', server: true, cache: 'Laravel Cache', port: 8000, init: 'composer create-project laravel/laravel', docs: 'https://laravel.com/docs' },
  symfony: { label: 'Symfony', icon: 'symfony', roles: ['web', 'api'], eco: 'php', server: true, cache: 'Symfony Cache', port: 8000, init: 'symfony new', docs: 'https://symfony.com/doc/current/index.html' },
  'php-worker': { label: 'PHP worker (CLI)', icon: 'php', roles: ['worker'], eco: 'php', docs: 'https://www.php.net/manual/en/features.commandline.php' },
  'spring-boot': { label: 'Spring Boot', icon: 'springboot', roles: ['web', 'api'], eco: 'jvm', server: true, cache: 'Spring Cache', port: 8080, init: 'Spring Initializr', docs: 'https://docs.spring.io/spring-boot/' },
  ktor: { label: 'Ktor', icon: 'ktor', roles: ['api'], eco: 'jvm', port: 8080, docs: 'https://ktor.io/docs/' },
  quarkus: { label: 'Quarkus', icon: 'quarkus', roles: ['api'], eco: 'jvm', port: 8080, init: 'quarkus create app', docs: 'https://quarkus.io/guides/' },
  'jvm-worker': { label: 'JVM worker', icon: 'openjdk', roles: ['worker'], eco: 'jvm', docs: 'https://docs.spring.io/spring-boot/' },
  'aspnet-core': { label: 'ASP.NET Core', icon: 'dotnet', roles: ['api'], eco: 'dotnet', cache: 'HybridCache', port: 5000, init: 'dotnet new webapi', docs: 'https://learn.microsoft.com/aspnet/core/' },
  blazor: { label: 'Blazor', icon: 'blazor', roles: ['web'], eco: 'dotnet', server: true, cache: 'HybridCache', port: 5000, init: 'dotnet new blazor', docs: 'https://learn.microsoft.com/aspnet/core/blazor/' },
  'dotnet-worker': { label: 'Worker Service', icon: 'dotnet', roles: ['worker'], eco: 'dotnet', init: 'dotnet new worker', docs: 'https://learn.microsoft.com/dotnet/core/extensions/workers' },
  rails: { label: 'Ruby on Rails', icon: 'rubyonrails', roles: ['web', 'api'], eco: 'ruby', server: true, cache: 'Rails.cache', port: 3000, init: 'rails new', docs: 'https://guides.rubyonrails.org/' },
  sinatra: { label: 'Sinatra', icon: 'ruby', roles: ['api'], eco: 'ruby', port: 4567, docs: 'https://sinatrarb.com/documentation.html' },
  'ruby-worker': { label: 'Ruby worker', icon: 'ruby', roles: ['worker'], eco: 'ruby', docs: 'https://ruby-doc.org/' },
  flutter: { label: 'Flutter', icon: 'flutter', roles: ['mobile'], eco: 'dart', init: 'flutter create', docs: 'https://docs.flutter.dev' },
  }),

  ...slot('db', {
    postgres: { label: 'PostgreSQL', icon: 'postgresql', desc: 'Relational, server', speaks: 'sql', docs: 'https://www.postgresql.org/docs/current/' },
    mysql: { label: 'MySQL', icon: 'mysql', desc: 'Relational, server', speaks: 'sql', docs: 'https://dev.mysql.com/doc/' },
    sqlite: { label: 'SQLite', icon: 'sqlite', desc: 'Local file', speaks: 'sql', runBy: 'in-app', upkeep: ['migrations', 'backups of the database file'], docs: 'https://www.sqlite.org/docs.html' },
    mongodb: { label: 'MongoDB', icon: 'mongodb', desc: 'Documents', speaks: 'mongo', upkeep: ['indexes', 'backups'], docs: 'https://www.mongodb.com/docs/' },
  }, { runBy: 'either', env: ['DATABASE_URL'], upkeep: ['migrations', 'backups'] }),

  // Data access of the main server. `db`: the databases it works with.
  ...slot('orm', {
    prisma: { label: 'Prisma', icon: 'prisma', desc: 'Schema + migrations', eco: 'ts', db: 'any', migrate: 'Prisma Migrate', file: 'prisma/schema.prisma', docs: 'https://www.prisma.io/docs' },
    drizzle: { label: 'Drizzle', icon: 'drizzle', desc: 'Typed SQL, light', eco: 'ts', db: 'sql', migrate: 'drizzle-kit', file: 'src/db/schema.ts', docs: 'https://orm.drizzle.team/docs/overview' },
    kysely: { label: 'Kysely', desc: 'Typed query builder', eco: 'ts', db: 'sql', migrate: 'the Kysely migrator', file: 'src/db/database.ts', docs: 'https://kysely.dev/docs/intro' },
    mongoose: { label: 'Mongoose', icon: 'mongoose', desc: 'ODM', eco: 'ts', db: 'mongo', file: 'src/db/models.ts', docs: 'https://mongoosejs.com/docs/' },
    sqlalchemy: { label: 'SQLAlchemy', icon: 'sqlalchemy', desc: 'ORM + Alembic', eco: 'python', db: 'sql', notFw: ['django'], migrate: 'Alembic', file: 'alembic.ini', docs: 'https://docs.sqlalchemy.org/' },
    'django-orm': { label: 'Django ORM', icon: 'django', desc: 'Models + migrations', eco: 'python', db: 'sql', fw: ['django'], migrate: 'Django migrations', file: 'app/models.py', docs: 'https://docs.djangoproject.com/en/stable/topics/db/' },
    beanie: { label: 'Beanie', desc: 'Async ODM', eco: 'python', db: 'mongo', file: 'app/models.py', docs: 'https://beanie-odm.dev/' },
    sqlc: { label: 'sqlc', desc: 'SQL → typed Go', eco: 'go', db: 'sql', migrate: 'goose', file: 'sqlc.yaml', docs: 'https://docs.sqlc.dev/' },
    gorm: { label: 'GORM', desc: 'Full ORM', eco: 'go', db: 'sql', migrate: 'goose', file: 'internal/db/db.go', docs: 'https://gorm.io/docs/' },
    ent: { label: 'ent', desc: 'Schema as code', eco: 'go', db: 'sql', migrate: 'Atlas', file: 'ent/generate.go', docs: 'https://entgo.io/docs/getting-started' },
    'mongo-go': { label: 'MongoDB Go driver', icon: 'mongodb', desc: 'Official driver', eco: 'go', db: 'mongo', file: 'internal/db/db.go', docs: 'https://www.mongodb.com/docs/drivers/go/current/' },
    sqlx: { label: 'SQLx', icon: 'rust', desc: 'SQL checked at compile time', eco: 'rust', db: 'sql', migrate: 'sqlx migrate', file: 'migrations/0001_init.sql', docs: 'https://docs.rs/sqlx/latest/sqlx/' },
    diesel: { label: 'Diesel', desc: 'Sync ORM', eco: 'rust', db: 'sql', migrate: 'Diesel migrations', file: 'diesel.toml', docs: 'https://diesel.rs/guides/' },
    seaorm: { label: 'SeaORM', desc: 'Async ORM', eco: 'rust', db: 'sql', migrate: 'sea-orm-cli', file: 'migration/Cargo.toml', docs: 'https://www.sea-ql.org/SeaORM/docs/index/' },
    'mongodb-rust': { label: 'MongoDB Rust driver', icon: 'mongodb', desc: 'Official driver', eco: 'rust', db: 'mongo', file: 'src/db.rs', docs: 'https://www.mongodb.com/docs/drivers/rust/current/' },
    eloquent: { label: 'Eloquent', icon: 'laravel', desc: 'Laravel ORM', eco: 'php', db: 'sql', fw: ['laravel'], migrate: 'Laravel migrations', file: 'config/database.php', docs: 'https://laravel.com/docs/eloquent' },
    doctrine: { label: 'Doctrine ORM', icon: 'doctrine', desc: 'Data mapper', eco: 'php', db: 'sql', migrate: 'Doctrine Migrations', file: 'config/packages/doctrine.yaml', docs: 'https://www.doctrine-project.org/projects/orm.html' },
    'doctrine-odm': { label: 'Doctrine MongoDB ODM', icon: 'doctrine', desc: 'ODM', eco: 'php', db: 'mongo', file: 'config/packages/doctrine_mongodb.yaml', docs: 'https://www.doctrine-project.org/projects/mongodb-odm.html' },
    'spring-data-jpa': { label: 'Spring Data JPA', icon: 'hibernate', desc: 'JPA + Hibernate', eco: 'jvm', db: 'sql', migrate: 'Flyway', file: 'src/main/resources/db/migration/V1__init.sql', docs: 'https://docs.spring.io/spring-data/jpa/reference/' },
    jooq: { label: 'jOOQ', desc: 'Typed SQL', eco: 'jvm', db: 'sql', migrate: 'Flyway', file: 'src/main/resources/db/migration/V1__init.sql', docs: 'https://www.jooq.org/doc/latest/manual/' },
    exposed: { label: 'Exposed', icon: 'kotlin', desc: 'Kotlin DSL', eco: 'jvm', db: 'sql', migrate: 'Flyway', file: 'src/main/resources/db/migration/V1__init.sql', docs: 'https://www.jetbrains.com/exposed/' },
    'spring-data-mongo': { label: 'Spring Data MongoDB', icon: 'spring', desc: 'Repositories', eco: 'jvm', db: 'mongo', file: 'src/main/resources/application.yml', docs: 'https://docs.spring.io/spring-data/mongodb/reference/' },
    'ef-core': { label: 'EF Core', icon: 'dotnet', desc: 'ORM + migrations', eco: 'dotnet', db: 'sql', migrate: 'EF Core migrations', file: 'Data/AppDbContext.cs', docs: 'https://learn.microsoft.com/ef/core/' },
    dapper: { label: 'Dapper', desc: 'Micro-ORM', eco: 'dotnet', db: 'sql', migrate: 'DbUp', file: 'Data/Db.cs', docs: 'https://www.learndapper.com/' },
    'mongodb-dotnet': { label: 'MongoDB .NET driver', icon: 'mongodb', desc: 'Official driver', eco: 'dotnet', db: 'mongo', file: 'Data/Mongo.cs', docs: 'https://www.mongodb.com/docs/drivers/csharp/current/' },
    'active-record': { label: 'Active Record', icon: 'rubyonrails', desc: 'Rails ORM', eco: 'ruby', db: 'sql', migrate: 'Rails migrations', file: 'config/database.yml', docs: 'https://guides.rubyonrails.org/active_record_basics.html' },
    mongoid: { label: 'Mongoid', desc: 'ODM', eco: 'ruby', db: 'mongo', file: 'config/mongoid.yml', docs: 'https://www.mongodb.com/docs/mongoid/current/' },
  }),

  ...slot('auth', {
    'better-auth': { label: 'Better Auth', icon: 'betterauth', desc: 'Self-hosted, needs a database', eco: 'ts', needsDb: true, env: ['BETTER_AUTH_SECRET', 'BETTER_AUTH_URL'], docs: 'https://www.better-auth.com/docs' },
    authjs: { label: 'Auth.js', icon: 'authdotjs', desc: 'OAuth-first, flexible', eco: 'ts', env: ['AUTH_SECRET'], docs: 'https://authjs.dev/getting-started' },
    'django-allauth': { label: 'django-allauth', icon: 'django', desc: 'Accounts + social', eco: 'python', fw: ['django'], needsDb: true, env: ['DJANGO_SECRET_KEY'], docs: 'https://docs.allauth.org/' },
    'fastapi-users': { label: 'FastAPI Users', icon: 'fastapi', desc: 'Registration, login, OAuth', eco: 'python', fw: ['fastapi'], needsDb: true, env: ['AUTH_SECRET'], docs: 'https://fastapi-users.github.io/fastapi-users/' },
    authlib: { label: 'Authlib', icon: 'python', desc: 'Generic OAuth/OIDC', eco: 'python', env: ['AUTH_SECRET'], docs: 'https://docs.authlib.org/' },
    goth: { label: 'Goth + SCS', icon: 'go', desc: 'OAuth + sessions', eco: 'go', env: ['SESSION_SECRET'], docs: 'https://github.com/markbates/goth' },
    'axum-login': { label: 'axum-login', icon: 'rust', desc: 'Sessions + auth', eco: 'rust', fw: ['axum'], env: ['SESSION_SECRET'], docs: 'https://docs.rs/axum-login/latest/axum_login/' },
    'laravel-fortify': { label: 'Fortify + Sanctum', icon: 'laravel', desc: 'Official Laravel auth', eco: 'php', fw: ['laravel'], needsDb: true, env: ['APP_KEY'], docs: 'https://laravel.com/docs/fortify' },
    'symfony-security': { label: 'Symfony Security', icon: 'symfony', desc: 'Firewall + voters', eco: 'php', fw: ['symfony'], env: ['APP_SECRET'], docs: 'https://symfony.com/doc/current/security.html' },
    'spring-security': { label: 'Spring Security', icon: 'springsecurity', desc: 'Filters + OAuth2', eco: 'jvm', fw: ['spring-boot'], env: [], docs: 'https://docs.spring.io/spring-security/reference/' },
    'aspnet-identity': { label: 'ASP.NET Identity', icon: 'dotnet', desc: 'Accounts + cookies', eco: 'dotnet', needsDb: true, env: [], docs: 'https://learn.microsoft.com/aspnet/core/security/authentication/identity' },
    devise: { label: 'Devise', icon: 'rubyonrails', desc: 'Rails default', eco: 'ruby', fw: ['rails'], needsDb: true, env: ['SECRET_KEY_BASE'], docs: 'https://github.com/heartcombo/devise' },
    rodauth: { label: 'Rodauth', icon: 'ruby', desc: 'Secure by default', eco: 'ruby', needsDb: true, env: ['SECRET_KEY_BASE'], docs: 'https://rodauth.jeremyevans.net/documentation.html' },
  }, { runBy: 'in-app', upkeep: ['the user and session tables', 'rotating the session secret'] }),
  ...slot('auth', {
    clerk: { label: 'Clerk', icon: 'clerk', desc: 'Managed, ready-made UI', ecos: ['ts', 'python', 'go', 'ruby', 'php', 'jvm', 'dotnet'], env: ['CLERK_SECRET_KEY', 'CLERK_PUBLISHABLE_KEY'], docs: 'https://clerk.com/docs' },
    workos: { label: 'WorkOS AuthKit', desc: 'Managed, enterprise SSO', ecos: ['ts', 'python', 'go', 'ruby', 'php', 'jvm', 'dotnet'], env: ['WORKOS_API_KEY', 'WORKOS_CLIENT_ID'], docs: 'https://workos.com/docs' },
    auth0: { label: 'Auth0', icon: 'auth0', desc: 'Managed, OIDC', env: ['AUTH0_DOMAIN', 'AUTH0_CLIENT_ID', 'AUTH0_CLIENT_SECRET'], docs: 'https://auth0.com/docs' },
    keycloak: { label: 'Keycloak', icon: 'keycloak', desc: 'IdP OIDC self-hosted', env: ['OIDC_ISSUER_URL', 'OIDC_CLIENT_ID', 'OIDC_CLIENT_SECRET'], runBy: 'self-hosted', upkeep: ['an identity server to run and upgrade', 'realm and client settings'], docs: 'https://www.keycloak.org/documentation' },
  }, { runBy: 'managed', provides: ['email.auth-messages'], upkeep: VENDOR_AUTH }),

  ...slot('apiLayer', {
    openapi: { label: 'REST + OpenAPI', icon: 'openapiinitiative', desc: 'Contract + generated client', docs: 'https://spec.openapis.org/oas/latest.html' },
    trpc: { label: 'tRPC', icon: 'trpc', eco: 'ts', desc: 'End-to-end types (TS)', docs: 'https://trpc.io/docs' },
    graphql: { label: 'GraphQL', icon: 'graphql', desc: 'Schema + codegen', docs: 'https://graphql.org/learn/' },
    connect: { label: 'gRPC / Connect', icon: 'protobuf', ecos: ['ts', 'go', 'rust', 'jvm', 'dotnet', 'python'], desc: 'Protobuf + clients', docs: 'https://connectrpc.com/docs/introduction' },
  }),
  ...slot('serverCache', {
    redis: { label: 'Redis', icon: 'redis', desc: 'Shared across instances', env: ['REDIS_URL'], runBy: 'either', upkeep: ['memory limits and the eviction policy'], docs: 'https://redis.io/docs/latest/', provides: ['ratelimit.shared', 'queue.backend'] },
  }),
  ...slot('clientCache', {
    'tanstack-query': { label: 'TanStack Query', icon: 'reactquery', desc: 'Dedupe, retry, invalidation', docs: 'https://tanstack.com/query/latest' },
    swr: { label: 'SWR', icon: 'swr', desc: 'Light, revalidates on focus', docs: 'https://swr.vercel.app' },
  }),
  ...slot('validation', {
    zod: { label: 'Zod', icon: 'zod', desc: 'De facto standard', eco: 'ts', docs: 'https://zod.dev' },
    valibot: { label: 'Valibot', desc: 'Modular, smaller', eco: 'ts', docs: 'https://valibot.dev' },
    pydantic: { label: 'Pydantic', icon: 'pydantic', desc: 'Typed models', eco: 'python', docs: 'https://docs.pydantic.dev/' },
    'go-validator': { label: 'validator', icon: 'go', desc: 'Struct tags', eco: 'go', docs: 'https://github.com/go-playground/validator' },
    'validator-rs': { label: 'serde + validator', icon: 'rust', desc: 'Derive macros', eco: 'rust', docs: 'https://docs.rs/validator/latest/validator/' },
    'framework-validation': { label: 'Framework validation', icon: 'php', desc: 'Form requests / constraints', eco: 'php', docs: 'https://laravel.com/docs/validation' },
    'bean-validation': { label: 'Jakarta Validation', icon: 'openjdk', desc: '@Valid annotations', eco: 'jvm', docs: 'https://beanvalidation.org/' },
    fluentvalidation: { label: 'FluentValidation', icon: 'dotnet', desc: 'Fluent rules', eco: 'dotnet', docs: 'https://docs.fluentvalidation.net/' },
    'data-annotations': { label: 'Data Annotations', icon: 'dotnet', desc: 'Native attributes', eco: 'dotnet', docs: 'https://learn.microsoft.com/aspnet/core/mvc/models/validation' },
    'active-model': { label: 'Active Model', icon: 'rubyonrails', desc: 'Rails validations', eco: 'ruby', fw: ['rails'], docs: 'https://guides.rubyonrails.org/active_record_validations.html' },
    'dry-validation': { label: 'dry-validation', icon: 'ruby', desc: 'Contracts', eco: 'ruby', docs: 'https://dry-rb.org/gems/dry-validation/' },
  }),

  // Libraries that come with an ecosystem (catalog/ecosystems): named in the prompt, never asked.
  ioredis: { label: 'ioredis', icon: 'redis' },
  'redis-py': { label: 'redis-py', icon: 'redis' },
  'go-redis': { label: 'go-redis', icon: 'redis' },
  'redis-rs': { label: 'redis-rs', icon: 'redis' },
  phpredis: { label: 'phpredis', icon: 'redis' },
  lettuce: { label: 'Lettuce', icon: 'redis' },
  'stackexchange-redis': { label: 'StackExchange.Redis', icon: 'redis' },
  'redis-rb': { label: 'redis-rb', icon: 'redis' },
  'lru-cache': { label: 'lru-cache' },
  cachetools: { label: 'cachetools' },
  ristretto: { label: 'Ristretto' },
  moka: { label: 'Moka' },
  apcu: { label: 'APCu' },
  caffeine: { label: 'Caffeine' },
  imemorycache: { label: 'IMemoryCache' },
  'memory-store': { label: 'MemoryStore' },
  pino: { label: 'pino', docs: 'https://getpino.io' },
  structlog: { label: 'structlog', icon: 'python', docs: 'https://www.structlog.org/' },
  slog: { label: 'slog', icon: 'go', docs: 'https://pkg.go.dev/log/slog' },
  'tracing-rs': { label: 'tracing', icon: 'rust', docs: 'https://docs.rs/tracing/latest/tracing/' },
  monolog: { label: 'Monolog', icon: 'php', docs: 'https://seldaek.github.io/monolog/' },
  logback: { label: 'Logback + SLF4J', icon: 'openjdk', docs: 'https://logback.qos.ch/documentation.html' },
  serilog: { label: 'Serilog', icon: 'dotnet', docs: 'https://serilog.net/' },
  'semantic-logger': { label: 'Semantic Logger', icon: 'ruby', docs: 'https://logger.rocketjob.io/' },
  ...slot('errorTracking', {
    sentry: { label: 'Sentry', releases: true, icon: 'sentry', desc: 'Errors + releases', env: ['SENTRY_DSN'], runBy: 'managed', upkeep: ['release and source map uploads', 'alert rules'], setup: 'Initialize Sentry in every app with its official SDK for that language; read `SENTRY_DSN` and stay disabled when it is unset.', docs: 'https://docs.sentry.io' },
  }),
  ...slot('tracing', {
    opentelemetry: { label: 'OpenTelemetry', short: 'OTel', icon: 'opentelemetry', desc: 'HTTP + database, OTLP', env: ['OTEL_EXPORTER_OTLP_ENDPOINT'], runBy: 'either', upkeep: ['a collector or backend that receives the traces'], setup: 'Add OpenTelemetry instrumentation for HTTP and the database in server apps; export via OTLP only when `OTEL_EXPORTER_OTLP_ENDPOINT` is set.', docs: 'https://opentelemetry.io/docs/' },
  }),

  ...slot('jobs', {
    bullmq: { label: 'BullMQ', desc: 'Queue in Redis + worker', eco: 'ts', worker: true, backend: 'redis', docs: 'https://docs.bullmq.io' },
    'pg-boss': { label: 'pg-boss', desc: 'Queue in Postgres + worker', eco: 'ts', worker: true, backend: 'postgres', docs: 'https://github.com/timgit/pg-boss' },
    celery: { label: 'Celery', icon: 'celery', desc: 'Queue in Redis + worker', eco: 'python', worker: true, backend: 'redis', docs: 'https://docs.celeryq.dev/' },
    rq: { label: 'RQ', icon: 'python', desc: 'Simple, Redis', eco: 'python', worker: true, backend: 'redis', docs: 'https://python-rq.org/docs/' },
    asynq: { label: 'Asynq', icon: 'go', desc: 'Queue in Redis', eco: 'go', worker: true, backend: 'redis', docs: 'https://github.com/hibiken/asynq' },
    river: { label: 'River', icon: 'go', desc: 'Transactional queue in Postgres', eco: 'go', worker: true, backend: 'postgres', docs: 'https://riverqueue.com/docs' },
    apalis: { label: 'Apalis', icon: 'rust', desc: 'Jobs on Tokio', eco: 'rust', worker: true, backend: 'redis', docs: 'https://docs.rs/apalis/latest/apalis/' },
    'laravel-queue': { label: 'Laravel Queues', icon: 'laravel', desc: 'Horizon + Redis', eco: 'php', fw: ['laravel'], worker: true, backend: 'redis', docs: 'https://laravel.com/docs/queues' },
    'symfony-messenger': { label: 'Symfony Messenger', icon: 'symfony', desc: 'Transports + workers', eco: 'php', fw: ['symfony'], worker: true, backend: 'db', docs: 'https://symfony.com/doc/current/messenger.html' },
    sidekiq: { label: 'Sidekiq', icon: 'ruby', desc: 'Queue in Redis + worker', eco: 'ruby', worker: true, backend: 'redis', docs: 'https://github.com/sidekiq/sidekiq/wiki' },
    'solid-queue': { label: 'Solid Queue', icon: 'rubyonrails', desc: 'Queue in the database (Rails 8)', eco: 'ruby', fw: ['rails'], worker: true, backend: 'db', docs: 'https://github.com/rails/solid_queue' },
  }, { runBy: 'in-app', env: [], upkeep: ['a worker process to run and monitor', 'failed and retried jobs'] }),
  ...slot('jobs', {
    jobrunr: { label: 'JobRunr', icon: 'openjdk', desc: 'Jobs in the database, dashboard', eco: 'jvm', backend: 'db', docs: 'https://www.jobrunr.io/en/documentation/' },
    hangfire: { label: 'Hangfire', icon: 'dotnet', desc: 'Jobs in the database, dashboard', eco: 'dotnet', backend: 'db', docs: 'https://docs.hangfire.io/' },
  }, { runBy: 'in-app', env: [], upkeep: ['failed and retried jobs', 'the jobs tables in the database'] }),
  ...slot('jobs', {
    temporal: { label: 'Temporal', icon: 'temporal', desc: 'Durable workflows', ecos: ['ts', 'python', 'go', 'jvm', 'dotnet', 'php', 'ruby'], worker: true, backend: 'temporal', env: ['TEMPORAL_ADDRESS', 'TEMPORAL_NAMESPACE'], runBy: 'either', upkeep: ['workers to run', 'workflow versioning'], docs: 'https://docs.temporal.io/' },
    inngest: { label: 'Inngest', desc: 'Durable functions', ecos: ['ts', 'python', 'go'], backend: 'managed', env: ['INNGEST_EVENT_KEY', 'INNGEST_SIGNING_KEY'], runBy: 'managed', upkeep: ['the endpoint Inngest calls to run functions', 'failed runs'], docs: 'https://www.inngest.com/docs' },
    trigger: { label: 'Trigger.dev', desc: 'Managed tasks', eco: 'ts', backend: 'managed', env: ['TRIGGER_SECRET_KEY'], runBy: 'either', upkeep: ['deploying tasks', 'failed runs'], docs: 'https://trigger.dev/docs' },
  }),
  ...slot('storage', {
    s3: { label: 'S3-compatible', icon: 'amazonwebservices', desc: 'S3, R2, MinIO…', env: ['S3_BUCKET', 'S3_REGION', 'S3_ACCESS_KEY_ID', 'S3_SECRET_ACCESS_KEY'], runBy: 'either', upkeep: ['bucket permissions and CORS'], docs: 'https://docs.aws.amazon.com/AmazonS3/latest/userguide/' },
    gcs: { label: 'Google Cloud Storage', icon: 'googlecloudstorage', desc: 'GCP buckets', env: ['GCS_BUCKET', 'GOOGLE_APPLICATION_CREDENTIALS'], runBy: 'managed', upkeep: ['bucket permissions and CORS'], docs: 'https://cloud.google.com/storage/docs' },
    'vercel-blob': { label: 'Vercel Blob', icon: 'vercel', desc: 'Built into Vercel', eco: 'ts', env: ['BLOB_READ_WRITE_TOKEN'], runBy: 'managed', upkeep: ['access rules for stored files'], docs: 'https://vercel.com/docs/vercel-blob' },
    uploadthing: { label: 'UploadThing', desc: 'Ready-made uploads', eco: 'ts', env: ['UPLOADTHING_TOKEN'], runBy: 'managed', upkeep: ['the upload route and its file rules'], docs: 'https://docs.uploadthing.com' },
  }),
  ...slot('email', {
    resend: { label: 'Resend', icon: 'resend', desc: 'Simple API', env: ['RESEND_API_KEY', 'EMAIL_FROM'], runBy: 'managed', upkeep: [SENDING_DOMAIN], docs: 'https://resend.com/docs' },
    postmark: { label: 'Postmark', desc: 'Deliverability', env: ['POSTMARK_SERVER_TOKEN', 'EMAIL_FROM'], runBy: 'managed', upkeep: [SENDING_DOMAIN], docs: 'https://postmarkapp.com/developer' },
    ses: { label: 'Amazon SES', icon: 'amazonwebservices', desc: 'AWS, inexpensive', env: ['AWS_REGION', 'AWS_ACCESS_KEY_ID', 'AWS_SECRET_ACCESS_KEY', 'EMAIL_FROM'], runBy: 'managed', upkeep: [SENDING_DOMAIN, 'bounce and complaint handling'], docs: 'https://docs.aws.amazon.com/ses/' },
    smtp: { label: 'SMTP', desc: 'Any server', env: ['SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASSWORD', 'EMAIL_FROM'], runBy: 'either', upkeep: [SENDING_DOMAIN], docs: 'https://datatracker.ietf.org/doc/html/rfc5321' },
  }),
  ...slot('payments', {
    stripe: { label: 'Stripe', icon: 'stripe', desc: 'Subscriptions + webhooks', env: ['STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET'], docs: 'https://docs.stripe.com' },
    lemonsqueezy: { label: 'Lemon Squeezy', icon: 'lemonsqueezy', desc: 'Merchant of record', env: ['LEMONSQUEEZY_API_KEY', 'LEMONSQUEEZY_WEBHOOK_SECRET'], docs: 'https://docs.lemonsqueezy.com' },
    paddle: { label: 'Paddle', icon: 'paddle', desc: 'Merchant of record', env: ['PADDLE_API_KEY', 'PADDLE_WEBHOOK_SECRET'], docs: 'https://developer.paddle.com' },
  }, { runBy: 'managed', upkeep: ['the webhook endpoint and the events it handles', 'products and prices in the dashboard'] }),

  ...slot('lint', {
    biome: { label: 'Biome', icon: 'biome', desc: 'One tool', eco: 'ts', file: 'biome.json', cmd: (x) => `${x.run} lint`, setup: 'Add a root `biome.json` covering every TypeScript workspace.', docs: 'https://biomejs.dev/guides/getting-started/' },
    eslint: { label: 'ESLint + Prettier', icon: 'eslint', desc: 'Broad ecosystem', eco: 'ts', file: 'eslint.config.mjs', cmd: (x) => `${x.run} lint`, setup: 'Add a flat ESLint config and a Prettier config covering every TypeScript workspace.', docs: 'https://eslint.org/docs/latest/use/getting-started' },
    oxlint: { label: 'Oxlint', icon: 'oxc', desc: 'Very fast', eco: 'ts', file: '.oxlintrc.json', cmd: (x) => `${x.run} lint`, setup: 'Add an Oxlint config plus a formatter check covering every TypeScript workspace.', docs: 'https://oxc.rs/docs/guide/usage/linter' },
    ruff: { label: 'Ruff + mypy', icon: 'ruff', desc: 'Lint, format and types', eco: 'python', cmd: (x) => `${x.run} ruff check . && ${x.run} ruff format --check . && ${x.run} mypy .`, setup: 'Configure Ruff (lint + format) and mypy in each `pyproject.toml`.', docs: 'https://docs.astral.sh/ruff/' },
    'golangci-lint': { label: 'golangci-lint', icon: 'go', desc: 'Aggregated linters', eco: 'go', file: '.golangci.yml', cmd: 'golangci-lint run ./...', setup: 'Add `.golangci.yml` with a curated linter set and gofmt/goimports formatting.', docs: 'https://golangci-lint.run/' },
    clippy: { label: 'rustfmt + Clippy', icon: 'rust', desc: 'Language default', eco: 'rust', cmd: 'cargo fmt --check && cargo clippy --all-targets -- -D warnings', setup: 'Enforce `cargo fmt` and `cargo clippy` with warnings denied.', docs: 'https://doc.rust-lang.org/clippy/' },
    phpstan: { label: 'PHPStan + Pint', icon: 'php', desc: 'Strict static analysis', eco: 'php', file: 'phpstan.neon', cmd: 'vendor/bin/pint --test && vendor/bin/phpstan analyse', setup: 'Add Pint and PHPStan (Larastan for Laravel) at a strict level.', docs: 'https://phpstan.org/user-guide/getting-started' },
    psalm: { label: 'Psalm + PHP-CS-Fixer', icon: 'php', desc: 'Types + style', eco: 'php', file: 'psalm.xml', cmd: 'vendor/bin/php-cs-fixer check && vendor/bin/psalm', setup: 'Add Psalm and PHP-CS-Fixer.', docs: 'https://psalm.dev/docs/' },
    spotless: { label: 'Spotless', icon: 'gradle', desc: 'Formatting + lint', eco: 'jvm', cmd: (x) => x.pm === 'maven' ? './mvnw spotless:check' : './gradlew spotlessCheck', setup: 'Add Spotless (google-java-format or ktlint) to the build.', docs: 'https://github.com/diffplug/spotless' },
    'dotnet-format': { label: 'dotnet format', icon: 'dotnet', desc: 'Built-in analyzers', eco: 'dotnet', file: '.editorconfig', cmd: 'dotnet format --verify-no-changes', setup: 'Enforce `dotnet format` and the built-in analyzers through `.editorconfig`.', docs: 'https://learn.microsoft.com/dotnet/core/tools/dotnet-format' },
    rubocop: { label: 'RuboCop', icon: 'rubocop', desc: 'Style + lint', eco: 'ruby', file: '.rubocop.yml', cmd: 'bundle exec rubocop', setup: 'Add `.rubocop.yml` (with rubocop-rails for Rails apps).', docs: 'https://docs.rubocop.org/' },
    'dart-analyze': { label: 'dart analyze', icon: 'dart', desc: 'flutter_lints', eco: 'dart', file: 'analysis_options.yaml', cmd: 'flutter analyze', setup: 'Use `flutter_lints` in `analysis_options.yaml`.', docs: 'https://dart.dev/tools/analysis' },
  }),
  ...slot('test', {
    vitest: { label: 'Vitest', icon: 'vitest', desc: 'Fast, native ESM', eco: 'ts', file: 'vitest.config.ts', cmd: (x) => `${x.run} test`, docs: 'https://vitest.dev/guide/' },
    jest: { label: 'Jest', icon: 'jest', desc: 'Mature', eco: 'ts', file: 'jest.config.ts', cmd: (x) => `${x.run} test`, docs: 'https://jestjs.io/docs/getting-started' },
    'node-test': { label: 'node:test', icon: 'nodedotjs', desc: 'Zero dependencies', eco: 'ts', cmd: (x) => `${x.run} test`, docs: 'https://nodejs.org/api/test.html' },
    pytest: { label: 'pytest', icon: 'pytest', desc: 'Fixtures, plugins', eco: 'python', cmd: (x) => `${x.run} pytest`, docs: 'https://docs.pytest.org/' },
    'go-test': { label: 'go test', icon: 'go', desc: 'testing package', eco: 'go', cmd: 'go test ./...', docs: 'https://pkg.go.dev/testing' },
    'cargo-test': { label: 'cargo test', icon: 'rust', desc: 'Built in', eco: 'rust', cmd: 'cargo test', docs: 'https://doc.rust-lang.org/cargo/commands/cargo-test.html' },
    nextest: { label: 'cargo-nextest', icon: 'rust', desc: 'Faster, isolated', eco: 'rust', cmd: 'cargo nextest run', docs: 'https://nexte.st/' },
    pest: { label: 'Pest', icon: 'php', desc: 'Expressive', eco: 'php', file: 'phpunit.xml', cmd: 'vendor/bin/pest', docs: 'https://pestphp.com/docs' },
    phpunit: { label: 'PHPUnit', icon: 'php', desc: 'Classic', eco: 'php', file: 'phpunit.xml', cmd: 'vendor/bin/phpunit', docs: 'https://docs.phpunit.de/' },
    junit: { label: 'JUnit 5', icon: 'junit5', desc: 'JVM standard', eco: 'jvm', cmd: (x) => x.pm === 'maven' ? './mvnw test' : './gradlew test', docs: 'https://junit.org/junit5/docs/current/user-guide/' },
    xunit: { label: 'xUnit', icon: 'dotnet', desc: 'Modern default', eco: 'dotnet', cmd: 'dotnet test', docs: 'https://xunit.net/' },
    nunit: { label: 'NUnit', icon: 'dotnet', desc: 'Classic', eco: 'dotnet', cmd: 'dotnet test', docs: 'https://docs.nunit.org/' },
    rspec: { label: 'RSpec', icon: 'ruby', desc: 'BDD', eco: 'ruby', cmd: 'bundle exec rspec', docs: 'https://rspec.info/' },
    minitest: { label: 'Minitest', icon: 'ruby', desc: 'Rails default', eco: 'ruby', cmd: 'bin/rails test', docs: 'https://github.com/minitest/minitest' },
    'flutter-test': { label: 'flutter test', icon: 'flutter', desc: 'Widget + unit', eco: 'dart', cmd: 'flutter test', docs: 'https://docs.flutter.dev/testing/overview' },
  }),
  ...slot('e2e', {
    playwright: { label: 'Playwright', icon: 'playwright', desc: 'Multi-browser', file: 'playwright.config.ts', docs: 'https://playwright.dev/docs/intro' },
    cypress: { label: 'Cypress', icon: 'cypress', desc: 'Interactive runner', file: 'cypress.config.ts', docs: 'https://docs.cypress.io' },
  }),

  ...slot('ci', {
    'github-actions': { label: 'GitHub Actions', icon: 'githubactions', desc: 'Workflows in the repo', file: '.github/workflows/ci.yml', docs: 'https://docs.github.com/actions' },
    'gitlab-ci': { label: 'GitLab CI', icon: 'gitlab', desc: 'GitLab pipelines', file: '.gitlab-ci.yml', docs: 'https://docs.gitlab.com/ci/' },
  }),
  ...slot('deploy', {
    vercel: { label: 'Vercel', cdn: true, icon: 'vercel', desc: 'One project per app', docs: 'https://vercel.com/docs' },
    cloudflare: { label: 'Cloudflare', cdn: true, icon: 'cloudflare', desc: 'Workers / Pages', docs: 'https://developers.cloudflare.com/workers/' },
    fly: { label: 'Fly.io', icon: 'flydotio', desc: 'Machines close to users', docs: 'https://fly.io/docs/' },
    railway: { label: 'Railway', icon: 'railway', desc: 'Services + databases', docs: 'https://docs.railway.com' },
    render: { label: 'Render', icon: 'render', desc: 'Web services + workers', docs: 'https://render.com/docs' },
    docker: { label: 'Docker', icon: 'docker', desc: 'One image per app', file: 'docker-compose.yml', setup: 'Add a multi-stage `Dockerfile` per application and a `docker-compose.yml` for local runs (including database/Redis if selected).', docs: 'https://docs.docker.com/' },
    kubernetes: { label: 'Kubernetes', icon: 'kubernetes', desc: 'Manifests / Helm', file: 'deploy/kustomization.yaml', setup: 'Add a Dockerfile per application and Kubernetes manifests (or a Helm chart) under `deploy/`; do not apply them to any cluster.', docs: 'https://kubernetes.io/docs/home/' },
  }),

  typescript: { label: 'TypeScript', icon: 'typescript', kind: 'tooling', docs: 'https://www.typescriptlang.org/tsconfig/' },

  // Pieces of an architecture document that the form does not ask for.
  'http-cache': { kind: 'cache', label: 'CDN / HTTP cache', provides: ['cache.read', 'cache.edge'], runBy: 'either', env: [], upkeep: ['cache rules and invalidation'] },
  supabase: { kind: 'platform', label: 'Supabase', icon: 'supabase', docs: 'https://supabase.com/docs' },
  'supabase-auth': { kind: 'auth', label: 'Supabase Auth', icon: 'supabase', provides: ['auth.sessions', 'auth.oauth', 'auth.magic-link', 'email.auth-messages'], runBy: 'managed', upkeep: VENDOR_AUTH, docs: 'https://supabase.com/docs/guides/auth' },
  'supabase-realtime': { kind: 'realtime', label: 'Supabase Realtime', icon: 'supabase', provides: ['realtime.broadcast', 'realtime.db-changes'], runBy: 'managed', upkeep: ['channel and table authorization (RLS)'], docs: 'https://supabase.com/docs/guides/realtime' },
  'supabase-storage': { kind: 'storage', label: 'Supabase Storage', icon: 'supabase', provides: ['storage.files'], runBy: 'managed', upkeep: ['storage policies'], docs: 'https://supabase.com/docs/guides/storage' },
  firebase: { kind: 'platform', label: 'Firebase', icon: 'firebase', docs: 'https://firebase.google.com/docs' },
  'firebase-auth': { kind: 'auth', label: 'Firebase Authentication', icon: 'firebase', provides: ['auth.sessions', 'auth.oauth', 'auth.magic-link', 'email.auth-messages'], runBy: 'managed', env: ['GOOGLE_APPLICATION_CREDENTIALS'], upkeep: VENDOR_AUTH },
  firestore: { kind: 'database', label: 'Cloud Firestore', icon: 'firebase', provides: ['persistence', 'realtime.db-changes'], runBy: 'managed', env: ['GOOGLE_APPLICATION_CREDENTIALS'], upkeep: ['security rules', 'composite indexes'] },
  pusher: { kind: 'realtime', label: 'Pusher Channels', icon: 'pusher', provides: ['realtime.broadcast'], runBy: 'managed', env: ['PUSHER_APP_ID', 'PUSHER_KEY', 'PUSHER_SECRET', 'PUSHER_CLUSTER'], upkeep: ['the channel authorization endpoint'], docs: 'https://pusher.com/docs/channels/' },
  ably: { kind: 'realtime', label: 'Ably', provides: ['realtime.broadcast'], runBy: 'managed', env: ['ABLY_API_KEY'], upkeep: ['the token authentication endpoint'], docs: 'https://ably.com/docs' },
  socketio: { kind: 'realtime', label: 'Socket.IO', icon: 'socketdotio', provides: ['realtime.broadcast'], runBy: 'self-hosted', env: [], upkeep: ['a long-lived server to run', 'an adapter to scale across instances'], docs: 'https://socket.io/docs/' },
  kafka: { kind: 'queue', label: 'Apache Kafka', icon: 'apachekafka', provides: ['jobs.background', 'events.stream'], runBy: 'either', env: ['KAFKA_BROKERS'], upkeep: ['topics and partitions', 'consumer groups and their lag'], docs: 'https://kafka.apache.org/documentation/' },
  meilisearch: { kind: 'search', label: 'Meilisearch', icon: 'meilisearch', provides: ['search.full-text'], runBy: 'either', env: ['MEILISEARCH_HOST', 'MEILISEARCH_API_KEY'], upkeep: ['index settings', INDEX_SYNC], docs: 'https://www.meilisearch.com/docs' },
  typesense: { kind: 'search', label: 'Typesense', provides: ['search.full-text'], runBy: 'either', env: ['TYPESENSE_HOST', 'TYPESENSE_API_KEY'], upkeep: ['collection schemas', INDEX_SYNC], docs: 'https://typesense.org/docs/' },
  opensearch: { kind: 'search', label: 'OpenSearch', icon: 'opensearch', provides: ['search.full-text'], runBy: 'either', env: ['OPENSEARCH_URL'], upkeep: ['index mappings', INDEX_SYNC, 'cluster sizing'], docs: 'https://opensearch.org/docs/' },
  'postgres-fts': { kind: 'search', label: 'Postgres full-text search', icon: 'postgresql', provides: ['search.full-text'], requires: [{ tech: 'postgres' }], runBy: 'in-app', env: [], upkeep: ['search indexes in the migrations'] },
  clickhouse: { kind: 'analytics-db', label: 'ClickHouse', icon: 'clickhouse', provides: ['analytics.olap'], runBy: 'either', env: ['CLICKHOUSE_HOST', 'CLICKHOUSE_USER', 'CLICKHOUSE_PASSWORD'], upkeep: ['table schemas', DATA_LOADS], docs: 'https://clickhouse.com/docs' },
  bigquery: { kind: 'analytics-db', label: 'BigQuery', icon: 'googlebigquery', provides: ['analytics.olap'], runBy: 'managed', env: ['GOOGLE_APPLICATION_CREDENTIALS'], upkeep: ['dataset and table schemas', DATA_LOADS], docs: 'https://cloud.google.com/bigquery/docs' },
  duckdb: { kind: 'analytics-db', label: 'DuckDB', icon: 'duckdb', provides: ['analytics.olap'], runBy: 'in-app', env: [], upkeep: ['the database file', DATA_LOADS], docs: 'https://duckdb.org/docs/' },
};

const NOT_IN_CATALOG: Partial<Technology> = {};
/** The entry of a technology; empty when the id is not in the catalog. */
export const T = (id: unknown): Partial<Technology> => (typeof id === 'string' && Object.hasOwn(TECH, id) && TECH[id]) || NOT_IN_CATALOG;

/** The entry of a technology that becomes a piece; null for a setting (ORM, validator…) or an unknown id. */
export const pieceTech = (id: string): (Technology & { kind: PieceKind }) | null => { const t = T(id); return t.kind ? t as Technology & { kind: PieceKind } : null; };

const idsWhere = (test: (t: Technology) => boolean): string[] => Object.keys(TECH).filter((id) => test(TECH[id]!));
export const techsForSlot = (slot: Slot, eco?: Eco): string[] => idsWhere((t) => t.slot === slot && (!eco || t.eco === eco));
export const techsForKind = (kind: PieceKind): string[] => idsWhere((t) => t.kind === kind).sort((a, b) => TECH[a]!.label.localeCompare(TECH[b]!.label));
export const frameworksFor = (role: AppRole, eco: Eco): string[] => idsWhere((t) => t.eco === eco && !!t.roles?.includes(role));
export const ecosForRole = (role: AppRole): Eco[] => ECOS.filter((eco) => eco === 'other' || frameworksFor(role, eco).length > 0);
