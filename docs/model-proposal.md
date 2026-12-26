# Proposal: the stage 2 data model

Status: **approved and implemented** (stage 2). The core lives in `src/model/`. The interface has the System view, opens and downloads `architecture.json`, and the prompt comes from the document when the document is the source. Requirements have a priority, a verifiable criterion and links to pieces, all editable on screen (stage 3). Decisions are recorded on screen with a reason, a comparison with and without the piece, and a warning when something that already exists solves it; new pieces are proposed on screen (stage 4). An existing system gets PRs only for what changes, from the form (marking what the repository already has) or from the document (adopted pieces, new connections, removals with a reason); an undecided deployment target blocks unless it is deferred (stage 5). Any architecture opens from a link, editable or read-only, with no server involved (stage 6).
Reference architecture: [`tests/fixtures/turistar.architecture.json`](../tests/fixtures/turistar.architecture.json), used by the tests.

## The problem with the current model

Today the configuration is a set of global answers (`db`, `orm`, `jobs`, `serverCache`…) and a single main server (`hostApp`). The "units" come from that form. This rules out four things:

1. **More than one piece of the same kind.** There are never two databases, and a second API has no link to data.
2. **Knowing who uses what.** Without connections, Kafka with no consumer counts as meeting the requirement.
3. **An existing system.** Every piece is always new, so the plan rebuilds everything.
4. **Deciding.** There is nowhere to keep the reason, the alternative or the outcome of a decision.

## The proposal in one sentence

An architecture document (`architecture.json`) with five lists: **pieces**, **connections**, **requirements**, **decisions** and **flows**. Everything computed today (units, PRs, gaps, prompt) is derived from them. The current form becomes just one way to create pieces.

```text
ArchitectureDocument
├── project       name, mode (new | existing), repository
├── strategies    cross-cutting policies (session, authorization, invalidation…)
├── pieces[]      what exists or may exist, with a status
├── connections[] who talks to whom, and how
├── requirements[] what has to be true, with priority and criterion
├── decisions[]   bring, defer or reject a piece, with a reason
└── flows[]       explicit paths (optional; the rest is derived)
```

## Entities

Every id, and every reference to one, uses only letters, numbers, `:`, `_` and `-`. A document with any other id is refused when it is read.

### Piece

```ts
type Piece = {
  id: string;                 // stable, kebab-case: "web", "supabase-realtime"
  kind: PieceKind;
  tech: string;               // catalog id ("nextjs") or "custom"
  custom?: { name: string; docs?: string };
  label?: string;             // default: the catalog label
  status: 'existing' | 'proposed' | 'removing';
  partOf?: string;            // platform piece that contains it (Supabase → Auth, Realtime…)
  app?: { role: 'web' | 'site' | 'api' | 'worker' | 'mobile'; eco: Eco; path?: string };
  settings?: Record<string, string>;  // the piece's own choices: orm, validation, logger…
  provides?: Capability[];    // overrides what the catalog says
  notes?: string;
};

type PieceKind =
  | 'app' | 'platform' | 'database' | 'analytics-db' | 'cache' | 'queue' | 'realtime'
  | 'auth' | 'storage' | 'search' | 'email' | 'payments' | 'external'
  | 'observability' | 'ci' | 'hosting' | 'tooling';
```

- **Several of the same kind** is the default: two APIs, two databases, a Redis only for the queue.
- **Per-piece `settings`** replace the global answers. The ORM belongs to the API that reaches the database, not to the whole project. With this, `hostApp` goes away.
- **`partOf`** handles Supabase: a `platform` piece contains Postgres, Auth and Realtime. Each can be linked, counted and removed on its own. The same goes for Firebase or AWS.
- **`status`**: `existing` (already in the system), `proposed` (being decided) and `removing` (on its way out). A rejected piece stays in the document as `proposed` with a `reject` decision; it shows faded on the map and stays out of the plan.
- **New kinds requested**: `realtime` (Supabase Realtime, Pusher, Ably, Socket.IO), `external` (Geoapify, CARTO, any third-party API), `search` (Meilisearch, Typesense, OpenSearch, Postgres FTS), `analytics-db` (ClickHouse, BigQuery, DuckDB) and `platform` (Supabase, Firebase).

### Capability (what a piece provides and what it requires)

For each technology, the catalog says what it **provides** and what it **requires** to work:

```ts
// catalog entry (extract)
redis:             { provides: ['cache.shared', 'ratelimit.shared', 'queue.backend'] }
river:             { kind: 'queue', provides: ['jobs.background'],
                     requires: [{ connection: 'consumes', from: { kind: 'app', role: 'worker', sameEcoAs: 'producer' } },
                                { piece: { tech: 'postgres' } }] }
stripe:            { provides: ['payments'], requires: [{ capability: 'persistence', reason: 'webhook event log' }] }
supabase-realtime: { kind: 'realtime', provides: ['realtime.broadcast', 'realtime.db-changes'],
                     requires: [{ connection: 'subscribes' }] }
custom:            { provides: [] }   // the user says what it provides; nothing is assumed
```

The rules written by hand in `validate()` today (payments without a database, River without a worker, multi-tenant without organizations) become catalog data, checked by one generic function.

A capability only **counts** when the piece meets what it requires. Kafka with no consumer does not meet "background jobs". A `custom` piece provides nothing until the user says what it provides.

### Connection

```ts
type Connection = {
  id: string;
  from: string;               // piece id
  to: string;                 // piece id
  kind: 'calls' | 'reads' | 'writes' | 'reads-writes' | 'subscribes'
      | 'publishes' | 'consumes' | 'authenticates' | 'proxies' | 'deploys';
  via?: string;               // 'trpc', 'http', 'sql', 'websocket', 'rpc'…
  side?: 'client' | 'server'; // for apps that run on both sides (Next.js)
  status: 'existing' | 'proposed' | 'removing';
  label?: string;             // "viewer.events.append", "/api/places/*"
};
```

- It answers "who uses which database". A second API with no connection to data now raises a warning.
- **`side`** separates what the Next.js browser side does (subscribe to Realtime, sign in with Supabase Auth) from what the server does (query Postgres, call Geoapify). In Turistar this is central.
- Orphan pieces (`proposed` with no connection) raise a warning.

### Requirement

```ts
type Requirement = {
  id: string;
  text: string;
  source: 'catalog' | 'free';
  catalogId?: string;          // "payments", "background"…
  priority: 'must' | 'should' | 'could';
  acceptance: string;          // verifiable criterion
  needs?: Capability[];        // filled by the catalog; a free requirement may choose
  pieces?: string[];           // explicit link (required for a free one without `needs`)
};
```

- **Priority.** Only `must` blocks the prompt. An unmet `should` is a warning; an unmet `could` is only information.
- **Verifiable criterion.** Required for `must`. It joins the prompt's *Definition of Done*. Example: "two people editing the same itinerary see each other's change without reloading".
- **A free requirement linked to the map.** "Export heavy PDFs without freezing the screen" can declare `needs: ['jobs.background']` or point to `pieces: ['worker']`. Removing the worker then makes the requirement fall.
- A requirement is **met** when an `existing` piece, or a `proposed` one with an `adopt` decision, provides the capability and meets its own `requires`.

### Decision

```ts
type Decision = {
  id: string;
  subject: { pieces: string[] };   // one or more pieces decided together
  question: string;                // "Bring Redis for a shared cache?"
  reason: string;                  // required
  outcome: 'pending' | 'adopt' | 'defer' | 'reject';
  condition?: string;              // required when outcome = 'defer'
  requirements?: string[];         // requirements that motivated the piece
  alternatives?: string[];         // ids of pieces or technologies considered
  decidedBy?: string;
  decidedOn?: string;              // date entered by the person (YYYY-MM-DD), never generated
  cost?: string;                   // what the team estimates it costs, in its own words; goes into the prompt
};
```

- **Every `proposed` piece needs a decision.** With none, or with `pending`, the prompt is blocked.
- `existing` pieces need no decision. A historical decision can be recorded, such as "why Supabase Realtime and not our own WebSocket server".
- **A decision can cover several pieces** (`subject.pieces`): a queue, its worker and its Redis. They come in and out together, and the comparison takes them together.
- **The with-and-without comparison is not stored.** It is computed every time the decision is opened (see below), so it never goes stale.

### Flow (explicit, optional)

```ts
type Flow = { id: string; title: string;
  steps: { piece: string; side?: 'client' | 'server'; via?: string; checks?: string[] }[] };
```

The six current flows are still **derived** from pieces and connections. An explicit flow documents a real path of an existing system. The typical case is Turistar's itinerary sync, which the catalog alone cannot deduce.

## Rules that become decisions

All derived from the document, with tests per rule:

| Rule | Level | Finding it addresses |
|---|---|---|
| `proposed` piece without a decision, or `pending` | blocks | a prompt generated with 9 open items |
| unmet `must` requirement | blocks | same |
| unmet `requires` (payments without a database, a queue with no consumer) | blocks | Kafka with no consumer |
| proposed piece that meets no requirement and nothing requires | warning: "what justifies it?" | a queue with no requirement; Resend in the default example |
| proposed piece whose capabilities another piece already provides | warning: "X already covers it" | Redis × CDN redundancy |
| piece with no connections | warning | a second API in Python |
| piece whose removal makes no requirement fall | info: "could leave" | removing Redis with no effect |
| no requirement declared | warning | unticking everything and keeping 27 pieces |

### With and without the piece

When a piece's decision is opened, the model is evaluated twice and shows the difference:

- **What comes along:** required pieces (Redis → a Redis client; River → a Go worker + Postgres), connections and environment variables.
- **What now needs upkeep:** services to run, new toolchains, secrets and CI workflows.
- **Which requirement falls** without it and which becomes met with it.
- **What already covers it:** other pieces that provide the same capabilities.

## Plan and prompt

- `project.mode = 'new'`: the plan includes every `existing` or adopted piece (today's behavior).
- `project.mode = 'existing'`: `existing` pieces are **context**. They appear in the prompt as "do not change", and the plan only creates PRs for adopted pieces, new connections and `removing` pieces. Removing something becomes a PR with "remove the calls first, then the dependency".
- In `new` mode the prompt carries the file the repository keeps: `implementedDocument` turns the document into the finished system (`existing` mode; active pieces and connections `existing`; deferred and rejected ones still `proposed`), and the first PR saves it as `architecture.json` with a rule for agents to keep it current.
- A `removing` piece needs an adopted removal decision with a reason (`removal.not-adopted` blocks on any other outcome). A `removing` connection between pieces that stay is a change of its own; one that touches a `removing` piece is part of that piece's removal.
- Pieces with a `defer` decision appear in the prompt under *Deferred*, with the condition. Rejected ones appear under *Rejected*, with the reason, so the agent does not bring them back.

## Compatibility

- The current format (`config.v3`) is converted to the document by `fromLegacyConfig`. A new repository gives a `new` document with an `existing` piece for each unit. An existing repository gives an `existing` document: the units marked as present stay `existing`, the others become `proposed` pieces with an adopted decision, and connections to them are `proposed`. A deferred deployment target becomes a `Deployment target` piece with a `defer` decision (`pending` while undecided). Units that are no piece (authorization, logging…) are listed by `planFromConfig` as `unplanned`.
- The stage 1 tests freeze the current prompt. After the conversion, a new project's prompt must come out the same, except for the new sections (decisions, context).
- Today's form stays the way in: answering "database = Postgres" creates the piece and the connection.
- The document is serialized with lists sorted by `id` and no generated dates. The same document always produces the same file and the same prompt.
- A document is checked when it is read, the same way for a file, a link and the copy saved in the browser (`model/schema.ts`): required fields, types and the accepted values of `kind`, `status`, `app.role`, `app.eco`, `priority`, `outcome` and connection `kind`. The error names the field and where it is (`pieces[0] (biome).kind: "library" is not one of …`). Unknown references and duplicate ids are not refused: the rules report them on the map.

## The Turistar reference

[`tests/fixtures/turistar.architecture.json`](../tests/fixtures/turistar.architecture.json) was written from Turistar's `ARCHITECTURE.md`, `INFRASTRUCTURE.md`, `PRODUCT.md`, the events README and `package.json`.

- **Pieces and connections:** 19 pieces and 12 connections. They are Next.js (`web`), Supabase as a platform (Postgres, Auth and Realtime), four external services (Geoapify, CARTO, Wikidata, PostHog), hosting on Vercel, CI on GitHub Actions and the quality tooling.
- **Real time on the map:** `supabase-realtime` is a piece. It has two connections: Postgres publishes `plan_events` and the browser subscribes to the channel. There is also the explicit `itinerary-sync` flow, which follows the diagram in `ARCHITECTURE.md`.
- **Supabase Storage:** not a piece. It is enabled in the local `config.toml`, but no code uses it. The model shows only what is in use.
- **Decisions:**
  - One **deferred**: persistent local storage for offline editing. The reason and the condition come from the *Limits* section of the events README. The "edit offline" requirement (`could`) stays unmet because of it, without blocking the prompt.
  - One historical, adopted: Supabase Realtime instead of our own WebSocket server. Turistar's documents do not say why; the reason is **inferred** and marked "INFERRED, confirm".
- **Checked with a throwaway script:** references are valid, no proposed piece lacks a decision and no `must` requirement is unmet. Taking out `supabase-realtime` makes exactly the "real-time collaboration" requirement fall.
- The acceptance criteria and priorities are **my suggestions**, derived from `PRODUCT.md`. Review them before using the file as a reference.

## Open questions

1. **Capabilities.** They can live only in the catalog, with an optional per-piece override, or every piece always declares its own. I recommend the first, to keep the document short.
2. **Catalog requirements.** I keep today's 15 as shortcuts, converted to the new format. OK?
3. **File in the repository.** I propose the name `architecture.json` at the root of each project. It could also live in `docs/`.
4. **Owners.** `decidedBy` is free text, with no accounts, as the scope asks. Is that enough?
