# Bootstrap Implementation — acme

> This is the single implementation prompt produced by Architecture Planner (configuration ce84f1a9). Every PR described below is part of this one prompt.

## Objective

Bootstrap the new repository for **acme** according to the architecture decisions, the cross-cutting strategies and the PRs grouped by responsibility and dependencies strategy below. Deliver infrastructure and wiring only: no product features, sample domains, or placeholder business logic.

## 1. Project Context

- **Project:** acme
- **Description:** A SaaS platform where teams manage projects and clients.
- **Repository:** New single-package repository
- **Ecosystems:** Go

### Applications

| App | Kind | Language | Framework | Path | Dev port |
|---|---|---|---|---|---|
| `api` | API service | Go | Gin | `.` | 8080 |

### Toolchains

- **Go:** Go modules · golangci-lint · go test

### Business requirements

- [x] **[SHOULD]** Users can sign up and sign in → addressed by Clerk
  - Acceptance: Sign-up, sign-in and sign-out work, and a protected page redirects anonymous visitors to sign-in.
- [x] **[SHOULD]** Sign in with Google or GitHub → addressed by Clerk
  - Acceptance: A user can sign in with a Google or GitHub account and lands signed in.
- [x] **[SHOULD]** Data persists between sessions → addressed by PostgreSQL
  - Acceptance: Data saved by a user is the same after a reload and on another device.
- [x] **[SHOULD]** Fast reads under load → addressed by Redis
  - Acceptance: Repeated reads of the same data are served from a cache, and a write invalidates what it changed.
- [ ] **[SHOULD]** Public marketing site with SEO → **unresolved**, see Architecture Decisions
  - Acceptance: Public pages are rendered on the server or at build time and have titles, descriptions and a sitemap.
- [x] **[SHOULD]** Know when something breaks in production → addressed by Sentry
  - Acceptance: An unhandled error in production reaches the error tracker with the release and request context.
- [x] **[SHOULD]** Frequent, safe releases → addressed by GitHub Actions, go test
  - Acceptance: Every pull request runs lint, type checks and tests before it can be merged.

### Constraints

- Only the technologies listed under Confirmed selections may be added.

## 2. Architecture Decisions

### Confirmed selections

- **Go toolchain:** Go modules
- **Configuration:** —
- **API service (api):** Gin
- **Database:** PostgreSQL via sqlc
- **Shared in-memory store:** Redis
- **Authentication:** Clerk
- **Authorization:** Ownership checks
- **Server cache:** Redis
- **Errors & input validation:** validator
- **Structured logging:** slog
- **Observability:** Sentry
- **Rate limiting:** Redis rate limiter
- **Transactional email:** Resend
- **Lint & format (Go):** golangci-lint
- **Unit testing (Go):** go test
- **Git hooks:** Lefthook
- **Continuous integration:** GitHub Actions

### Cross-cutting strategies

These decisions connect the applications, data and infrastructure. Implement each one once, as a shared module, and make features use it instead of re-implementing it.

- **Authentication:** Clerk with email and password, OAuth (Google and GitHub). Sessions: managed by the provider. Enforced by an API guard in `api`.
- **Authorization:** Ownership checks; failures map to 403.
- **Server cache:** Redis, invalidated by tags in the mutating module.
- **Shared Redis:** one client shared by server cache, rate limiting.
- **Errors & validation:** validator at every boundary; semantic application errors converted once at the edge.
- **Configuration:** environment validated at startup in every app.
- **Observability:** structured logs (slog · request id), Sentry error tracking.
- **Rate limiting:** Redis sliding window shared by all instances on auth and public write endpoints.

### System flows

Use these flows as the reference for where each concern lives. Steps run top to bottom; any step may answer early.

#### Request lifecycle (read)

1. **Client: HTTP client** (partners, integrations)
   - Passes through.
2. **API: api** (Gin)
   - Rate limiting runs first on auth and public write endpoints and answers 429 with Retry-After.
   - Every external input is validated with validator; invalid input gets 400.
   - The session is verified on the server before any data is read or written; callers are never trusted.
   - Authorization (ownership checks) is checked before any data access.
   - Reads go through the server cache (Redis); a hit returns without touching the database.
   - Application errors are converted to HTTP/RPC errors exactly once at the boundary; internals never leak.
3. **Data: PostgreSQL** (via sqlc)
   - Server modules read and write PostgreSQL through sqlc with explicit selects.
   - One shared Redis client backs server cache, rate limiting.

Outside the request:
- **External services: Integrations**
  - Transactional email is sent through Resend from one module.

#### Write path & invalidation

1. **Client: HTTP client** (partners, integrations)
   - Passes through.
2. **API: api** (Gin)
   - Rate limiting runs first on auth and public write endpoints and answers 429 with Retry-After.
   - Every external input is validated with validator; invalid input gets 400.
   - The session is verified on the server before any data is read or written; callers are never trusted.
   - Authorization (ownership checks) is checked before any data access.
   - Application errors are converted to HTTP/RPC errors exactly once at the boundary; internals never leak.
3. **Data: PostgreSQL** (via sqlc)
   - Writes that change several rows run inside one transaction.
   - Unique-constraint violations become a CONFLICT application error (409).
4. **Invalidation: Caches** (by tags)
   - The mutating module invalidates the cache tags it affected, right after commit.

Outside the request:
- **After commit: Side effects**
  - Confirmation emails go through Resend.

#### Sign-in & session

1. **User: HTTP client** (partners, integrations)
   - Users can sign in with email and password.
   - Users can sign in with OAuth (Google and GitHub).
2. **Managed provider: Clerk** (outside the app)
   - Sign-in and sign-up endpoints are rate limited.
   - OAuth uses the authorization code flow with state and PKCE.
   - Invalid credentials return 401 without revealing which part was wrong.
3. **Session: Provider session** (created at sign-in)
   - The provider issues and rotates the session.
   - The server only verifies the session token.
4. **Next requests: api** (API guard)
   - Every protected request verifies the session on the server.
   - Authorization (ownership checks) is checked before data access.
5. **Sign-out: Sign-out** (revocation)
   - Sign-out and revocation happen at the provider.

#### Delivery pipeline

1. **Local: Commit** (Lefthook)
   - Pre-commit hooks lint staged files.
2. **Review: Pull request** (GitHub Actions)
   - Passes through.
3. **CI: GitHub Actions** (parallel jobs)
   - Go lint and format checks run.
   - Go tests run.
   - A failing job blocks the merge.
4. **Main branch: Merge** (main)
   - Passes through.
5. **Deploy: To decide** (pending decision)
   - The deployment target is unresolved; no hosting is configured.

- **Across every flow:** Every step emits logs, Sentry signals correlated by request id.
- **Across every flow:** Configuration is validated at startup; apps fail fast on missing variables.

### Explicit exclusions

- No background job system.
- No file storage.
- No payments.
- No distributed tracing.

### Unresolved decisions

- **Public marketing site:** required by “Public marketing site with SEO”, but nothing was selected. Do not pick a technology on your own; document the gap and report it.
- **Deployment target:** deferred. Hosting is chosen once the first version runs end to end. Reopen when: The first version is ready for real users. Do not configure any hosting or deployment.

## 3. Implementation Strategy

- **Strategy:** PRs grouped by responsibility and dependencies, 7 PRs in total.
- **Sequence:** PR 1 → PR 2 → {PR 3, PR 5, PR 6} → {PR 4, PR 7}
- **Dependencies:**
  - PR 1 — Repository Foundation: no prerequisites
  - PR 2 — Applications: depends on PR 1
  - PR 3 — Data, Identity & Access: depends on PR 2
  - PR 4 — Cross-cutting Runtime: depends on PR 3
  - PR 5 — Integrations: depends on PR 2
  - PR 6 — Quality & Testing: depends on PR 2
  - PR 7 — CI & Delivery: depends on PR 6
- **Parallelization:** PR 3, PR 5, PR 6 share their prerequisites and may be developed in parallel on separate branches. Merge them in numeric order and rebase the later ones before merging.
- **Parallelization:** PR 4, PR 7 share their prerequisites and may be developed in parallel on separate branches. Merge them in numeric order and rebase the later ones before merging.
- **Boundaries:** each PR contains only its listed scope. Work that belongs to another PR stays out, even if it is small.

## 4. Implementation Instructions

### Before you start

- Inspect the repository before changing anything: `git status`, existing manifests, configs, CI files and README.
- Consult the official documentation linked in each scope for current commands and options. Prefer official generators and CLIs over hand-written boilerplate, and use current stable versions.
- Make the smallest change that satisfies each scope. Do not refactor, rename or reformat unrelated files.

### PR 1 — Repository Foundation

**Depends on:** nothing, start here
**Scope:** Go toolchain (Go modules), Typed environment
**Out of scope:** everything assigned to other PRs.

#### Go toolchain (Go modules)

- Initialize one Go module per Go app (`.`) with a meaningful module path.
- Pin the Go version with the `go` and `toolchain` directives.
- Docs: https://go.dev/ref/mod

#### Typed environment

- Go apps parse their environment at startup with caarlos0/env and fail fast with a readable message.
- Separate server-only variables from public ones; public variables never include secrets.
- Every other scope registers its variables in the matching `.env.example` (names only).

**Also in this PR:** Save the file in **Appendix: architecture.json** as `architecture.json` at the repository root, unchanged. In the repository's instructions for agents (`AGENTS.md` at the root; create it if there is none, and point any `CLAUDE.md` or similar file to it), add the rule: every PR that adds, removes or reconnects a piece of the architecture updates `architecture.json` in the same PR.

**Validation:**
- `go mod download` succeeds on a clean checkout.
- Starting an app with a missing required variable fails with a clear message.

### PR 2 — Applications

**Depends on:** PR 1 (must be merged first)
**Scope:** api
**Out of scope:** everything assigned to other PRs.

- Scaffold `.` as a Gin api service using its official generator, then remove generated sample content.
- Expose a single `GET /health` endpoint; no domain endpoints.
- Use dev port `8080`.
- Docs: https://gin-gonic.com/docs/

**Validation:**
- `api` builds.
- `api` starts on port 8080 and `/health` returns 200.

### PR 3 — Data, Identity & Access

**Depends on:** PR 2 (must be merged first)
**Scope:** PostgreSQL, Redis, Clerk, Authorization
**Out of scope:** everything assigned to other PRs.

#### PostgreSQL

- Set up sqlc for PostgreSQL (`sqlc.yaml`) with one shared client/connection pool.
- Manage schema changes with goose; add an empty initial migration and do not invent domain tables.
- Read `DATABASE_URL` from the environment; document it in `.env.example` without a value.
- Do not provision a hosted database. A local instance (e.g. Docker Compose) may be documented, not required.
- Docs: https://www.postgresql.org/docs/current/

#### Redis

- Create `internal/redis/redis.go` with one shared Redis client (go-redis) that reads `REDIS_URL` and closes cleanly on shutdown.
- This single client is shared by: server cache, rate limiting. Do not open separate connections per feature.
- Document a local Redis service for development; do not provision hosted Redis.
- Docs: https://redis.io/docs/latest/

#### Clerk

- Integrate Clerk in `.` following its official setup guide (https://clerk.com/docs).
- Enable only these sign-in methods: email and password, OAuth (Google and GitHub). Sign-up, sign-in and sign-out only; no profile pages.
- Session lifecycle is handled by the provider; only verify it on the server.
- Protect `api` routes with an auth guard/middleware; the web app forwards the session cookie or token and never trusts client-side checks.
- This is a managed service: never create accounts or keys; leave dashboard configuration to the user.
- Document `CLERK_SECRET_KEY`, `CLERK_PUBLISHABLE_KEY` in `.env.example` without values.
- Docs: https://clerk.com/docs

#### Authorization

- Add one ownership helper used by server modules; every query on user-owned data filters by owner id.
- Authorization failures raise a FORBIDDEN application error, mapped to 403 at the boundary.

**Validation:**
- The data layer connects to a local database when one is available; otherwise report the check as skipped.
- The client connects to a local Redis when available; otherwise report the check as skipped.
- A local sign-up → sign-in → sign-out round trip works when credentials are present.
- An anonymous request to a protected route is rejected with 401 or a redirect.
- A unit test proves a user cannot read a resource they do not own or are not allowed to access.

### PR 4 — Cross-cutting Runtime

**Depends on:** PR 3 (must be merged first)
**Scope:** Server cache, Errors & input validation, Structured logging, Observability, Rate limiting
**Out of scope:** everything assigned to other PRs.

#### Server cache

- Create `internal/cache/cache.go` with a cache-aside helper (get-or-set with a TTL and a loader) backed by Redis and namespaced keys.
- Never cache per-user data under shared keys; include the user or tenant in the key when data is scoped.
- Tag cached entries and invalidate those tags in the same server module that performs the mutation.
- Docs: https://redis.io/docs/latest/

#### Errors & input validation

- Validate every external input (body, params, query, webhooks) with validator at the boundary and reject invalid input with 400.
- Create an application error type with semantic codes (NOT_FOUND, CONFLICT, FORBIDDEN, …) raised by server modules without transport dependencies.
- Convert application errors to HTTP/RPC errors exactly once at the boundary; never leak stack traces or internal messages.
- Docs: https://github.com/go-playground/validator

#### Structured logging

- Use one structured logger per server app: slog in Go; JSON in production, human-readable in development.
- Attach a request id to every log line of a request and propagate it to downstream calls.
- Never log secrets, tokens, cookies or full request bodies.
- Docs: https://pkg.go.dev/log/slog

#### Observability

- Initialize Sentry in every app with its official SDK for that language; read `SENTRY_DSN` and stay disabled when it is unset.
- Include the trace/request id in logs so errors, traces and logs can be correlated.
- Docs: https://docs.sentry.io

#### Rate limiting

- Add a sliding-window rate limiter backed by the shared Redis client.
- Apply it to authentication endpoints and public write endpoints; respond 429 with `Retry-After`.

**Validation:**
- A unit test covers hit, miss and invalidation.
- Invalid input returns 400 with field errors; an unexpected error returns a generic 500 without internals.
- Each server app logs one structured line per request with a request id.
- Apps start normally with observability variables unset.
- A test proves the limiter returns 429 after the limit is exceeded.

### PR 5 — Integrations

**Depends on:** PR 2 (must be merged first)
**Scope:** Resend
**Out of scope:** everything assigned to other PRs.

- Create `internal/email/email.go` with one send function using Resend; templates live in one folder.
- When the provider is unconfigured (development), log the email instead of sending it.
- Docs: https://resend.com/docs

**Validation:**
- A unit test asserts the development fallback logs instead of sending.

### PR 6 — Quality & Testing

**Depends on:** PR 2 (must be merged first)
**Scope:** Go lint & format (golangci-lint), Go tests (go test), Lefthook
**Out of scope:** everything assigned to other PRs.

#### Go lint & format (golangci-lint)

- Add `.golangci.yml` with a curated linter set and gofmt/goimports formatting.
- Fix only formatting in files created by this bootstrap.
- Docs: https://golangci-lint.run/

#### Go tests (go test)

- Configure go test for every Go app.
- Add one meaningful test per application; no snapshot padding.
- Docs: https://pkg.go.dev/testing

#### Lefthook

- Install Lefthook and run each ecosystem's linter on staged files at pre-commit.
- Docs: https://lefthook.dev

**Validation:**
- The linter reports zero errors.
- The test suite passes.
- A commit with a lint error is blocked locally.

### PR 7 — CI & Delivery

**Depends on:** PR 6 (must be merged first)
**Scope:** GitHub Actions
**Out of scope:** everything assigned to other PRs.

- Add `.github/workflows/ci.yml` triggered on pull/merge requests and pushes to the default branch.
- Run install, lint, type checks, unit tests, e2e and build as separate parallel jobs per ecosystem.
- Set up each toolchain with dependency caching: Go.
- Start service containers (database/Redis) only for jobs that need them.
- Reference secrets by name only and list every required secret in the completion report.
- Docs: https://docs.github.com/actions

**Validation:**
- The pipeline definition is valid.
- All jobs pass on the PR that introduces them.

## 5. Validation

### Required checks

- **Go** (`.`): `go mod download` · `golangci-lint run ./...` · `go test ./...` · `go build ./...`

### Testing expectations

- At least one meaningful test per application (go test), plus the tests listed in each scope (cache, authorization, rate limit, webhooks…).

### CI requirements

- GitHub Actions runs lint, type checks, tests and build as parallel jobs per ecosystem on every PR.
- CI must be green on the PR that introduces it before the bootstrap is considered done.

### After each PR

- Run that PR's validation list plus every check introduced by earlier PRs. Do not start a dependent PR while its prerequisites are failing.

## 6. Execution Rules

- Respect the PR strategy: one PR per section above, in dependency order.
- Complete prerequisites before dependent work.
- Do not combine independent PRs; the separation was requested.
- Do not introduce technologies that are not in Confirmed selections.
- Implement cross-cutting strategies once, as shared modules; features must use them instead of re-implementing auth checks, caching, errors or logging.
- Do not invent configuration values, credentials, tokens or URLs. Use `.env.example` with names only.
- Keep `architecture.json` current: every PR that adds, removes or reconnects a piece updates it in the same PR. It already describes the finished system, so the PRs below change it only if they deviate from it.
- Respect existing repository conventions when they conflict with defaults.
- Report blockers and unresolved decisions instead of guessing.
- Do not claim a PR was created or merged unless you actually performed that action.
- Do not assume repository write access or hosting permissions. If you cannot push or open PRs, prepare branches and describe them.

## 7. Definition of Done

### Expected final infrastructure

```text
├── .github/
│   └── workflows/
│       └── ci.yml
├── internal/
│   ├── cache/
│   │   └── cache.go
│   ├── email/
│   │   └── email.go
│   ├── env/
│   │   └── env.go
│   ├── logger/
│   │   └── logger.go
│   └── redis/
│       └── redis.go
├── .env.example
├── .gitignore
├── .golangci.yml
├── go.mod
├── lefthook.yml
├── README.md
└── sqlc.yaml
```

### Environment variables (names only)

- `DATABASE_URL`
- `REDIS_URL`
- `CLERK_SECRET_KEY`
- `CLERK_PUBLISHABLE_KEY`
- `SENTRY_DSN`
- `RESEND_API_KEY`
- `EMAIL_FROM`

### Required results

- Every required check in section 5 passes locally and in CI.
- `api` starts on port 8080.

### Documentation

- README: setup steps per ecosystem, application list with ports, available tasks, the system flows above, and every environment variable by name.
- One `.env.example` per application listing required variables without values.
- README section “Open decisions” listing every unresolved decision above.

### Completion report

Finish with a report that covers:
- Implemented infrastructure, grouped by PR or stage.
- PRs created or prepared, with links only if they exist.
- Validation results for every required check.
- Required secrets and environment variables.
- Unresolved decisions, blockers and any deviation from this prompt, with the reason.

## Appendix: architecture.json

PR 1 saves this file at the repository root. It is the architecture as it will be when every PR in this prompt is merged: the pieces built here are `existing`; deferred and rejected pieces stay `proposed`, with their decisions. Architecture Planner opens it to plan later changes.

```json
{
  "schemaVersion": 1,
  "project": { "id": "acme", "name": "acme", "description": "A SaaS platform where teams manage projects and clients.", "mode": "existing" },
  "strategies": { "authBoundary": "api-guard", "authSession": "managed", "authz": "ownership", "ciMode": "parallel", "env": "typed", "errors": "typed", "invalidation": "tags", "layout": "single", "prs": "grouped", "rateLimit": "redis", "repoType": "new", "tenancy": "single" },
  "pieces": [
    { "id": "api", "kind": "app", "tech": "gin", "status": "existing", "app": { "role": "api", "eco": "go", "path": "." }, "settings": { "logging": "structured", "orm": "sqlc", "rateLimit": "redis", "serverCache": "redis", "validation": "go-validator" } },
    { "id": "auth", "kind": "auth", "tech": "clerk", "status": "existing", "provides": ["auth.sessions", "email.auth-messages", "auth.oauth"] },
    { "id": "cache", "kind": "cache", "tech": "redis", "status": "existing" },
    { "id": "ci", "kind": "ci", "tech": "github-actions", "status": "existing" },
    { "id": "database", "kind": "database", "tech": "postgres", "status": "existing" },
    { "id": "email", "kind": "email", "tech": "resend", "status": "existing" },
    { "id": "error-tracking", "kind": "observability", "tech": "sentry", "status": "existing" },
    { "id": "git-hooks", "kind": "tooling", "tech": "lefthook", "status": "existing" },
    { "id": "hosting", "kind": "hosting", "tech": "custom", "custom": { "name": "Deployment target" }, "status": "proposed" },
    { "id": "lint-go", "kind": "tooling", "tech": "golangci-lint", "status": "existing" },
    { "id": "pm-go", "kind": "tooling", "tech": "go-modules", "status": "existing" },
    { "id": "test-go", "kind": "tooling", "tech": "go-test", "status": "existing" }
  ],
  "connections": [
    { "id": "api-authenticates-auth", "kind": "authenticates", "status": "existing", "from": "api", "to": "auth", "side": "server" },
    { "id": "api-calls-email", "kind": "calls", "status": "existing", "from": "api", "to": "email" },
    { "id": "api-publishes-error-tracking", "kind": "publishes", "status": "existing", "from": "api", "to": "error-tracking" },
    { "id": "api-reads-writes-cache", "kind": "reads-writes", "status": "existing", "from": "api", "to": "cache" },
    { "id": "api-reads-writes-database", "kind": "reads-writes", "status": "existing", "from": "api", "to": "database", "via": "sqlc" }
  ],
  "requirements": [
    { "id": "auth", "text": "Users can sign up and sign in", "source": "catalog", "catalogId": "auth", "priority": "should", "acceptance": "Sign-up, sign-in and sign-out work, and a protected page redirects anonymous visitors to sign-in." },
    { "id": "delivery", "text": "Frequent, safe releases", "source": "catalog", "catalogId": "delivery", "priority": "should", "acceptance": "Every pull request runs lint, type checks and tests before it can be merged." },
    { "id": "marketing", "text": "Public marketing site with SEO", "source": "catalog", "catalogId": "marketing", "priority": "should", "acceptance": "Public pages are rendered on the server or at build time and have titles, descriptions and a sitemap." },
    { "id": "observability", "text": "Know when something breaks in production", "source": "catalog", "catalogId": "observability", "priority": "should", "acceptance": "An unhandled error in production reaches the error tracker with the release and request context." },
    { "id": "performance", "text": "Fast reads under load", "source": "catalog", "catalogId": "performance", "priority": "should", "acceptance": "Repeated reads of the same data are served from a cache, and a write invalidates what it changed." },
    { "id": "persist", "text": "Data persists between sessions", "source": "catalog", "catalogId": "persist", "priority": "should", "acceptance": "Data saved by a user is the same after a reload and on another device." },
    { "id": "social", "text": "Sign in with Google or GitHub", "source": "catalog", "catalogId": "social", "priority": "should", "acceptance": "A user can sign in with a Google or GitHub account and lands signed in." }
  ],
  "decisions": [
    { "id": "choose-hosting", "subject": { "pieces": ["hosting"] }, "question": "Where is it deployed?", "reason": "Hosting is chosen once the first version runs end to end.", "outcome": "defer", "condition": "The first version is ready for real users." }
  ],
  "flows": []
}
```
