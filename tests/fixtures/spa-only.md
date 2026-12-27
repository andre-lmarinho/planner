# Bootstrap Implementation — acme

> This is the single implementation prompt produced by Architecture Planner (configuration 22a04602). Every PR described below is part of this one prompt.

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
| `web` | Web application | TypeScript | Vite + React | `.` | 5173 |

### Toolchains

- **TypeScript:** pnpm · Biome · Vitest

### Business requirements

- [ ] **[SHOULD]** Users can sign up and sign in → **unresolved**, see Architecture Decisions
  - Acceptance: Sign-up, sign-in and sign-out work, and a protected page redirects anonymous visitors to sign-in.
- [ ] **[SHOULD]** Sign in with Google or GitHub → **unresolved**, see Architecture Decisions
  - Acceptance: A user can sign in with a Google or GitHub account and lands signed in.
- [ ] **[SHOULD]** Data persists between sessions → **unresolved**, see Architecture Decisions
  - Acceptance: Data saved by a user is the same after a reload and on another device.
- [x] **[SHOULD]** Fast reads under load → addressed by CDN / HTTP cache
  - Acceptance: Repeated reads of the same data are served from a cache, and a write invalidates what it changed.
- [ ] **[SHOULD]** Public marketing site with SEO → **unresolved**, see Architecture Decisions
  - Acceptance: Public pages are rendered on the server or at build time and have titles, descriptions and a sitemap.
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
- **Web application (web):** Vite + React
- **Rendering & HTTP caching:** Rendering & HTTP cache
- **Client data cache:** TanStack Query
- **Observability:** Sentry
- **Lint & format (TypeScript):** Biome
- **Unit testing (TypeScript):** Vitest
- **Git hooks:** Lefthook
- **End-to-end testing:** Playwright
- **Continuous integration:** GitHub Actions

### Cross-cutting strategies

These decisions connect the applications, data and infrastructure. Implement each one once, as a shared module, and make features use it instead of re-implementing it.

- **Rendering & HTTP caching:** client-rendered SPA; the CDN caches public responses with stale-while-revalidate; personalized responses are private, no-store.
- **Client cache:** TanStack Query; mutations invalidate affected queries.
- **Configuration:** environment validated at startup in every app.
- **Observability:** Sentry error tracking.

### System flows

Use these flows as the reference for where each concern lives. Steps run top to bottom; any step may answer early.

#### Request lifecycle (read)

1. **Client: Browser** (web · Vite + React)
   - TanStack Query serves cached data, dedupes in-flight requests and invalidates queries after mutations.
   - The SPA renders on the client and fetches data from the server contract.
2. **Edge: CDN** (stale-while-revalidate)
   - The CDN serves public, non-personalized responses from cache with stale-while-revalidate; personalized responses bypass it.
3. **Web app: web** (Vite + React)
   - Passes through.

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
5. **Deploy: To decide** (pending decision)
   - The deployment target is unresolved; no hosting is configured.

- **Across every flow:** Every step emits Sentry signals correlated by request id.
- **Across every flow:** Configuration is validated at startup; apps fail fast on missing variables.

### Explicit exclusions

- None.

### Unresolved decisions

- **Authentication:** required by “Users can sign up and sign in”, but nothing was selected. Do not pick a technology on your own; document the gap and report it.
- **Social sign-in:** required by “Sign in with Google or GitHub”, but nothing was selected. Do not pick a technology on your own; document the gap and report it.
- **Persistence layer:** required by “Data persists between sessions”, but nothing was selected. Do not pick a technology on your own; document the gap and report it.
- **Public marketing site:** required by “Public marketing site with SEO”, but nothing was selected. Do not pick a technology on your own; document the gap and report it.
- **Deployment target:** deferred. Hosting is chosen once the first version runs end to end. Reopen when: The first version is ready for real users. Do not configure any hosting or deployment.

## 3. Implementation Strategy

- **Strategy:** PRs grouped by responsibility and dependencies, 5 PRs in total.
- **Sequence:** PR 1 → PR 2 → {PR 3, PR 4} → PR 5
- **Dependencies:**
  - PR 1 — Repository Foundation: no prerequisites
  - PR 2 — Applications: depends on PR 1
  - PR 3 — Cross-cutting Runtime: depends on PR 2
  - PR 4 — Quality & Testing: depends on PR 2
  - PR 5 — CI & Delivery: depends on PR 4
- **Parallelization:** PR 3, PR 4 share their prerequisites and may be developed in parallel on separate branches. Merge them in numeric order and rebase the later ones before merging.
- **Boundaries:** each PR contains only its listed scope. Work that belongs to another PR stays out, even if it is small.

## 4. Implementation Instructions

### Before you start

- Inspect the repository before changing anything: `git status`, existing manifests, configs, CI files and README.
- Consult the official documentation linked in each scope for current commands and options. Prefer official generators and CLIs over hand-written boilerplate, and use current stable versions.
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

- Scaffold `.` as a Vite + React web application using its official generator (`npm create vite@latest`), then remove generated sample content.
- Keep a minimal home screen; no product features.
- Extend the shared TypeScript preset and register `dev`, `build`, `typecheck` scripts.
- Use dev port `5173`.
- Docs: https://vite.dev/guide/

**Validation:**
- `web` builds.
- `web` starts on port 5173.

### PR 3 — Cross-cutting Runtime

**Depends on:** PR 2 (must be merged first)
**Scope:** Rendering & HTTP caching, Client data cache, Observability
**Out of scope:** everything assigned to other PRs.

#### Rendering & HTTP caching

- Serve the web app as a static SPA; all data comes from the server contract.
- Set `Cache-Control: public, s-maxage=…, stale-while-revalidate=…` only on public, non-personalized responses; personalized responses are `private, no-store`.
- Centralize these headers in one helper per app so the policy is visible in one place.

#### Client data cache

- Configure one TanStack Query client per app with explicit stale times and retries only for network errors.
- Add one global handler that surfaces failed mutations to the user.
- After every mutation, invalidate the affected queries; never patch unrelated cache entries.
- Docs: https://tanstack.com/query/latest

#### Observability

- Initialize Sentry in every app with its official SDK for that language; read `SENTRY_DSN` and stay disabled when it is unset.
- Docs: https://docs.sentry.io

**Validation:**
- Response headers match the policy for one public and one authenticated route.
- The provider is mounted at the app root and the app checks pass.
- Apps start normally with observability variables unset.

### PR 4 — Quality & Testing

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

### PR 5 — CI & Delivery

**Depends on:** PR 4 (must be merged first)
**Scope:** GitHub Actions
**Out of scope:** everything assigned to other PRs.

- Add `.github/workflows/ci.yml` triggered on pull/merge requests and pushes to the default branch.
- Run install, lint, type checks, unit tests, e2e and build as separate parallel jobs per ecosystem.
- Set up each toolchain with dependency caching: TypeScript.
- Reference secrets by name only and list every required secret in the completion report.
- Docs: https://docs.github.com/actions

**Validation:**
- The pipeline definition is valid.
- All jobs pass on the PR that introduces them.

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
├── src/
│   └── env.ts
├── .env.example
├── .gitignore
├── .nvmrc
├── biome.json
├── lefthook.yml
├── package.json
├── playwright.config.ts
├── README.md
├── tsconfig.json
└── vitest.config.ts
```

### Environment variables (names only)

- `SENTRY_DSN`

### Required results

- Every required check in section 5 passes locally and in CI.
- `web` starts on port 5173.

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
  "strategies": { "cdn": "swr", "ciMode": "parallel", "env": "typed", "invalidation": "tags", "layout": "single", "prs": "grouped", "rendering": "spa", "repoType": "new" },
  "pieces": [
    { "id": "cdn", "kind": "cache", "tech": "http-cache", "status": "existing" },
    { "id": "ci", "kind": "ci", "tech": "github-actions", "status": "existing" },
    { "id": "e2e", "kind": "tooling", "tech": "playwright", "status": "existing" },
    { "id": "error-tracking", "kind": "observability", "tech": "sentry", "status": "existing" },
    { "id": "git-hooks", "kind": "tooling", "tech": "lefthook", "status": "existing" },
    { "id": "hosting", "kind": "hosting", "tech": "custom", "custom": { "name": "Deployment target" }, "status": "proposed" },
    { "id": "lint-ts", "kind": "tooling", "tech": "biome", "status": "existing" },
    { "id": "pm-ts", "kind": "tooling", "tech": "pnpm", "status": "existing" },
    { "id": "test-ts", "kind": "tooling", "tech": "vitest", "status": "existing" },
    { "id": "typescript", "kind": "tooling", "tech": "typescript", "status": "existing", "settings": { "strict": "strict" } },
    { "id": "web", "kind": "app", "tech": "vite-react", "status": "existing", "app": { "role": "web", "eco": "ts", "path": "." }, "settings": { "clientCache": "tanstack-query", "rendering": "spa" } }
  ],
  "connections": [
    { "id": "cdn-proxies-web", "kind": "proxies", "status": "existing", "from": "cdn", "to": "web" }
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
