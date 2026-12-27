# Architecture change — Turistar

> This is the single implementation prompt produced by Architecture Planner (architecture 93a9b16e). Every PR described below is part of this one prompt.

## Objective

Change the existing **Turistar** system as described under **Changes**, and nothing else. Existing pieces are context: do not replace, upgrade or reconfigure them unless a change says so.

Open-source collaborative travel planner: itineraries, places, maps, expenses and real-time collaboration.

## 1. System context

| Piece | Kind | Technology | Status |
|---|---|---|---|
| `biome` | Tooling | Biome | existing |
| `bullmq` | Queue / jobs | BullMQ | to build |
| `carto` | External service | CARTO basemap tiles (user-specified, not in the catalog) | existing |
| `geoapify` | External service | Geoapify (user-specified, not in the catalog) | existing |
| `github-actions` | CI | GitHub Actions | existing |
| `husky` | Tooling | Husky + lint-staged | existing |
| `lighthouse` | Tooling | Lighthouse CI (user-specified, not in the catalog) | existing |
| `playwright` | Tooling | Playwright | existing |
| `pnpm` | Tooling | pnpm | existing |
| `redis` | Cache | Redis | to build |
| `supabase` | Platform | Supabase | existing |
| `supabase-auth` | Identity | Supabase Auth | existing |
| `supabase-db` | Database | PostgreSQL | existing |
| `supabase-realtime` | Real time | Supabase Realtime | existing |
| `typescript` | Tooling | TypeScript | existing |
| `vercel` | Hosting | Vercel | existing |
| `vitest` | Tooling | Vitest | existing |
| `web` | Application | Next.js · web · ts | existing |
| `wikidata` | External service | Wikidata (user-specified, not in the catalog) | existing |
| `worker` | Application | Node.js worker · worker · ts | to build |

### Connections
- BullMQ `reads-writes` Redis
- Next.js `proxies` CARTO basemap tiles (via http, server side): /api/tiles/*
- PostgreSQL `publishes` Supabase Realtime: plan_events inserts
- Next.js `calls` Geoapify (via http, server side): /api/places/*
- Vercel `deploys` Next.js
- Next.js `authenticates` Supabase Auth (client side): sign-in through the Supabase Auth client
- Next.js `authenticates` Supabase Auth (server side): proxy.ts refreshes session cookies
- Next.js `reads-writes` PostgreSQL (via sql, server side): repositories and RPCs (append_plan_events) with the viewer session
- Next.js `reads` PostgreSQL (via sql, server side): service role, username availability only
- Next.js `publishes` BullMQ
- Next.js `subscribes` Supabase Realtime (via websocket, client side): plan events channel
- Next.js `calls` Wikidata (via http, server side): cover image lookup
- worker `consumes` BullMQ

### Cross-cutting strategies
- **auth:** authz = plan-membership; boundary = server; enforcement = services + database RPCs + row-level security; session = managed
- **clientCache:** tanstack-query
- **contract:** trpc
- **tenancy:** rls
- **validation:** zod

## 2. Requirements and acceptance criteria

- **[MUST] Only the owner and members can see or edit a plan** — A signed-in non-member gets no plan data from the planner page, a tRPC procedure or a direct database query. *(met by Supabase Auth, PostgreSQL)*

- **[MUST] Travelers sign up and sign in** — Sign-up, sign-in and sign-out work, and an anonymous planner visit redirects to login. *(met by Supabase Auth)*

- **[MUST] Several people edit the same itinerary in real time** — Two members editing one plan see each other's activity changes without reloading; a version conflict reloads and retries instead of overwriting. *(met by PostgreSQL, Supabase Realtime)*

- **[MUST] Itineraries and expenses persist** — A plan, its days, activities and expenses are the same after a reload and on another device. *(met by PostgreSQL)*

- **[SHOULD] Frequent, safe releases** — Every pull request runs lint, type checks, unit tests, a build and browser tests before merge. *(met by GitHub Actions, Vitest)*

- **[SHOULD] Import a trip from a file** — A large file imports without blocking the page. *(met by BullMQ)*

- **[SHOULD] See the trip on a map** — Activities with coordinates appear on the map without exposing the tile key to the browser. *(met by CARTO basemap tiles)*

- **[SHOULD] Find places and destinations** — Typing a place name returns suggestions with coordinates through a server endpoint. *(met by Geoapify)*

- **[COULD] Know how the product is used** — Page views are recorded when a PostHog token is configured and nothing is sent without it. *(not met: needs `analytics.product`; out of scope for this prompt)*

- **[COULD] Keep editing offline without losing changes** — Edits made offline survive a reload and sync when the connection returns. *(not met: needs `offline.persistence`; out of scope for this prompt)*

## 3. Decisions

### Adopted
- **Bring BullMQ?** BullMQ, worker, Redis. Imports are too slow for a request.
- **How do connected editors receive each other's itinerary events?** Supabase Realtime. INFERRED, confirm: Supabase already provides the database and auth, and Realtime delivers plan_events inserts to subscribed editors without running a separate WebSocket server. HTTP responses and Realtime messages confirm events through the same ordered path. Alternatives considered: dedicated WebSocket server, polling.
- **Remove PostHog?** PostHog. Nobody reads it.

### Deferred — do not implement
- **Persist pending edits in the browser to support offline editing?** IndexedDB (browser). Pending edits live only in memory today, so a reload can lose them. Persisting them is not enough: offline editing also needs rules for resolving conflicts against the versioned event log. **Reopen when:** Rules for resolving offline conflicts against plan_events versions are defined.

### Rejected — do not introduce
- **Bring Pusher Channels?** Pusher Channels. Supabase Realtime already does it.

## 4. Changes

### PR 1: Add Redis
- **What:** Cache, Redis.
- **Why:** Imports are too slow for a request.
- **Provides:** `cache.read`, `cache.shared`, `ratelimit.shared`, `queue.backend`.
- **Connections to create:**
  - BullMQ `reads-writes` Redis
- **Reference:** https://redis.io/docs/latest/

### PR 2: Add worker
- **What:** Application, Node.js worker, worker app in ts.
- **Why:** Imports are too slow for a request.
- **Provides:** `app.worker`.
- **Connections to create:**
  - worker `consumes` BullMQ
- **Reference:** https://nodejs.org/docs/latest/api/

### PR 3: Add BullMQ
- **What:** Queue / jobs, BullMQ.
- **Why:** Imports are too slow for a request.
- **Provides:** `jobs.background`.
- **Connections to create:**
  - BullMQ `reads-writes` Redis
  - Next.js `publishes` BullMQ
  - worker `consumes` BullMQ
- **Settings:** retries = 3.
- **Serves:** “Import a trip from a file”.
- **Reference:** https://docs.bullmq.io

### PR 4: Remove PostHog
- **Why:** Nobody reads it.
- **First remove these uses, then the dependency and its configuration:**
  - Next.js `publishes` PostHog (via http, client side): page views, duration, account id
- Remove its environment variables from `.env.example` and the deployment settings.

## 5. Flows to preserve

### Editing an itinerary
1. **Next.js** (client): usePlannerDocument turns the edit into an operation such as activity.updated; usePlanCollaboration queues it and renders confirmed state plus pending edits.
2. **Next.js** (server) via trpc: viewer.events.append validates the batch with the shared schema; EventsService builds the next snapshot.
3. **PostgreSQL** via rpc: append_plan_events checks membership and base_version; Events and snapshot are stored in one transaction; A version mismatch returns the current version and no events.
4. **Supabase Realtime**: New plan_events reach every subscribed editor.
5. **Next.js** (client): HTTP and Realtime confirmations follow the same version order; Gaps trigger a fetch; conflicts reload before retrying.

## 6. Rules for the agent

- Implement only the changes above. Do not add pieces that are not in this document, and never reintroduce a deferred or rejected one.
- Never invent credentials. New configuration goes into `.env.example` with variable names only.
- One PR per change, in the order given; each PR leaves the system working and its checks green.
- When a change lands, update `architecture.json`: the piece becomes `existing`, or disappears if it was removed.

## Definition of done

- [ ] PR 1 (Add Redis) is merged with its checks green.
- [ ] PR 2 (Add worker) is merged with its checks green.
- [ ] PR 3 (Add BullMQ) is merged with its checks green.
- [ ] PR 4 (Remove PostHog) is merged with its checks green.
- [ ] Still holds: A signed-in non-member gets no plan data from the planner page, a tRPC procedure or a direct database query.
- [ ] Still holds: Sign-up, sign-in and sign-out work, and an anonymous planner visit redirects to login.
- [ ] Still holds: Two members editing one plan see each other's activity changes without reloading; a version conflict reloads and retries instead of overwriting.
- [ ] Still holds: A plan, its days, activities and expenses are the same after a reload and on another device.
