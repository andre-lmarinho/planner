# Bootstrap Implementation — acme

> This is the single implementation prompt produced by Architecture Planner (configuration 55c74241). Every PR described below is part of this one prompt.

## Objective

Bootstrap the new repository for **acme** according to the architecture decisions, the cross-cutting strategies and the PRs grouped by responsibility and dependencies strategy below. Deliver infrastructure and wiring only: no product features, sample domains, or placeholder business logic.

## 1. Project Context

- **Project:** acme
- **Description:** A SaaS platform where teams manage projects and clients.
- **Repository:** New single-package repository
- **Ecosystems:** TypeScript

### Applications

| App | Kind | Language | Framework | Path | Dev port |
|---|---|---|---|---|---|
| `web` | Web application | TypeScript | Next.js | `.` | 3000 |

### Toolchains

- **TypeScript:** pnpm · Biome · Vitest

### Business requirements

- [x] **[SHOULD]** Users can sign up and sign in → addressed by Better Auth
  - Acceptance: Sign-up, sign-in and sign-out work, and a protected page redirects anonymous visitors to sign-in.
- [x] **[SHOULD]** Sign in with Google or GitHub → addressed by Better Auth
  - Acceptance: A user can sign in with a Google or GitHub account and lands signed in.
- [x] **[SHOULD]** Roles and permissions → addressed by Better Auth
  - Acceptance: An action outside a user's role is refused on the server, not only hidden in the interface.
- [x] **[SHOULD]** Teams and organizations (multi-tenant) → addressed by Better Auth, PostgreSQL
  - Acceptance: A member of one organization cannot read or change another organization's data through any endpoint.
- [x] **[SHOULD]** Data persists between sessions → addressed by PostgreSQL
  - Acceptance: Data saved by a user is the same after a reload and on another device.
- [x] **[SHOULD]** Fast reads under load → addressed by CDN / HTTP cache, Next.js
  - Acceptance: Repeated reads of the same data are served from a cache, and a write invalidates what it changed.
- [x] **[SHOULD]** Users upload files → addressed by S3-compatible
  - Acceptance: A user uploads a file and downloads the same file later; the server never streams it through its own memory.
- [ ] **[SHOULD]** Background processing → **unresolved**, see Architecture Decisions
  - Acceptance: A slow task runs outside the request, is retried on failure and its result is visible when it ends.
- [x] **[SHOULD]** Transactional email → addressed by Resend
  - Acceptance: A transactional email is sent from a real provider in production and captured locally in development.
- [ ] **[SHOULD]** Billing and subscriptions → **unresolved**, see Architecture Decisions
  - Acceptance: A test payment changes the subscription state through a verified webhook, and replaying the webhook changes nothing.
- [ ] **[SHOULD]** Public marketing site with SEO → **unresolved**, see Architecture Decisions
  - Acceptance: Public pages are rendered on the server or at build time and have titles, descriptions and a sitemap.
- [ ] **[SHOULD]** Partners consume an API → **unresolved**, see Architecture Decisions
  - Acceptance: The API has a published contract and rejects calls without valid credentials.
- [ ] **[SHOULD]** Mobile app → **unresolved**, see Architecture Decisions
  - Acceptance: The mobile app builds for iOS and Android and signs in against the same backend.
- [x] **[SHOULD]** Know when something breaks in production → addressed by Sentry
  - Acceptance: An unhandled error in production reaches the error tracker with the release and request context.
- [x] **[SHOULD]** Frequent, safe releases → addressed by GitHub Actions, Vitest
  - Acceptance: Every pull request runs lint, type checks and tests before it can be merged.

### Constraints

- TypeScript with strict settings plus `noUncheckedIndexedAccess` in every TypeScript package.
- Only the technologies listed under Confirmed selections may be added.

## 2. Architecture Decisions

### Confirmed selections

- **TypeScript toolchain:** pnpm
- **TypeScript configuration:** TypeScript
- **Configuration:** —
- **Web application (web):** Next.js
- **Database:** PostgreSQL via Prisma
- **Authentication:** Better Auth
- **Authorization:** Organizations with roles
- **Tenant isolation:** Postgres row-level security
- **Web ↔ server contract:** tRPC
- **Rendering & HTTP caching:** Rendering & HTTP cache
- **Server cache:** Next.js
- **Client data cache:** TanStack Query
- **Errors & input validation:** Zod
- **Structured logging:** pino
- **Observability:** Sentry
- **Rate limiting:** In-memory rate limiter
- **File storage:** S3-compatible
- **Transactional email:** Resend
- **Lint & format (TypeScript):** Biome
- **Unit testing (TypeScript):** Vitest
- **Git hooks:** Lefthook
- **End-to-end testing:** Playwright
- **Continuous integration:** GitHub Actions
- **Deployment:** Kubernetes

### Cross-cutting strategies

These decisions connect the applications, data and infrastructure. Implement each one once, as a shared module, and make features use it instead of re-implementing it.

- **Authentication:** Better Auth with magic link, OAuth (Google and GitHub), passkeys (WebAuthn). Sessions: short-lived JWT access tokens with rotating refresh tokens. Enforced by middleware as a fast path and re-checked on the server.
- **Authorization:** Organizations with roles; failures map to 403.
- **Tenant isolation:** Postgres row-level security.
- **Rendering & HTTP caching:** hybrid static + revalidation; the CDN caches public responses with stale-while-revalidate; personalized responses are private, no-store.
- **Server cache:** Next.js data cache, invalidated by tags in the mutating module.
- **Client cache:** TanStack Query; mutations invalidate affected queries.
- **Errors & validation:** Zod at every boundary; semantic application errors converted once at the edge.
- **Configuration:** environment validated at startup in every app.
- **Observability:** structured logs (pino · request id), Sentry error tracking.
- **Rate limiting:** in-memory per instance on auth and public write endpoints.

### System flows

Use these flows as the reference for where each concern lives. Steps run top to bottom; any step may answer early.

#### Request lifecycle (read)

1. **Client: Browser** (web · Next.js)
   - TanStack Query serves cached data, dedupes in-flight requests and invalidates queries after mutations.
2. **Edge: CDN** (stale-while-revalidate)
   - The CDN serves public, non-personalized responses from cache with stale-while-revalidate; personalized responses bypass it.
   - Middleware redirects requests without a session as a fast path (not the security boundary).
3. **Web app: web** (Next.js)
   - Public pages render statically and revalidate; authenticated pages render dynamically.
   - Rate limiting runs first on auth and public write endpoints and answers 429 with Retry-After.
   - Every external input is validated with Zod; invalid input gets 400.
   - The session is verified on the server before any data is read or written; callers are never trusted.
   - Authorization (organizations with roles) is checked before any data access.
   - Reads go through the server cache (Next.js); a hit returns without touching the database.
   - Application errors are converted to HTTP/RPC errors exactly once at the boundary; internals never leak.
4. **Contract: tRPC** (in web)
   - Requests and responses are typed end to end through tRPC.
5. **Data: PostgreSQL** (via Prisma)
   - Server modules read and write PostgreSQL through Prisma with explicit selects.
   - Postgres row-level security isolates tenants inside the database.

Outside the request:
- **External services: Integrations**
  - Transactional email is sent through Resend from one module.
  - Files go directly to S3-compatible through signed URLs.

#### Write path & invalidation

1. **Client: Form / action** (web · Next.js)
   - The UI may apply an optimistic update and roll it back if the mutation fails.
2. **Contract: tRPC** (typed mutation)
   - The mutation input is typed end to end.
3. **Server: web** (Next.js)
   - Rate limiting runs first on auth and public write endpoints and answers 429 with Retry-After.
   - Every external input is validated with Zod; invalid input gets 400.
   - The session is verified on the server before any data is read or written; callers are never trusted.
   - Authorization (organizations with roles) is checked before any data access.
   - Application errors are converted to HTTP/RPC errors exactly once at the boundary; internals never leak.
4. **Data: PostgreSQL** (via Prisma)
   - Writes that change several rows run inside one transaction.
   - Unique-constraint violations become a CONFLICT application error (409).
   - Postgres row-level security isolates tenants inside the database.
5. **Invalidation: Caches** (by tags)
   - The mutating module invalidates the cache tags it affected, right after commit.
   - Public pages that show the changed data are revalidated or purged at the CDN.
   - The client invalidates the queries affected by the mutation.

Outside the request:
- **After commit: Side effects**
  - Confirmation emails go through Resend.

#### Sign-in & session

1. **User: Sign-in screen** (web · Next.js)
   - Users can sign in with magic link.
   - Users can sign in with OAuth (Google and GitHub).
   - Users can sign in with passkeys (WebAuthn).
2. **Auth library: Better Auth** (in web)
   - Sign-in and sign-up endpoints are rate limited.
   - OAuth uses the authorization code flow with state and PKCE.
   - Magic links are single-use and expire quickly.
   - Passkeys use a WebAuthn challenge bound to the origin.
   - Invalid credentials return 401 without revealing which part was wrong.
3. **Session: JWT** (created at sign-in)
   - Access tokens are short-lived.
   - Refresh tokens rotate on use and live in httpOnly cookies.
4. **Next requests: web** (middleware + recheck)
   - Every protected request verifies the session on the server.
   - Authorization (organizations with roles) is checked before data access.
5. **Sign-out: Sign-out** (revocation)
   - Signing out revokes the refresh token; the access token expires on its own.

#### Delivery pipeline

1. **Local: Commit** (Lefthook)
   - Pre-commit hooks lint staged files.
2. **Review: Pull request** (GitHub Actions)
   - Passes through.
3. **CI: GitHub Actions** (parallel jobs)
   - TypeScript lint and format checks run.
   - TypeScript typecheck runs.
   - TypeScript tests run.
   - End-to-end smoke tests run headless.
   - A failing job blocks the merge.
4. **Main branch: Merge** (main)
   - Passes through.
5. **Deploy: Kubernetes** (no automatic deploy in the bootstrap)
   - Secrets live in the hosting provider and are referenced by name.
   - Each deployment creates a Sentry release so errors map to commits.

- **Across every flow:** Every step emits logs, Sentry signals correlated by request id.
- **Across every flow:** Configuration is validated at startup; apps fail fast on missing variables.

### Explicit exclusions

- No background job system.
- No payments.
- No distributed tracing.

### Unresolved decisions

- **Background jobs:** required by “Background processing”, but nothing was selected. Do not pick a technology on your own; document the gap and report it.
- **Payments provider:** required by “Billing and subscriptions”, but nothing was selected. Do not pick a technology on your own; document the gap and report it.
- **Public marketing site:** required by “Public marketing site with SEO”, but nothing was selected. Do not pick a technology on your own; document the gap and report it.
- **Public API service:** required by “Partners consume an API”, but nothing was selected. Do not pick a technology on your own; document the gap and report it.
- **Mobile application:** required by “Mobile app”, but nothing was selected. Do not pick a technology on your own; document the gap and report it.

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
- Optional skill references: `vercel-react-best-practices`. Consult them if they are available in your environment; do not assume they are installed.
- Make the smallest change that satisfies each scope. Do not refactor, rename or reformat unrelated files.

### PR 1 — Repository Foundation

**Depends on:** nothing, start here
**Scope:** TypeScript toolchain (pnpm), TypeScript, Typed environment
**Out of scope:** everything assigned to other PRs.

#### TypeScript toolchain (pnpm)

- Keep a single package at the repository root.
- Pin the Node.js version (`.nvmrc` and the `engines` field) and set the `packageManager` field.
- Commit the lockfile.
- Docs: https://pnpm.io/workspaces

#### TypeScript

- Create a root `tsconfig.json`.
- Enable `strict`, `noUncheckedIndexedAccess` and `noImplicitOverride`.
- Add a `typecheck` script to every TypeScript app.
- Docs: https://www.typescriptlang.org/tsconfig/

#### Typed environment

- TypeScript apps parse their environment at startup with Zod schemas and fail fast with a readable message.
- Separate server-only variables from public ones; public variables never include secrets.
- Every other scope registers its variables in the matching `.env.example` (names only).

**Also in this PR:** Save the file in **Appendix: architecture.json** as `architecture.json` at the repository root, unchanged. In the repository's instructions for agents (`AGENTS.md` at the root; create it if there is none, and point any `CLAUDE.md` or similar file to it), add the rule: every PR that adds, removes or reconnects a piece of the architecture updates `architecture.json` in the same PR.

**Validation:**
- `pnpm install --frozen-lockfile` succeeds on a clean checkout.
- Typecheck passes in every TypeScript app.
- Starting an app with a missing required variable fails with a clear message.

### PR 2 — Applications

**Depends on:** PR 1 (must be merged first)
**Scope:** web
**Out of scope:** everything assigned to other PRs.

- Scaffold `.` as a Next.js web application using its official generator (`npx create-next-app@latest`), then remove generated sample content.
- Keep a minimal home screen; no product features.
- Extend the shared TypeScript preset and register `dev`, `build`, `typecheck` scripts.
- Use dev port `3000`.
- Docs: https://nextjs.org/docs

**Validation:**
- `web` builds.
- `web` starts on port 3000.

### PR 3 — Data, Identity & Access

**Depends on:** PR 2 (must be merged first)
**Scope:** PostgreSQL, Better Auth, Authorization, Tenant isolation, tRPC
**Out of scope:** everything assigned to other PRs.

#### PostgreSQL

- Set up Prisma for PostgreSQL (`prisma/schema.prisma`) with one shared client/connection pool.
- Manage schema changes with Prisma Migrate; add an empty initial migration and do not invent domain tables.
- Read `DATABASE_URL` from the environment; document it in `.env.example` without a value.
- Do not provision a hosted database. A local instance (e.g. Docker Compose) may be documented, not required.
- Docs: https://www.postgresql.org/docs/current/

#### Better Auth

- Integrate Better Auth in `.` following its official setup guide (https://www.better-auth.com/docs).
- Enable only these sign-in methods: magic link, OAuth (Google and GitHub), passkeys (WebAuthn). Sign-up, sign-in and sign-out only; no profile pages.
- Use short-lived signed access tokens (≤ 15 min) with rotating refresh tokens in httpOnly cookies; never store tokens in localStorage.
- Add middleware redirects for unauthenticated users as a fast path, and re-check the session on the server wherever data is read; middleware is not the security boundary.
- Register OAuth client ids/secrets as environment variable names only (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`).
- Send magic links through the email module from the Integrations scope; until it exists, log the link in development.
- Generate auth tables through the data layer migration flow, not by hand.
- Document `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL` in `.env.example` without values.
- Docs: https://www.better-auth.com/docs

#### Authorization

- Model organizations, memberships and roles; each request resolves an active organization and checks membership before any data access.
- Authorization failures raise a FORBIDDEN application error, mapped to 403 at the boundary.

#### Tenant isolation

- Enable Postgres row-level security on tenant-owned tables and set the current tenant per transaction from the resolved organization.

#### tRPC

- Create `src/trpc.ts` with a root router and one `health` procedure.
- Mount it in `.` and wire a typed client into `.`.
- Docs: https://trpc.io/docs

**Validation:**
- The data layer connects to a local database when one is available; otherwise report the check as skipped.
- A local sign-up → sign-in → sign-out round trip works when credentials are present.
- An anonymous request to a protected route is rejected with 401 or a redirect.
- A unit test proves a user cannot read a resource they do not own or are not allowed to access.
- A test proves a query made for tenant A never returns tenant B rows.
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

- Use Next.js data cache with explicit expirations and tags on every cached read; do not rely on implicit defaults.
- Tag cached entries and invalidate those tags in the same server module that performs the mutation.
- Docs: https://nextjs.org/docs

#### Client data cache

- Configure one TanStack Query client per app with explicit stale times and retries only for network errors.
- Add one global handler that surfaces failed mutations to the user.
- After every mutation, invalidate the affected queries; never patch unrelated cache entries.
- Docs: https://tanstack.com/query/latest

#### Errors & input validation

- Validate every external input (body, params, query, webhooks) with Zod at the boundary and reject invalid input with 400.
- Create an application error type with semantic codes (NOT_FOUND, CONFLICT, FORBIDDEN, …) raised by server modules without transport dependencies.
- Convert application errors to HTTP/RPC errors exactly once at the boundary; never leak stack traces or internal messages.
- Docs: https://zod.dev

#### Structured logging

- Use one structured logger per server app: pino in TypeScript; JSON in production, human-readable in development.
- Attach a request id to every log line of a request and propagate it to downstream calls.
- Never log secrets, tokens, cookies or full request bodies.
- Docs: https://getpino.io

#### Observability

- Initialize Sentry in every app with its official SDK for that language; read `SENTRY_DSN` and stay disabled when it is unset.
- Include the trace/request id in logs so errors, traces and logs can be correlated.
- Docs: https://docs.sentry.io

#### Rate limiting

- Add an in-memory rate limiter and document that limits are per instance.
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

**Depends on:** PR 2 (must be merged first)
**Scope:** S3-compatible, Resend
**Out of scope:** everything assigned to other PRs.

#### S3-compatible

- Create `src/storage.ts` that issues signed, expiring upload and download URLs through S3-compatible; files never stream through the server.
- Validate content type and size before issuing an upload URL.
- Docs: https://docs.aws.amazon.com/AmazonS3/latest/userguide/

#### Resend

- Create `src/email.ts` with one send function using Resend; templates live in one folder.
- When the provider is unconfigured (development), log the email instead of sending it.
- Docs: https://resend.com/docs

**Validation:**
- Signed URL generation is unit tested with a mocked client.
- A unit test asserts the development fallback logs instead of sending.

### PR 6 — Quality & Testing

**Depends on:** PR 2 (must be merged first)
**Scope:** TypeScript lint & format (Biome), TypeScript tests (Vitest), Lefthook, Playwright
**Out of scope:** everything assigned to other PRs.

#### TypeScript lint & format (Biome)

- Add a root `biome.json` covering every TypeScript workspace.
- Fix only formatting in files created by this bootstrap.
- Docs: https://biomejs.dev/guides/getting-started/

#### TypeScript tests (Vitest)

- Configure Vitest for every TypeScript app.
- Add one meaningful test per application; no snapshot padding.
- Docs: https://vitest.dev/guide/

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
- A commit with a lint error is blocked locally.
- End-to-end tests pass in headless mode.

### PR 7 — CI & Delivery

**Depends on:** PR 6 (must be merged first)
**Scope:** GitHub Actions, Kubernetes
**Out of scope:** everything assigned to other PRs.

#### GitHub Actions

- Add `.github/workflows/ci.yml` triggered on pull/merge requests and pushes to the default branch.
- Run install, lint, type checks, unit tests, e2e and build as separate parallel jobs per ecosystem.
- Set up each toolchain with dependency caching: TypeScript.
- Start service containers (database/Redis) only for jobs that need them.
- Reference secrets by name only and list every required secret in the completion report.
- Docs: https://docs.github.com/actions

#### Kubernetes

- Add a Dockerfile per application and Kubernetes manifests (or a Helm chart) under `deploy/`; do not apply them to any cluster.
- Document required environment variables per app. Do not push images or trigger deployments.
- Docs: https://kubernetes.io/docs/home/

**Validation:**
- The pipeline definition is valid.
- All jobs pass on the PR that introduces them.
- Each deployable app builds with the documented command.

## 5. Validation

### Required checks

- **TypeScript** (`.`): `pnpm install --frozen-lockfile` · `pnpm run lint` · `pnpm run typecheck` · `pnpm run test` · `pnpm run build`
- **End-to-end:** Playwright headless run.

### Testing expectations

- At least one meaningful test per application (Vitest), plus the tests listed in each scope (cache, authorization, rate limit, webhooks…).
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
├── deploy/
│   └── kustomization.yaml
├── prisma/
│   └── schema.prisma
├── src/
│   ├── email.ts
│   ├── env.ts
│   ├── logger.ts
│   ├── storage.ts
│   └── trpc.ts
├── .env.example
├── .gitignore
├── .nvmrc
├── biome.json
├── Dockerfile
├── lefthook.yml
├── package.json
├── playwright.config.ts
├── README.md
├── tsconfig.json
└── vitest.config.ts
```

### Environment variables (names only)

- `DATABASE_URL`
- `BETTER_AUTH_SECRET`
- `BETTER_AUTH_URL`
- `GOOGLE_CLIENT_ID`
- `GOOGLE_CLIENT_SECRET`
- `GITHUB_CLIENT_ID`
- `GITHUB_CLIENT_SECRET`
- `SENTRY_DSN`
- `S3_BUCKET`
- `S3_REGION`
- `S3_ACCESS_KEY_ID`
- `S3_SECRET_ACCESS_KEY`
- `RESEND_API_KEY`
- `EMAIL_FROM`

### Required results

- Every required check in section 5 passes locally and in CI.
- `web` starts on port 3000.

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
  "strategies": { "authBoundary": "middleware", "authSession": "jwt", "authz": "org", "cdn": "swr", "ciMode": "parallel", "env": "typed", "errors": "typed", "invalidation": "tags", "layout": "single", "prs": "grouped", "rateLimit": "memory", "rendering": "hybrid", "repoType": "new", "tenancy": "rls" },
  "pieces": [
    { "id": "auth", "kind": "auth", "tech": "better-auth", "status": "existing", "provides": ["auth.sessions", "auth.oauth", "auth.magic-link", "auth.passkey", "authz.roles", "authz.organizations"] },
    { "id": "cdn", "kind": "cache", "tech": "http-cache", "status": "existing" },
    { "id": "ci", "kind": "ci", "tech": "github-actions", "status": "existing" },
    { "id": "database", "kind": "database", "tech": "postgres", "status": "existing", "provides": ["persistence", "tenancy.isolation", "authz.row-level"] },
    { "id": "e2e", "kind": "tooling", "tech": "playwright", "status": "existing" },
    { "id": "email", "kind": "email", "tech": "resend", "status": "existing" },
    { "id": "error-tracking", "kind": "observability", "tech": "sentry", "status": "existing" },
    { "id": "git-hooks", "kind": "tooling", "tech": "lefthook", "status": "existing" },
    { "id": "hosting", "kind": "hosting", "tech": "kubernetes", "status": "existing" },
    { "id": "lint-ts", "kind": "tooling", "tech": "biome", "status": "existing" },
    { "id": "pm-ts", "kind": "tooling", "tech": "pnpm", "status": "existing" },
    { "id": "storage", "kind": "storage", "tech": "s3", "status": "existing" },
    { "id": "test-ts", "kind": "tooling", "tech": "vitest", "status": "existing" },
    { "id": "typescript", "kind": "tooling", "tech": "typescript", "status": "existing", "settings": { "strict": "strict" } },
    { "id": "web", "kind": "app", "tech": "nextjs", "status": "existing", "app": { "role": "web", "eco": "ts", "path": "." }, "settings": { "apiLayer": "trpc", "clientCache": "tanstack-query", "logging": "structured", "orm": "prisma", "rateLimit": "memory", "rendering": "hybrid", "serverCache": "framework", "validation": "zod" }, "provides": ["app.web", "cache.read"] }
  ],
  "connections": [
    { "id": "cdn-proxies-web", "kind": "proxies", "status": "existing", "from": "cdn", "to": "web" },
    { "id": "hosting-deploys-web", "kind": "deploys", "status": "existing", "from": "hosting", "to": "web" },
    { "id": "web-authenticates-auth", "kind": "authenticates", "status": "existing", "from": "web", "to": "auth", "side": "server" },
    { "id": "web-calls-email", "kind": "calls", "status": "existing", "from": "web", "to": "email" },
    { "id": "web-publishes-error-tracking", "kind": "publishes", "status": "existing", "from": "web", "to": "error-tracking" },
    { "id": "web-reads-writes-database", "kind": "reads-writes", "status": "existing", "from": "web", "to": "database", "via": "prisma" },
    { "id": "web-writes-storage", "kind": "writes", "status": "existing", "from": "web", "to": "storage" }
  ],
  "requirements": [
    { "id": "auth", "text": "Users can sign up and sign in", "source": "catalog", "catalogId": "auth", "priority": "should", "acceptance": "Sign-up, sign-in and sign-out work, and a protected page redirects anonymous visitors to sign-in." },
    { "id": "background", "text": "Background processing", "source": "catalog", "catalogId": "background", "priority": "should", "acceptance": "A slow task runs outside the request, is retried on failure and its result is visible when it ends." },
    { "id": "delivery", "text": "Frequent, safe releases", "source": "catalog", "catalogId": "delivery", "priority": "should", "acceptance": "Every pull request runs lint, type checks and tests before it can be merged." },
    { "id": "email", "text": "Transactional email", "source": "catalog", "catalogId": "email", "priority": "should", "acceptance": "A transactional email is sent from a real provider in production and captured locally in development." },
    { "id": "marketing", "text": "Public marketing site with SEO", "source": "catalog", "catalogId": "marketing", "priority": "should", "acceptance": "Public pages are rendered on the server or at build time and have titles, descriptions and a sitemap." },
    { "id": "mobile", "text": "Mobile app", "source": "catalog", "catalogId": "mobile", "priority": "should", "acceptance": "The mobile app builds for iOS and Android and signs in against the same backend." },
    { "id": "observability", "text": "Know when something breaks in production", "source": "catalog", "catalogId": "observability", "priority": "should", "acceptance": "An unhandled error in production reaches the error tracker with the release and request context." },
    { "id": "partners", "text": "Partners consume an API", "source": "catalog", "catalogId": "partners", "priority": "should", "acceptance": "The API has a published contract and rejects calls without valid credentials." },
    { "id": "payments", "text": "Billing and subscriptions", "source": "catalog", "catalogId": "payments", "priority": "should", "acceptance": "A test payment changes the subscription state through a verified webhook, and replaying the webhook changes nothing." },
    { "id": "performance", "text": "Fast reads under load", "source": "catalog", "catalogId": "performance", "priority": "should", "acceptance": "Repeated reads of the same data are served from a cache, and a write invalidates what it changed." },
    { "id": "persist", "text": "Data persists between sessions", "source": "catalog", "catalogId": "persist", "priority": "should", "acceptance": "Data saved by a user is the same after a reload and on another device." },
    { "id": "roles", "text": "Roles and permissions", "source": "catalog", "catalogId": "roles", "priority": "should", "acceptance": "An action outside a user's role is refused on the server, not only hidden in the interface." },
    { "id": "social", "text": "Sign in with Google or GitHub", "source": "catalog", "catalogId": "social", "priority": "should", "acceptance": "A user can sign in with a Google or GitHub account and lands signed in." },
    { "id": "teams", "text": "Teams and organizations (multi-tenant)", "source": "catalog", "catalogId": "teams", "priority": "should", "acceptance": "A member of one organization cannot read or change another organization's data through any endpoint." },
    { "id": "uploads", "text": "Users upload files", "source": "catalog", "catalogId": "uploads", "priority": "should", "acceptance": "A user uploads a file and downloads the same file later; the server never streams it through its own memory." }
  ],
  "decisions": [],
  "flows": []
}
```
