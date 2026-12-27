const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
/** Per language: its manifest (none when the toolchain is not in the catalog), where a shared module goes, and the libraries the prompt names for it (ids of catalog/tech). */
const ECOSYSTEMS = {
  ts:     {label:'TypeScript', icon:'typescript', manifest:()=>'package.json', mod:n=>`src/${n}.ts`,
           logger:'pino', redis:'ioredis', memory:'lru-cache', env:'a schema in the selected validation library', build:x=>`${x.run} build`},
  python: {label:'Python', icon:'python', manifest:()=>'pyproject.toml', mod:n=>`app/${n}.py`,
           logger:'structlog', redis:'redis-py', memory:'cachetools', env:'pydantic-settings', build:null},
  go:     {label:'Go', icon:'go', manifest:()=>'go.mod', mod:n=>`internal/${n}/${n}.go`,
           logger:'slog', redis:'go-redis', memory:'ristretto', env:'caarlos0/env', build:'go build ./...'},
  rust:   {label:'Rust', icon:'rust', manifest:()=>'Cargo.toml', mod:n=>`src/${n}.rs`,
           logger:'tracing-rs', redis:'redis-rs', memory:'moka', env:'envy + serde', build:'cargo build --release'},
  php:    {label:'PHP', icon:'php', manifest:()=>'composer.json', mod:(n,fw)=>`${fw==='laravel'?'app':'src'}/Support/${cap(n)}.php`,
           logger:'monolog', redis:'phpredis', memory:'apcu', env:'the framework configuration with required keys', build:null},
  jvm:    {label:'JVM', hint:'Java · Kotlin', icon:'openjdk', manifest:pm=>({maven:'pom.xml', gradle:'build.gradle.kts'}[pm]),
           mod:(n,fw)=> fw==='ktor' ? `src/main/kotlin/app/${n}/${cap(n)}.kt` : `src/main/java/app/${n}/${cap(n)}.java`,
           logger:'logback', redis:'lettuce', memory:'caffeine', env:'@ConfigurationProperties with @Validated', build:x=>x.pm==='maven'?'./mvnw package':'./gradlew build'},
  dotnet: {label:'.NET', hint:'C#', icon:'dotnet', manifest:(pm,a)=>`${cap(a.name)}.csproj`, mod:n=>`Infrastructure/${cap(n)}.cs`,
           logger:'serilog', redis:'stackexchange-redis', memory:'imemorycache', env:'the Options pattern with ValidateOnStart', build:'dotnet build'},
  ruby:   {label:'Ruby', icon:'ruby', manifest:()=>'Gemfile', mod:n=>`lib/${n}.rb`,
           logger:'semantic-logger', redis:'redis-rb', memory:'memory-store', env:'an initializer that reads required keys with ENV.fetch', build:null},
  dart:   {label:'Dart', hint:'Flutter', icon:'dart', manifest:()=>'pubspec.yaml', mod:n=>`lib/${n}.dart`,
           logger:null, redis:null, memory:null, env:'--dart-define values read in a single config file', build:null},
  other:  {label:'Other', icon:null, manifest:()=>null, mod:n=>n, logger:null, redis:null, memory:null,
           env:'the standard configuration approach of the language', build:null},
};

export { cap, ECOSYSTEMS };
