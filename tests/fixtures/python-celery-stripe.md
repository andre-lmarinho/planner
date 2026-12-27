# Bootstrap Implementation — acme

> This is the single implementation prompt produced by Architecture Planner (configuration 6357f973). Every PR described below is part of this one prompt.

## Objective

Bootstrap the new repository for **acme** according to the architecture decisions, the cross-cutting strategies and the PRs grouped by responsibility and dependencies strategy below. Deliver infrastructure and wiring only: no product features, sample domains, or placeholder business logic.

## 1. Project Context

- **Project:** acme
- **Description:** A SaaS platform where teams manage projects and clients.
- **Repository:** New monorepo · **Task orchestrator:** Task / just
- **Ecosystems:** TypeScript, Python

### Applications

| App | Kind | Language | Framework | Path | Dev port |
|---|---|---|---|---|---|
| `web` | Web application | TypeScript | Next.js | `apps/web` | 3000 |
| `api` | API service | Python | FastAPI | `apps/api` | 8000 |
| `worker` | Background worker | Python | Python worker | `apps/worker` | — |

### Toolchains

- **TypeScript:** pnpm · Biome · Vitest
- **Python:** uv · Ruff + mypy · pytest

### Business requirements

- [x] **[SHOULD]** Users can sign up and sign in → addressed by Clerk
  - Acceptance: Sign-up, sign-in and sign-out work, and a protected page redirects anonymous visitors to sign-in.
- [x] **[SHOULD]** Sign in with Google or GitHub → addressed by Clerk
  - Acceptance: A user can sign in with a Google or GitHub account and lands signed in.
- [x] **[SHOULD]** Data persists between sessions → addressed by PostgreSQL
  - Acceptance: Data saved by a user is the same after a reload and on another device.
- [x] **[SHOULD]** Fast reads under load → addressed by Redis, CDN / HTTP cache
  - Acceptance: Repeated reads of the same data are served from a cache, and a write invalidates what it changed.
- [x] **[SHOULD]** Background processing → addressed by Celery
  - Acceptance: A slow task runs outside the request, is retried on failure and its result is visible when it ends.
- [x] **[SHOULD]** Billing and subscriptions → addressed by Stripe
  - Acceptance: A test payment changes the subscription state through a verified webhook, and replaying the webhook changes nothing.
- [ ] **[SHOULD]** Public marketing site with SEO → **unresolved**, see Architecture Decisions
  - Acceptance: Public pages are rendered on the server or at build time and have titles, descriptions and a sitemap.
- [x] **[SHOULD]** Know when something breaks in production → addressed by Sentry
  - Acceptance: An unhandled error in production reaches the error tracker with the release and request context.
- [x] **[SHOULD]** Frequent, safe releases → addressed by GitHub Actions, pytest, Vitest
  - Acceptance: Every pull request runs lint, type checks and tests before it can be merged.

### Constraints

- TypeScript with strict settings plus `noUncheckedIndexedAccess` in every TypeScript package.
- Follow each ecosystem's idiomatic project layout and tooling; do not force one language's conventions onto another.
- Only the technologies listed under Confirmed selections may be added.

## 2. Architecture Decisions

### Confirmed selections

- **TypeScript toolchain:** pnpm
- **Python toolchain:** uv
- **Task orchestration:** Task / just
- **TypeScript configuration:** TypeScript
- **Configuration:** —
- **Web application (web):** Next.js
- **API service (api):** FastAPI
- **Background worker (worker):** Python worker
- **Database:** PostgreSQL via SQLAlchemy
- **Shared in-memory store:** Redis
- **Authentication:** Clerk
- **Authorization:** Ownership checks
- **Web ↔ server contract:** REST + OpenAPI
- **Rendering & HTTP caching:** Rendering & HTTP cache
- **Server cache:** Redis
- **Client data cache:** TanStack Query
- **Errors & input validation:** Pydantic
- **Structured logging:** structlog
- **Observability:** Sentry
- **Rate limiting:** Redis rate limiter
- **Background jobs:** Celery
- **Transactional email:** Resend
- **Payments:** Stripe
- **Lint & format (TypeScript):** Biome
- **Unit testing (TypeScript):** Vitest
- **Lint & format (Python):** Ruff + mypy
- **Unit testing (Python):** pytest
- **Git hooks:** Lefthook
- **End-to-end testing:** Playwright
- **Continuous integration:** GitHub Actions

### Cross-cutting strategies

These decisions connect the applications, data and infrastructure. Implement each one once, as a shared module, and make features use it instead of re-implementing it.

- **Authentication:** Clerk with email and password, OAuth (Google and GitHub). Sessions: managed by the provider. Enforced by an API guard in `api`.
- **Authorization:** Ownership checks; failures map to 403.
- **Rendering & HTTP caching:** hybrid static + revalidation; the CDN caches public responses with stale-while-revalidate; personalized responses are private, no-store.
- **Server cache:** Redis, invalidated by tags in the mutating module.
- **Client cache:** TanStack Query; mutations invalidate affected queries.
- **Shared Redis:** one client shared by server cache, rate limiting, job queues.
- **Errors & validation:** Pydantic at every boundary; semantic application errors converted once at the edge.
- **Configuration:** environment validated at startup in every app.
- **Observability:** structured logs (pino · structlog · request id), Sentry error tracking.
- **Rate limiting:** Redis sliding window shared by all instances on auth and public write endpoints.
- **Background work:** Celery; jobs are idempotent, carry ids only and are enqueued after commit.

### System flows

Use these flows as the reference for where each concern lives. Steps run top to bottom; any step may answer early.

#### Request lifecycle (read)

1. **Client: Browser** (web · Next.js)
   - TanStack Query serves cached data, dedupes in-flight requests and invalidates queries after mutations.
2. **Edge: CDN** (stale-while-revalidate)
   - The CDN serves public, non-personalized responses from cache with stale-while-revalidate; personalized responses bypass it.
3. **Web app: web** (Next.js)
   - Public pages render statically and revalidate; authenticated pages render dynamically.
   - The web app forwards the session cookie/token to the API and never trusts client-side checks.
4. **Contract: REST + OpenAPI** (web → api)
   - Requests and responses are typed end to end through REST + OpenAPI.
5. **API: api** (FastAPI)
   - Rate limiting runs first on auth and public write endpoints and answers 429 with Retry-After.
   - Every external input is validated with Pydantic; invalid input gets 400.
   - The session is verified on the server before any data is read or written; callers are never trusted.
   - Authorization (ownership checks) is checked before any data access.
   - Reads go through the server cache (Redis); a hit returns without touching the database.
   - Slow or retryable work is enqueued instead of running inside the request.
   - Application errors are converted to HTTP/RPC errors exactly once at the boundary; internals never leak.
6. **Data: PostgreSQL** (via SQLAlchemy)
   - Server modules read and write PostgreSQL through SQLAlchemy with explicit selects.
   - One shared Redis client backs server cache, rate limiting, job queues.

Outside the request:
- **Async: Celery**
  - Jobs carry ids only, are idempotent and safe to retry.
- **External services: Integrations**
  - Transactional email is sent through Resend from one module.
  - Stripe webhooks are signature-verified and processed idempotently.

#### Write path & invalidation

1. **Client: Form / action** (web · Next.js)
   - The UI may apply an optimistic update and roll it back if the mutation fails.
2. **Contract: REST + OpenAPI** (typed mutation)
   - The mutation input is typed end to end.
3. **API: api** (FastAPI)
   - Rate limiting runs first on auth and public write endpoints and answers 429 with Retry-After.
   - Every external input is validated with Pydantic; invalid input gets 400.
   - The session is verified on the server before any data is read or written; callers are never trusted.
   - Authorization (ownership checks) is checked before any data access.
   - Slow or retryable work is enqueued instead of running inside the request.
   - Application errors are converted to HTTP/RPC errors exactly once at the boundary; internals never leak.
4. **Data: PostgreSQL** (via SQLAlchemy)
   - Writes that change several rows run inside one transaction.
   - Unique-constraint violations become a CONFLICT application error (409).
5. **Invalidation: Caches** (by tags)
   - The mutating module invalidates the cache tags it affected, right after commit.
   - Public pages that show the changed data are revalidated or purged at the CDN.
   - The client invalidates the queries affected by the mutation.

Outside the request:
- **After commit: Side effects**
  - Side effects are enqueued after commit.
  - Confirmation emails go through Resend.

#### Sign-in & session

1. **User: Sign-in screen** (web · Next.js)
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

#### Background jobs

1. **Producer: api** (FastAPI)
   - Producers enqueue ids, never full records.
   - Jobs are enqueued after the database transaction commits, never before.
2. **Queue: Redis** (Celery)
   - Queued jobs survive restarts and deploys.
3. **Execution: worker** (Python worker)
   - Each job can run more than once without duplicating effects.
   - Failures retry with exponential backoff and jitter.
   - Jobs that exhaust retries move to a visible, replayable dead-letter state.

Outside the request:
- **Effects: Result**
  - Jobs write results to the database.
  - Jobs send transactional email.

#### Incoming webhooks

1. **Provider: Stripe** (signed event)
   - The provider retries delivery until it receives a 2xx response.
2. **Endpoint: api /webhooks** (FastAPI)
   - The raw request body is used for signature verification before any parsing.
   - Requests with a missing or invalid signature are rejected.
3. **Idempotency: PostgreSQL** (processed event ids)
   - Already processed event ids return 200 without side effects.
4. **Processing: Subscription** (answers 2xx fast)
   - The new subscription state is written in one transaction.
   - Slow follow-up work is enqueued.
   - Receipts go out through the email module.

#### Delivery pipeline

1. **Local: Commit** (Lefthook)
   - Pre-commit hooks lint staged files.
2. **Review: Pull request** (GitHub Actions)
   - Passes through.
3. **CI: GitHub Actions** (parallel jobs)
   - TypeScript lint and format checks run.
   - TypeScript typecheck runs.
   - TypeScript tests run.
   - Python lint and format checks run.
   - Python tests run.
   - End-to-end smoke tests run headless.
   - A failing job blocks the merge.
4. **Main branch: Merge** (main)
   - Passes through.
5. **Deploy: To decide** (pending decision)
   - The deployment target is unresolved; no hosting is configured.

- **Across every flow:** Every step emits logs, Sentry signals correlated by request id.
- **Across every flow:** Configuration is validated at startup; apps fail fast on missing variables.

### Explicit exclusions

- No file storage.
- No distributed tracing.

### Unresolved decisions

- **Public marketing site:** required by “Public marketing site with SEO”, but nothing was selected. Do not pick a technology on your own; document the gap and report it.
- **Deployment target:** deferred. Hosting is chosen once the first version runs end to end. Reopen when: The first version is ready for real users. Do not configure any hosting or deployment.

## 3. Implementation Strategy

- **Strategy:** PRs grouped by responsibility and dependencies, 7 PRs in total.
- **Sequence:** PR 1 → PR 2 → {PR 3, PR 6} → {PR 4, PR 5, PR 7}
- **Dependencies:**
  - PR 1 — Repository Foundation: no prerequisites
  - PR 2 — Applications: depends on PR 1
  - PR 3 — Data, Identity & Access: depends on PR 2
  - PR 4 — Cross-cutting Runtime: depends on PR 3
  - PR 5 — Integrations: depends on PR 3
  - PR 6 — Quality & Testing: depends on PR 2
  - PR 7 — CI & Delivery: depends on PR 6
- **Parallelization:** PR 3, PR 6 share their prerequisites and may be developed in parallel on separate branches. Merge them in numeric order and rebase the later ones before merging.
- **Parallelization:** PR 4, PR 5, PR 7 share their prerequisites and may be developed in parallel on separate branches. Merge them in numeric order and rebase the later ones before merging.
- **Boundaries:** each PR contains only its listed scope. Work that belongs to another PR stays out, even if it is small.

## 4. Implementation Instructions

### Before you start

- Inspect the repository before changing anything: `git status`, existing manifests, configs, CI files and README.
- Consult the official documentation linked in each scope for current commands and options. Prefer official generators and CLIs over hand-written boilerplate, and use current stable versions.
- Optional skill references: `vercel-react-best-practices`. Consult them if they are available in your environment; do not assume they are installed.
- Make the smallest change that satisfies each scope. Do not refactor, rename or reformat unrelated files.

### PR 1 — Repository Foundation

**Depends on:** nothing, start here
**Scope:** TypeScript toolchain (pnpm), Python toolchain (uv), Task / just, TypeScript, Typed environment
**Out of scope:** everything assigned to other PRs.

#### TypeScript toolchain (pnpm)

- Configure pnpm workspaces for `apps/*` and `packages/*`.
- Pin the Node.js version (`.nvmrc` and the `engines` field) and set the `packageManager` field.
- Commit the lockfile.
- Docs: https://pnpm.io/workspaces

#### Python toolchain (uv)

- Create one `pyproject.toml` per Python app (`apps/api`, `apps/worker`) managed by uv.
- Pin the Python version (`.python-version` and `requires-python`) and commit the lockfile.
- Docs: https://docs.astral.sh/uv/

#### Task / just

- Configure Task / just tasks for `dev`, `build`, `lint`, `test` across every app, with correct dependency ordering.
- Expose those tasks from the repository root so every app runs through the orchestrator, whatever its language.
- Leave remote caching disconnected unless credentials are provided; do not invent tokens.
- Docs: https://taskfile.dev

#### TypeScript

- Create a shared `packages/tsconfig` package with base, library and app presets.
- Enable `strict`, `noUncheckedIndexedAccess` and `noImplicitOverride`.
- Add a `typecheck` script to every TypeScript app.
- Docs: https://www.typescriptlang.org/tsconfig/

#### Typed environment

- TypeScript apps parse their environment at startup with a schema in the selected validation library and fail fast with a readable message.
- Python apps parse their environment at startup with pydantic-settings and fail fast with a readable message.
- Separate server-only variables from public ones; public variables never include secrets.
- Every other scope registers its variables in the matching `.env.example` (names only).

**Also in this PR:** Save the file in **Appendix: architecture.json** as `architecture.json` at the repository root, unchanged. In the repository's instructions for agents (`AGENTS.md` at the root; create it if there is none, and point any `CLAUDE.md` or similar file to it), add the rule: every PR that adds, removes or reconnects a piece of the architecture updates `architecture.json` in the same PR.

**Validation:**
- `pnpm install --frozen-lockfile` succeeds on a clean checkout.
- `uv sync --frozen` succeeds on a clean checkout.
- Running the root build task builds every app.
- Typecheck passes in every TypeScript app.
- Starting an app with a missing required variable fails with a clear message.

### PR 2 — Applications

**Depends on:** PR 1 (must be merged first)
**Scope:** web, api, worker
**Out of scope:** everything assigned to other PRs.

#### web — Next.js

- Scaffold `apps/web` as a Next.js web application using its official generator (`npx create-next-app@latest`), then remove generated sample content.
- Keep a minimal home screen; no product features.
- Extend the shared TypeScript preset and register `dev`, `build`, `typecheck` scripts in the task graph.
- Use dev port `3000`.
- Docs: https://nextjs.org/docs

#### api — FastAPI

- Scaffold `apps/api` as a FastAPI api service using its official generator, then remove generated sample content.
- Expose a single `GET /health` endpoint; no domain endpoints.
- Expose `dev`, `build`, `lint` and `test` tasks for `api` through Task / just.
- Use dev port `8000`.
- Docs: https://fastapi.tiangolo.com/

#### worker — Python worker

- Create `apps/worker` as a Python worker process.
- Log a ready message on start and shut down gracefully on SIGTERM; no jobs yet.
- Expose `dev`, `build`, `lint` and `test` tasks for `worker` through Task / just.
- Docs: https://docs.python.org/3/

**Validation:**
- `web` builds.
- `web` starts on port 3000.
- `api` builds.
- `api` starts on port 8000 and `/health` returns 200.
- `worker` starts and stops cleanly.

### PR 3 — Data, Identity & Access

**Depends on:** PR 2 (must be merged first)
**Scope:** PostgreSQL, Redis, Clerk, Authorization, REST + OpenAPI
**Out of scope:** everything assigned to other PRs.

#### PostgreSQL

- Set up SQLAlchemy for PostgreSQL (`apps/api/alembic.ini`) with one shared client/connection pool.
- Manage schema changes with Alembic; add an empty initial migration and do not invent domain tables.
- Read `DATABASE_URL` from the environment; document it in `.env.example` without a value.
- Do not provision a hosted database. A local instance (e.g. Docker Compose) may be documented, not required.
- Docs: https://www.postgresql.org/docs/current/

#### Redis

- Create `apps/api/app/redis.py` with one shared Redis client (redis-py) that reads `REDIS_URL` and closes cleanly on shutdown.
- This single client is shared by: server cache, rate limiting, job queues. Do not open separate connections per feature.
- Document a local Redis service for development; do not provision hosted Redis.
- Docs: https://redis.io/docs/latest/

#### Clerk

- Integrate Clerk in `apps/api` following its official setup guide (https://clerk.com/docs).
- Enable only these sign-in methods: email and password, OAuth (Google and GitHub). Sign-up, sign-in and sign-out only; no profile pages.
- Session lifecycle is handled by the provider; only verify it on the server.
- Protect `api` routes with an auth guard/middleware; the web app forwards the session cookie or token and never trusts client-side checks.
- This is a managed service: never create accounts or keys; leave dashboard configuration to the user.
- Document `CLERK_SECRET_KEY`, `CLERK_PUBLISHABLE_KEY` in `.env.example` without values.
- Docs: https://clerk.com/docs

#### Authorization

- Add one ownership helper used by server modules; every query on user-owned data filters by owner id.
- Authorization failures raise a FORBIDDEN application error, mapped to 403 at the boundary.

#### REST + OpenAPI

- Maintain an OpenAPI document for `/health` next to `apps/api` (generated from code or written spec-first, whichever is idiomatic for FastAPI).
- Generate a typed client consumed by `apps/web`; generation must be reproducible via a script.
- Docs: https://spec.openapis.org/oas/latest.html

**Validation:**
- The data layer connects to a local database when one is available; otherwise report the check as skipped.
- The client connects to a local Redis when available; otherwise report the check as skipped.
- A local sign-up → sign-in → sign-out round trip works when credentials are present.
- An anonymous request to a protected route is rejected with 401 or a redirect.
- A unit test proves a user cannot read a resource they do not own or are not allowed to access.
- `web` calls the `health` contract with full type checking.

### PR 4 — Cross-cutting Runtime

**Depends on:** PR 3 (must be merged first)
**Scope:** Rendering & HTTP caching, Server cache, Client data cache, Errors & input validation, Structured logging, Observability, Rate limiting
**Out of scope:** everything assigned to other PRs.

#### Rendering & HTTP caching

- Render public pages statically with time-based revalidation; render authenticated pages dynamically.
- Set `Cache-Control: public, s-maxage=…, stale-while-revalidate=…` only on public, non-personalized responses; personalized responses are `private, no-store`.
- Centralize these headers in one helper per app so the policy is visible in one place.

#### Server cache

- Create `apps/api/app/cache.py` with a cache-aside helper (get-or-set with a TTL and a loader) backed by Redis and namespaced keys.
- Never cache per-user data under shared keys; include the user or tenant in the key when data is scoped.
- Tag cached entries and invalidate those tags in the same server module that performs the mutation.
- Docs: https://redis.io/docs/latest/

#### Client data cache

- Configure one TanStack Query client per app with explicit stale times and retries only for network errors.
- Add one global handler that surfaces failed mutations to the user.
- After every mutation, invalidate the affected queries; never patch unrelated cache entries.
- Docs: https://tanstack.com/query/latest

#### Errors & input validation

- Validate every external input (body, params, query, webhooks) with Pydantic at the boundary and reject invalid input with 400.
- Create an application error type with semantic codes (NOT_FOUND, CONFLICT, FORBIDDEN, …) raised by server modules without transport dependencies.
- Convert application errors to HTTP/RPC errors exactly once at the boundary; never leak stack traces or internal messages.
- Docs: https://docs.pydantic.dev/

#### Structured logging

- Use one structured logger per server app: pino in TypeScript, structlog in Python; JSON in production, human-readable in development.
- Attach a request id to every log line of a request and propagate it to downstream calls.
- Never log secrets, tokens, cookies or full request bodies.
- Docs: https://www.structlog.org/

#### Observability

- Initialize Sentry in every app with its official SDK for that language; read `SENTRY_DSN` and stay disabled when it is unset.
- Include the trace/request id in logs so errors, traces and logs can be correlated.
- Docs: https://docs.sentry.io

#### Rate limiting

- Add a sliding-window rate limiter backed by the shared Redis client.
- Apply it to authentication endpoints and public write endpoints; respond 429 with `Retry-After`.

**Validation:**
- Response headers match the policy for one public and one authenticated route.
- A unit test covers hit, miss and invalidation.
- The provider is mounted at the app root and the app checks pass.
- Invalid input returns 400 with field errors; an unexpected error returns a generic 500 without internals.
- Each server app logs one structured line per request with a request id.
- Apps start normally with observability variables unset.
- A test proves the limiter returns 429 after the limit is exceeded.

### PR 5 — Integrations

**Depends on:** PR 3 (must be merged first)
**Scope:** Celery, Resend, Stripe
**Out of scope:** everything assigned to other PRs.

#### Celery

- Define jobs in `apps/api/app/jobs.py`; producers enqueue from server modules only and `worker` runs Celery to consume them.
- Jobs carry ids, not full records, are enqueued after the database transaction commits, and must be idempotent and safe to retry.
- Docs: https://docs.celeryq.dev/

#### Resend

- Create `apps/api/app/email.py` with one send function using Resend; templates live in one folder.
- When the provider is unconfigured (development), log the email instead of sending it.
- Docs: https://resend.com/docs

#### Stripe

- Add the Stripe SDK and one webhook route that verifies signatures on the raw body and stores processed event ids for idempotency.
- Do not create products, prices or checkout flows.
- Docs: https://docs.stripe.com

**Validation:**
- The job runtime starts and connects to its backend; one no-op job runs once.
- A unit test asserts the development fallback logs instead of sending.
- Webhook signature verification is unit tested; unsigned requests are rejected.

### PR 6 — Quality & Testing

**Depends on:** PR 2 (must be merged first)
**Scope:** TypeScript lint & format (Biome), TypeScript tests (Vitest), Python lint & format (Ruff + mypy), Python tests (pytest), Lefthook, Playwright
**Out of scope:** everything assigned to other PRs.

#### TypeScript lint & format (Biome)

- Add a root `biome.json` covering every TypeScript workspace.
- Fix only formatting in files created by this bootstrap.
- Docs: https://biomejs.dev/guides/getting-started/

#### TypeScript tests (Vitest)

- Configure Vitest for every TypeScript app.
- Add one meaningful test per application; no snapshot padding.
- Docs: https://vitest.dev/guide/

#### Python lint & format (Ruff + mypy)

- Configure Ruff (lint + format) and mypy in each `pyproject.toml`.
- Fix only formatting in files created by this bootstrap.
- Docs: https://docs.astral.sh/ruff/

#### Python tests (pytest)

- Configure pytest for every Python app.
- Add one meaningful test per application; no snapshot padding.
- Docs: https://docs.pytest.org/

#### Lefthook

- Install Lefthook and run each ecosystem's linter on staged files at pre-commit.
- Docs: https://lefthook.dev

#### Playwright

- Configure Playwright to start each UI application before the run.
- Add one smoke test per UI application that loads its home page.
- Add a `test:e2e` entry point.
- Docs: https://playwright.dev/docs/intro

**Validation:**
- The linter reports zero errors.
- The test suite passes.
- The linter reports zero errors.
- The test suite passes.
- A commit with a lint error is blocked locally.
- End-to-end tests pass in headless mode.

### PR 7 — CI & Delivery

**Depends on:** PR 6 (must be merged first)
**Scope:** GitHub Actions
**Out of scope:** everything assigned to other PRs.

- Add `.github/workflows/ci.yml` triggered on pull/merge requests and pushes to the default branch.
- Run install, lint, type checks, unit tests, e2e and build as separate parallel jobs per ecosystem.
- Set up each toolchain with dependency caching: TypeScript, Python.
- Start service containers (database/Redis) only for jobs that need them.
- Reference secrets by name only and list every required secret in the completion report.
- Docs: https://docs.github.com/actions

**Validation:**
- The pipeline definition is valid.
- All jobs pass on the PR that introduces them.

## 5. Validation

### Required checks

- **TypeScript** (`apps/web`): `pnpm install --frozen-lockfile` · `pnpm run lint` · `pnpm run typecheck` · `pnpm run test` · `pnpm run build`
- **Python** (`apps/api`, `apps/worker`): `uv sync --frozen` · `uv run ruff check . && uv run ruff format --check . && uv run mypy .` · `uv run pytest`
- **End-to-end:** Playwright headless run.
- **Root:** Task / just runs every app's lint, test and build tasks from the repository root.

### Testing expectations

- At least one meaningful test per application (Vitest, pytest), plus the tests listed in each scope (cache, authorization, rate limit, webhooks…).
- One Playwright smoke test per UI application, passing headless.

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
├── apps/
│   ├── api/
│   │   ├── app/
│   │   │   ├── cache.py
│   │   │   ├── email.py
│   │   │   ├── env.py
│   │   │   ├── jobs.py
│   │   │   ├── logger.py
│   │   │   └── redis.py
│   │   ├── .env.example
│   │   ├── alembic.ini
│   │   └── pyproject.toml
│   ├── web/
│   │   ├── .env.example
│   │   ├── package.json
│   │   └── tsconfig.json
│   └── worker/
│       ├── .env.example
│       └── pyproject.toml
├── packages/
│   └── tsconfig/
│       └── base.json
├── .gitignore
├── .nvmrc
├── biome.json
├── lefthook.yml
├── package.json
├── playwright.config.ts
├── pnpm-workspace.yaml
├── README.md
├── Taskfile.yml
└── vitest.config.ts
```

### Environment variables (names only)

- `DATABASE_URL`
- `REDIS_URL`
- `CLERK_SECRET_KEY`
- `CLERK_PUBLISHABLE_KEY`
- `SENTRY_DSN`
- `RESEND_API_KEY`
- `EMAIL_FROM`
- `STRIPE_SECRET_KEY`
- `STRIPE_WEBHOOK_SECRET`

### Required results

- Every required check in section 5 passes locally and in CI.
- `web` starts on port 3000.
- `api` starts on port 8000.
- `worker` starts and stops cleanly.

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
  "strategies": { "authBoundary": "api-guard", "authSession": "managed", "authz": "ownership", "cdn": "swr", "ciMode": "parallel", "env": "typed", "errors": "typed", "invalidation": "tags", "layout": "monorepo", "prs": "grouped", "rateLimit": "redis", "rendering": "hybrid", "repoType": "new", "tenancy": "single" },
  "pieces": [
    { "id": "api", "kind": "app", "tech": "fastapi", "status": "existing", "app": { "role": "api", "eco": "python", "path": "apps/api" }, "settings": { "apiLayer": "openapi", "logging": "structured", "orm": "sqlalchemy", "rateLimit": "redis", "serverCache": "redis", "validation": "pydantic" } },
    { "id": "auth", "kind": "auth", "tech": "clerk", "status": "existing", "provides": ["auth.sessions", "email.auth-messages", "auth.oauth"] },
    { "id": "cache", "kind": "cache", "tech": "redis", "status": "existing" },
    { "id": "cdn", "kind": "cache", "tech": "http-cache", "status": "existing" },
    { "id": "ci", "kind": "ci", "tech": "github-actions", "status": "existing" },
    { "id": "database", "kind": "database", "tech": "postgres", "status": "existing" },
    { "id": "e2e", "kind": "tooling", "tech": "playwright", "status": "existing" },
    { "id": "email", "kind": "email", "tech": "resend", "status": "existing" },
    { "id": "error-tracking", "kind": "observability", "tech": "sentry", "status": "existing" },
    { "id": "git-hooks", "kind": "tooling", "tech": "lefthook", "status": "existing" },
    { "id": "hosting", "kind": "hosting", "tech": "custom", "custom": { "name": "Deployment target" }, "status": "proposed" },
    { "id": "jobs", "kind": "queue", "tech": "celery", "status": "existing" },
    { "id": "lint-python", "kind": "tooling", "tech": "ruff", "status": "existing" },
    { "id": "lint-ts", "kind": "tooling", "tech": "biome", "status": "existing" },
    { "id": "monorepo", "kind": "tooling", "tech": "task", "status": "existing" },
    { "id": "payments", "kind": "payments", "tech": "stripe", "status": "existing" },
    { "id": "pm-python", "kind": "tooling", "tech": "uv", "status": "existing" },
    { "id": "pm-ts", "kind": "tooling", "tech": "pnpm", "status": "existing" },
    { "id": "test-python", "kind": "tooling", "tech": "pytest", "status": "existing" },
    { "id": "test-ts", "kind": "tooling", "tech": "vitest", "status": "existing" },
    { "id": "typescript", "kind": "tooling", "tech": "typescript", "status": "existing", "settings": { "strict": "strict" } },
    { "id": "web", "kind": "app", "tech": "nextjs", "status": "existing", "app": { "role": "web", "eco": "ts", "path": "apps/web" }, "settings": { "clientCache": "tanstack-query", "rendering": "hybrid" } },
    { "id": "worker", "kind": "app", "tech": "py-worker", "status": "existing", "app": { "role": "worker", "eco": "python", "path": "apps/worker" } }
  ],
  "connections": [
    { "id": "api-authenticates-auth", "kind": "authenticates", "status": "existing", "from": "api", "to": "auth", "side": "server" },
    { "id": "api-calls-email", "kind": "calls", "status": "existing", "from": "api", "to": "email" },
    { "id": "api-calls-payments", "kind": "calls", "status": "existing", "from": "api", "to": "payments" },
    { "id": "api-publishes-error-tracking", "kind": "publishes", "status": "existing", "from": "api", "to": "error-tracking" },
    { "id": "api-publishes-jobs", "kind": "publishes", "status": "existing", "from": "api", "to": "jobs" },
    { "id": "api-reads-writes-cache", "kind": "reads-writes", "status": "existing", "from": "api", "to": "cache" },
    { "id": "api-reads-writes-database", "kind": "reads-writes", "status": "existing", "from": "api", "to": "database", "via": "sqlalchemy" },
    { "id": "cdn-proxies-web", "kind": "proxies", "status": "existing", "from": "cdn", "to": "web" },
    { "id": "web-calls-api", "kind": "calls", "status": "existing", "from": "web", "to": "api", "via": "openapi" },
    { "id": "worker-consumes-jobs", "kind": "consumes", "status": "existing", "from": "worker", "to": "jobs" }
  ],
  "requirements": [
    { "id": "auth", "text": "Users can sign up and sign in", "source": "catalog", "catalogId": "auth", "priority": "should", "acceptance": "Sign-up, sign-in and sign-out work, and a protected page redirects anonymous visitors to sign-in." },
    { "id": "background", "text": "Background processing", "source": "catalog", "catalogId": "background", "priority": "should", "acceptance": "A slow task runs outside the request, is retried on failure and its result is visible when it ends." },
    { "id": "delivery", "text": "Frequent, safe releases", "source": "catalog", "catalogId": "delivery", "priority": "should", "acceptance": "Every pull request runs lint, type checks and tests before it can be merged." },
    { "id": "marketing", "text": "Public marketing site with SEO", "source": "catalog", "catalogId": "marketing", "priority": "should", "acceptance": "Public pages are rendered on the server or at build time and have titles, descriptions and a sitemap." },
    { "id": "observability", "text": "Know when something breaks in production", "source": "catalog", "catalogId": "observability", "priority": "should", "acceptance": "An unhandled error in production reaches the error tracker with the release and request context." },
    { "id": "payments", "text": "Billing and subscriptions", "source": "catalog", "catalogId": "payments", "priority": "should", "acceptance": "A test payment changes the subscription state through a verified webhook, and replaying the webhook changes nothing." },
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
