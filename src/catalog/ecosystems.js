import { code as C } from '../shared/text.ts';

const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * Everything the app knows about a language besides its technologies: its manifest (none when the toolchain is not in the
 * catalog), where a shared module goes, and the libraries the prompt names for it (ids of catalog/tech). `setup` asks for its
 * toolchain and `files` lists what that adds at the root, from {mono, several: more than one app of it in a monorepo,
 * paths: of its apps, pm, tool: the name of pm, language, project}.
 */
const ECOSYSTEMS = {
  ts: {
    label: 'TypeScript',
    icon: 'typescript',
    manifest: () => 'package.json',
    mod: (n) => `src/${n}.ts`,
    logger: 'pino',
    redis: 'ioredis',
    memory: 'lru-cache',
    env: 'a schema in the selected validation library',
    build: (x) => `${x.run} build`,
    setup: (x) => [
      x.mono
        ? `Configure ${x.tool} workspaces for ${C('apps/*')} and ${C('packages/*')}.`
        : 'Keep a single package at the repository root.',
      'Pin the Node.js version (`.nvmrc` and the `engines` field) and set the `packageManager` field.',
      'Commit the lockfile.',
    ],
    files: (x) => [
      '.nvmrc',
      ...(x.mono ? ['package.json'] : []),
      ...(x.mono && x.pm === 'pnpm' ? ['pnpm-workspace.yaml'] : []),
    ],
  },
  python: {
    label: 'Python',
    icon: 'python',
    manifest: () => 'pyproject.toml',
    mod: (n) => `app/${n}.py`,
    logger: 'structlog',
    redis: 'redis-py',
    memory: 'cachetools',
    env: 'pydantic-settings',
    build: null,
    setup: (x) => [
      `Create one ${C('pyproject.toml')} per Python app (${x.paths}) managed by ${x.tool}.`,
      'Pin the Python version (`.python-version` and `requires-python`) and commit the lockfile.',
    ],
  },
  go: {
    label: 'Go',
    icon: 'go',
    manifest: () => 'go.mod',
    mod: (n) => `internal/${n}/${n}.go`,
    logger: 'slog',
    redis: 'go-redis',
    memory: 'ristretto',
    env: 'caarlos0/env',
    build: 'go build ./...',
    setup: (x) => [
      `Initialize one Go module per Go app (${x.paths}) with a meaningful module path.`,
      ...(x.several ? ['Add a root `go.work` that includes every Go module.'] : []),
      'Pin the Go version with the `go` and `toolchain` directives.',
    ],
    files: (x) => (x.several ? ['go.work'] : []),
  },
  rust: {
    label: 'Rust',
    icon: 'rust',
    manifest: () => 'Cargo.toml',
    mod: (n) => `src/${n}.rs`,
    logger: 'tracing-rs',
    redis: 'redis-rs',
    memory: 'moka',
    env: 'envy + serde',
    build: 'cargo build --release',
    setup: (x) => [
      x.several ? 'Create a root Cargo workspace that includes every Rust crate.' : `Create the crate in ${x.paths}.`,
      'Pin the toolchain with `rust-toolchain.toml` and commit `Cargo.lock`.',
    ],
    files: (x) => (x.several ? ['Cargo.toml'] : []),
  },
  php: {
    label: 'PHP',
    icon: 'php',
    manifest: () => 'composer.json',
    mod: (n, fw) => `${fw === 'laravel' ? 'app' : 'src'}/Support/${cap(n)}.php`,
    logger: 'monolog',
    redis: 'phpredis',
    memory: 'apcu',
    env: 'the framework configuration with required keys',
    build: null,
    setup: (x) => [
      `Create ${C('composer.json')} for ${x.paths} with an explicit PHP version constraint.`,
      'Commit `composer.lock`.',
    ],
  },
  jvm: {
    label: 'JVM',
    hint: 'Java · Kotlin',
    icon: 'openjdk',
    manifest: (pm) => ({ maven: 'pom.xml', gradle: 'build.gradle.kts' })[pm],
    mod: (n, fw) => (fw === 'ktor' ? `src/main/kotlin/app/${n}/${cap(n)}.kt` : `src/main/java/app/${n}/${cap(n)}.java`),
    logger: 'logback',
    redis: 'lettuce',
    memory: 'caffeine',
    env: '@ConfigurationProperties with @Validated',
    build: (x) => (x.pm === 'maven' ? './mvnw package' : './gradlew build'),
    setup: (x) => [
      ...({
        maven: [`Use the Maven wrapper (${C('mvnw')}) in ${x.paths}.`],
        gradle: [`Use the Gradle wrapper with the Kotlin DSL in ${x.paths}.`],
      }[x.pm] || []),
      'Pin the JDK version with toolchains.',
    ],
  },
  dotnet: {
    label: '.NET',
    hint: 'C#',
    icon: 'dotnet',
    manifest: (pm, a) => `${cap(a.name)}.csproj`,
    mod: (n) => `Infrastructure/${cap(n)}.cs`,
    logger: 'serilog',
    redis: 'stackexchange-redis',
    memory: 'imemorycache',
    env: 'the Options pattern with ValidateOnStart',
    build: 'dotnet build',
    setup: () => [
      'Pin the SDK with `global.json` and add a solution file that includes every .NET project.',
      'Enable nullable reference types and treat warnings as errors in `Directory.Build.props`.',
    ],
    files: (x) => [`${cap(x.project || 'app')}.sln`, 'global.json'],
  },
  ruby: {
    label: 'Ruby',
    icon: 'ruby',
    manifest: () => 'Gemfile',
    mod: (n) => `lib/${n}.rb`,
    logger: 'semantic-logger',
    redis: 'redis-rb',
    memory: 'memory-store',
    env: 'an initializer that reads required keys with ENV.fetch',
    build: null,
    setup: () => ['Pin Ruby with `.ruby-version` and commit `Gemfile.lock`.'],
  },
  dart: {
    label: 'Dart',
    hint: 'Flutter',
    icon: 'dart',
    manifest: () => 'pubspec.yaml',
    mod: (n) => `lib/${n}.dart`,
    logger: null,
    redis: null,
    memory: null,
    env: '--dart-define values read in a single config file',
    build: null,
    setup: () => ['Pin the Flutter SDK version (document it or use `.fvmrc`) and commit `pubspec.lock`.'],
  },
  other: {
    label: 'Other',
    icon: null,
    manifest: () => null,
    mod: (n) => n,
    logger: null,
    redis: null,
    memory: null,
    env: 'the standard configuration approach of the language',
    build: null,
    setup: (x) => [
      `Use the standard package manager, project layout and version pinning of ${x.language} for ${x.paths}.`,
      'Configure its standard formatter, linter and test runner and expose them as tasks.',
    ],
  },
};

export { ECOSYSTEMS };
