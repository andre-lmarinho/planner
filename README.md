# Bootstrap Planner

Visual planner for architecture and simple business requirements. Every decision shows up as a node on a map, and **one configuration always produces one implementation prompt** (Spec Amendment 001).

The create-app-mvp shipped a ready-made infrastructure. This tool doesn't. It walks you through each decision and shows its consequences while you make it.

## Running it

Requires Node 22.18 or newer, which runs the TypeScript in `src/model/` directly. The app has no runtime dependencies; `npm install` only adds TypeScript for `npm run typecheck`.

```bash
npm run build   # writes dist/index.html, a single file that opens from file://
npm test        # golden, determinism, rule and model tests
npm run check   # build + typecheck + tests
```

Open `dist/index.html` in a browser. `#system` opens the system view.

### Two sources, one prompt

- **The form** (left rail): answers become an architecture document (`fromLegacyConfig`). The prompt is the legacy one, except that each requirement carries its priority and acceptance criterion, and the architecture rules can block it (a queue nobody consumes) and their warnings show above the prompt.
- **An `architecture.json`** (Import, or a shared link): the document is the source. Existing pieces are context and the prompt covers only what changes: adopted pieces, pieces being removed and new connections, one PR each in dependency order. The rail shows the decisions, requirements and flows; requirements and decisions are edited there and saved in the browser, and new pieces are proposed there; existing pieces and connections are still edited in the file.

### Requirements

Each requirement has a priority and a verifiable acceptance criterion, edited under it in the rail, in either source:

- **must**: if it is not met, or has no criterion, there is no prompt. Its criterion joins the definition of done.
- **should**: not met, it is a warning. This is the default.
- **could**: not met, it is a note.

Catalog requirements are met through capabilities (persistence, sessions...) and start with the catalog's criterion. A free-text requirement is linked to the pieces that meet it; when a linked piece leaves the system, the requirement is unmet and says which piece it depends on. A link also justifies the piece: it is no longer "unjustified" or "removable".

### Decisions

In an opened `architecture.json`, **+ Propose a piece** adds a piece (kind, technology or a custom one, who uses it and how) with its connection and a pending decision, which blocks the prompt until it is decided. An application can be proposed too, with its role, language and framework. The editor of a proposal lists its proposed connections and adds more, between a piece of the decision and any other piece, existing ones included.

When a proposal misses something to work, the fix is offered where the gap is shown (the comparison, and the blocked prompt): **Add worker** for a queue that needs one (BullMQ, pg-boss), **Connect an app** when any application can consume it (Kafka, Inngest), **Add Redis** for a queue that lives in Redis. What a fix adds joins the same decision, so a queue, its worker and its Redis are decided, compared and planned together, one PR each in dependency order.

Each decision has:

- an outcome: **bring** (adopt), **defer** (with the condition to reopen it) or **do not bring** (reject), each with a required reason; alternatives, who decided and when, and a **cost estimated by the team** (free text, saved in the document and written into the prompt) are optional;
- a comparison **with and without** the piece: requirements it starts to meet, what already provides the same capabilities, what it still lacks to work, what it depends on, the connections and languages it brings, what breaks without it.
- **what it costs to keep**, for all the decision's pieces together: the new environment variables (names only, as the prompt writes them into `.env.example`), who runs each piece (the vendor, the team, either, or inside an application) and what it adds to maintain, such as Stripe's webhook endpoint or a queue's worker. What the catalog does not know says *not in the catalog*, never zero. No price, hours or complexity score is shown.

Before deciding, the rules warn when a proposal gains no requirement, or when an existing piece already provides what it would bring. Deferred and rejected decisions go to the prompt so the agent does not introduce them; an adopted one becomes a PR. A proposal can be dropped, which removes its piece, connections and links.

In the form, a piece no requirement asks for can be kept with a recorded reason (**record a reason** in the architecture rules panel). The reason goes into the prompt under "Recorded decisions".

### Changing an existing system

The prompt only describes what changes, from either source:

- **In the form**, with "Existing repository" as the starting point, **Already in the repository** lists every piece of the architecture. Mark what the repository has; only the rest becomes PRs. Marked pieces stay on the map, dimmed and tagged "exists", and go into the prompt as context not to rebuild. With everything marked there is nothing to change, and no prompt.
- **In an opened `architecture.json`** of an existing system, **− Mark a piece for removal** shows what falls and breaks without the piece and the uses to take out first. The removal needs a reason; it becomes one PR that removes the uses, then the dependency. **Keep it after all** undoes it.
- **A removal must be adopted.** A piece marked `removing` needs its removal decision adopted with a reason; a rejected, deferred or pending removal blocks the prompt and says which, instead of producing a Remove PR. A connection marked `removing` between pieces that stay becomes its own *Disconnect* PR; the connections of a piece that leaves are removed in that piece's PR, not again.

**From the form to the decisions.** At the end of the form, **Open the decisions** opens the same configuration as an architecture document, without downloading and importing it; the form stays saved, and *Back to the form* returns to it. The document plans the same work: in an existing repository its mode is `existing`, what is marked stays `existing`, and every other piece is `proposed` with an adopted decision that says why. A deferred deployment target becomes a deferred decision, with its reason and condition. Scopes the form builds that are no piece of the document (authorization, logging, error handling…) cannot be planned there: the form names them instead of dropping them. A new project builds everything in both, but the document plans one PR per change where the form groups them, and the form says so.

A piece without a decision blocks the prompt. In the form that is the deployment target left undecided: choose one, or **defer** it with a reason and a condition to reopen it. A deferral goes into the prompt, and the agent configures no hosting. The default example comes with one.

The **System** view draws the document: requirements on top, applications, one band per platform (Supabase), data and real time, identity and integrations, and delivery and tooling on the side. Line style shows the state (existing, adopted, pending, deferred, being removed); hovering a piece shows what it provides, its connections, its decision and what falls without it.

- `#plan` opens the execution plan view; `#flow` opens the flows (`#flow=write`, `auth`, `jobs`, `webhook`, `delivery`).
- `&open=auth` opens a section of the decision rail.
- `#plan&strategy=per-tech|single|grouped` picks a strategy.

## The idea: one graph, several readings

| Reading | Shows | Answers |
|---|---|---|
| **Architecture** | Business requirements → apps → the glue → data/identity → integrations → foundation, with quality & delivery as a side rail | "What am I building and why?" |
| **Flows** | How the system behaves at run time, one flow per concern (below). Each step shows its checks: cache, identity, protection, errors. Green arcs answer early (cache HIT, duplicate webhook), red arcs are rejections | "Where does each concern live, and who answers first?" |
| **Execution plan** | The same nodes moved into PRs, with stages running top to bottom and arrows between them | "In what order, and what can run in parallel?" |
| **Prompt** | The single Markdown prompt, where each block traces back to nodes | "What exactly will the agent receive?" |

### Flows

A flow only appears when the architecture has what it needs. Flows that don't apply are disabled in the selector.

| Flow | Path |
|---|---|
| **Read** | client → CDN → web → contract → server (rate limit, validation, session, authorization, cache) → data |
| **Write** | form → contract → server checks → transaction (409 conflict) → invalidation (cache tags, CDN, client queries) → side effects |
| **Sign-in & session** | methods → provider (rate limit, hashing, OAuth + PKCE, magic link, WebAuthn) → session → next requests (401/403) → sign-out |
| **Jobs** | producer (ids only, after commit) → queue backend → worker (idempotent, backoff, dead-letter) → effects |
| **Webhooks** | provider → endpoint (raw body, signature 400) → idempotency (duplicate → 200) → processing |
| **Delivery** | commit + hooks → PR → CI checks per ecosystem → merge → deploy (or pending decision) |

Observability and configuration appear as rails that cross every flow. The prompt gets a *System flows* section with one subsection per flow.

## Every major ecosystem

Each application picks a **language** and then a **framework** from that ecosystem: TypeScript, Python, Go, Rust, PHP, JVM (Java/Kotlin), .NET, Ruby and Dart/Flutter. A polyglot repo is fine. The default example is Next.js + a Go API (Gin).

- Toolchain, lint and test questions are generated **per ecosystem in the repo** (for example, `pnpm` + Biome + Vitest for TS and Go modules + golangci-lint + go test for Go).
- Server-side options (ORM, auth, jobs, validation) are filtered by the **main server's** ecosystem and framework: sqlc/GORM/ent for Go, SQLx/Diesel/SeaORM for Rust, Eloquent/Doctrine for PHP, EF Core/Dapper for .NET, and so on. Framework-specific options (Django ORM, Devise, Laravel Queues) only show up for that framework.
- The prompt adapts per ecosystem: version pinning, module paths, the logger and Redis client, and the exact check commands (`cargo clippy`, `vendor/bin/phpstan`, `./gradlew test`, `dotnet format`…).

## Solutions not in the catalog

Most questions offer **"Other…"**. Give it a name and, optionally, a docs URL. The same goes for frameworks ("Other" in the framework row) and languages ("Other", e.g. Elixir).

- On the map, custom choices get a dashed border and a monogram icon.
- In the prompt they're treated as confirmed choices under *User-specified solutions*, with an instruction to verify them and to stop and report instead of substituting.
- A custom choice without a name blocks the prompt.

**Business requirements** can also be written as free text. They show up as blue nodes and go into the prompt as context the architecture must stay compatible with.

## The glue: cross-cutting strategies

The decisions that connect apps, data and infrastructure have their own group in the rail and their own band on the map:

- **Authentication & access**: identity provider, sign-in methods (multiple choice), session model (database, JWT, managed), where the request is blocked (route, middleware + recheck, API guard), authorization (ownership, RBAC, organizations) and tenant isolation (tenantId, RLS, schema).
- **Rendering & cache**: rendering (hybrid, SSR, SPA), CDN/HTTP cache, server cache (Redis, memory, framework cache), client cache and **invalidation** (TTL, tags, events).
- **Integrations & async**: jobs, files, email, payments.
- **Operations & resilience**: typed env, validation, typed errors at the boundary, structured logs, Sentry, OpenTelemetry, rate limiting.

Infrastructure that several features share shows up once. For example, a single **Redis** node lists everyone who uses it (cache, rate limit, queues). Inconsistent combinations block the prompt and offer a fix: magic link without email (self-hosted auth), a queue library without a worker in the right language, Postgres-backed queues without Postgres, multi-tenant without organizations, payments without a database.

### Replacing your work asks first

Importing a file, opening an editable link, **Restore example**, **Back to the form** and **Make an editable copy** each replace the work saved in this browser. When that work would be lost, the page asks first; cancelling leaves everything as it was. Confirming keeps a copy of what was replaced, and a corner bar offers to **Restore it** (the two swap, so restoring loses nothing either) or to forget it. Nothing is asked when there is nothing to lose: the untouched example, or the same work again. A read-only view never saves, so it never asks.

### Saved work is never lost to a bad file

A file, a link and the copy saved in the browser go through the same check (`model/schema.ts` for documents, `configuration/input.js` for configurations), and the plan is computed before anything replaces the current work. A bad one is refused with the field that is wrong and where it is, and what was there stays. Work is saved only after the page has drawn it. If the copy saved in the browser cannot be read (a file edited by hand, an older version), the page opens the form instead and keeps that copy: a banner offers to download it, or to discard it.

### Sharing by link

**Share** gives two links to what is open, a document or the form's configuration:

- **Editable copy**: whoever opens it gets the architecture as their own copy, saved in their browser. If they already had work there, they are asked first and a copy of it is kept. The address goes back to the plain page.
- **Read-only**: the map, the flows, the rules and the prompt, which can be copied or downloaded; nothing can be changed, and nothing is saved in that browser. **Make an editable copy** turns it into the first kind.

The architecture travels compressed in the part of the link after `#`, which browsers never send to the server: there is no account, no upload and no database, and anyone with the link can open it. The same architecture always gives the same link. A damaged link, or one that would unpack into more than 2 MB, is refused with a reason. What a link carries is someone else's content: ids may use only letters, numbers, `:`, `_` and `-`, and every text is escaped before it reaches the page, in both modes. On a host with access protection (Vercel's Deployment Protection, for example), the people you share with also need access to the page itself.

### Keeping architecture.json in the repository

The prompt of a new project, from the form or from a document, ends with **Appendix: architecture.json**: the file itself, as the system will be once every PR is merged. The pieces it builds are `existing`; deferred and rejected pieces stay `proposed` with their decisions, so they are never built by mistake. PR 1 saves it at the repository root and adds a rule to the repository's instructions for agents (`AGENTS.md`, created if missing): every PR that adds, removes or reconnects a piece updates `architecture.json` in the same PR. The prompt's own rules say the same. Opened in the planner, the file plans no further change; its `#gh=` link (below) shows it. An existing system's prompt already tells the agent to update the file as each change lands.

### Linking a repository's architecture

Keep `architecture.json` at the root of a public repository and put this link in its README:

```markdown
[Open the architecture in Bootstrap Planner](https://planner.andremarinho.me/#gh=owner/repo)
```

The link always opens the file as it is on the repository's default branch, read-only. `&ref=` picks a branch, tag or commit and `&path=` another file in the repository, for example `#gh=owner/repo&ref=v2.0&path=docs/architecture.json`. The page reads the file straight from `raw.githubusercontent.com`, the only other host its security policy lets it connect to; there is still no server of its own. Every value is checked before the address of the file is built, the file goes through the same validation and 2 MB limit as a link, and nothing is saved in the browser: work already there stays as it was. While the file is on its way, the page shows that it is loading; a missing file (or a private repository), an invalid file (with the field at fault) and a network failure each say so, the last with **Try again**. The bar at the bottom names the repository and links to it, and **Share** offers the `#gh=` link and a Markdown line for the README.

### Presentation

A `#gh=` link and a read-only link to a document open as a presentation. The map takes the screen and both side panels fold away; they are still a click away, and opening them is not saved as your own layout. A card leads with the project: its name, description, requirements (and what meets them) and decisions (with their reasons and, when deferred, the condition to reopen them). When the document plans no change, nothing points at the prompt; when it does, the card says how many changes and opens the prompt. The read-only bar sits above the map, never on it or on the legend. Clicking or tapping a piece (or a requirement) opens what it does, what it provides, its connections and the reason of its decision, without needing to hover. **Make an editable copy** ends the presentation and gives you your own layout back.

On a phone, from 360 px wide, the presentation fits the screen without sideways scrolling: one finger moves the map and two fingers zoom it, the project card starts folded at the bottom, and a piece's details open in a sheet that closes. The full editor is still meant for large screens.

## Interface

- **Side panels**: drag the edge of either panel to resize it. Dragging it far enough, double-clicking the edge, the header button or the `[` / `]` keys collapse it into a thin strip. The layout persists between visits.
- **Icons**: every technology has its official icon ([Simple Icons](https://simpleicons.org), CC0), embedded in the file. Technologies without one get a monogram.
- **Canvas**: zoom with the wheel or + and −, pan by dragging, double-click to reframe. The keys A / F / P switch views.
- **Requirement chips**: green when a selected technology covers the requirement, amber when it doesn't. An unmet requirement creates a dashed **pending** node, which goes into *Unresolved decisions* in the prompt.
- **Explicit exclusions** (anything set to "None") appear struck through in a corner and are listed in the prompt.
- **Cross-highlighting**: hovering a node highlights the prompt lines it generated. Hovering a prompt block highlights its nodes. Clicking a node or a flow check opens the decision behind it.
- **Pipeline strip**: Configuration → Validation → Dependencies → Glue → Requirements → Plan → Prompt, showing where it's blocked. An invalid configuration does **not** produce a prompt; the panel lists the fixes instead.

## Internal structure (mirrors spec §8)

Everything is in English: code, interface copy, messages and the generated prompt. The source lives in `src/` as ES modules (JavaScript and TypeScript). `scripts/build.mjs` strips the types with Node's own stripper, wraps each module in its own scope, wires imports to exports in the order of `src/modules.json` and writes it all into `dist/index.html`.

- `catalog/`: `ICONS`, `ECOSYSTEMS`, `TECH`, `QUESTIONS`, `APP_KINDS`, `REQUIREMENTS`, `STRATEGIES`
- `configuration/`: `normalize`, `effective` (conditional questions, custom solutions), `validate`
- `planner/`: `buildUnits`, `topo` (Kahn with deterministic tie-breaking and cycle detection), `reduce` (transitive reduction), `buildPlan` (the 3 strategies), `analyze`
- `flows/`: `buildRequestFlow`, `buildWriteFlow`, `buildAuthFlow`, `buildJobsFlow`, `buildWebhookFlow`, `buildDeliveryFlow`
- `generator/`: `generatePrompt` → traceable blocks `{text, refs}` → one Markdown file, deterministic (fingerprint = FNV of the catalog version and the configuration serialized with sorted keys)
- `pipeline.js`: `runPipeline(config)`, the single entry point used by the UI and the tests
- `share/link.js` (stage 6): `shareFragment` and `readShareFragment`, the architecture compressed into the URL fragment and back
- `ui/`: layout, icon rendering, `system.js` (the System view, pure), `requirements.js` (the requirement editor), `decisions.js` (the decision editor and comparison), the app (rail, canvas, prompt panel, export) and the styles
- `model/` (TypeScript, stage 2): the architecture document. `types.ts` (pieces, connections, requirements, decisions, flows), `catalog.ts` (what each technology is, provides and requires), `engine.ts` (`evaluate`, `analyze` with the rules, `compare` with and without pieces), `legacy.ts` (`fromLegacyConfig`), `serialize.ts` (canonical `architecture.json`), `messages.ts` (issue text), `prompt.ts` (the prompt written from a document), `edit.ts` (propose a piece, open or drop a decision) and `planner.ts` (`planFromConfig`, `planFromDocument`).

`ICONS` is filled from the `simple-icons` package by `scripts/inject-icons.mjs`, which collects every `icon:` slug in `src/catalog/` and embeds the matching SVG path and brand color into `src/catalog/icons.js`.

## Tests

- **Golden** (`tests/golden.test.mjs`): 28 scenarios in `tests/scenarios.mjs` must reproduce the units, dependencies, PRs, gaps, flows and prompt in `tests/fixtures/`. Stage 1 captured them from the original single-file prototype (in git history at `8ac76ad`); after a reviewed change to the prompt, `node scripts/capture-fixtures.mjs` writes them again from the current code, and the diff is read before committing.
- **Determinism** (`tests/determinism.test.mjs`): same configuration, same prompt, whatever the key order; exactly one H1 per prompt.
- **Rules** (`tests/rules.test.mjs`): the validations of the form and the stage 1 findings now caught, each tagged with the stage that caught it.
- **Browser** (`e2e/*.spec.mjs`, `npm run test:e2e`): Playwright opens the built `dist/index.html` in Chromium and drives the screen. It is kept out of `npm run check`, which the Vercel build runs; run `npx playwright install chromium` once if no browser is installed.
- **Sharing** (`tests/share.test.mjs`): a document and a configuration survive the link with the same prompt, the same architecture gives the same link, and damaged or oversized links are refused.
- **Planner** (`tests/planner.test.ts`): both sources, the Turistar prompt (`tests/fixtures/turistar.md`), one PR per change in dependency order, blocking, requirements (priority, criterion, links), decisions (propose, compare, defer, reject, adopt) and the System map.
- **Model** (`tests/model.test.ts`): the expected behavior of the architecture document: Turistar holds together, decisions, requirement priorities, what each piece brings with it, the map rules, and the conversion of all 28 scenarios with the same requirements met as today (except the Kafka queue nobody consumes, which no longer counts).


The data model is described in [`docs/model-proposal.md`](docs/model-proposal.md), with the Turistar as the first architecture file ([`tests/fixtures/turistar.architecture.json`](tests/fixtures/turistar.architecture.json)), the reference the tests use.
