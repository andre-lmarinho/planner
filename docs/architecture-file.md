# The architecture file

The format of `architecture.json`. The types are in [`src/model/types.ts`](../src/model/types.ts), the accepted words in [`src/catalog/vocabulary.ts`](../src/catalog/vocabulary.ts) and the check in [`src/model/schema.ts`](../src/model/schema.ts). For a complete example, see [Turistar's file](../tests/fixtures/turistar.architecture.json).

The file holds what the architecture is. The requirements met, the issues, the PRs and the prompt are computed from it each time and never stored.

## Smallest file

```json
{
  "schemaVersion": 1,
  "project": { "id": "shop", "name": "Shop", "mode": "existing" },
  "strategies": {},
  "pieces": [
    { "id": "web", "kind": "app", "tech": "nextjs", "status": "existing", "app": { "role": "web", "eco": "ts" } },
    { "id": "db", "kind": "database", "tech": "postgres", "status": "existing" }
  ],
  "connections": [
    { "id": "web-db", "from": "web", "to": "db", "kind": "reads-writes", "status": "existing" }
  ],
  "requirements": [],
  "decisions": [],
  "flows": []
}
```

## What is checked

A file, a link and the copy saved in the browser go through the same check, which names the field at fault: `pieces[0] (biome).kind: "library" is not one of …`.

- Ids, and references to ids, use only letters, numbers, `:`, `_` and `-`.
- Required fields are present, with the right type and an accepted value.
- A reference to something missing, or an id used twice, does not stop the file from opening. The rules report it, and it blocks the prompt.

The planner writes the lists sorted by `id` and adds no date, so the same architecture always gives the same file.

## Project

`id`, `name` and `mode` are required; `description` and `repository` are optional. `mode` decides what the plan covers:

- `new`: every active piece is built.
- `existing`: existing pieces are context, and only what changes becomes a PR.

`strategies` maps the name of a policy (session, authorization, invalidation…) to a text or to an object of texts.

## Pieces

| Field | |
|---|---|
| `id` | Stable, such as `web` or `supabase-realtime`. |
| `kind` | `app`, `platform`, `database`, `analytics-db`, `cache`, `queue`, `realtime`, `auth`, `storage`, `search`, `email`, `payments`, `external`, `observability`, `ci`, `hosting`, `tooling`. |
| `tech` | An id of the [catalog](../src/catalog/tech.ts), or `custom`. |
| `status` | `existing`, `proposed` (needs a decision) or `removing` (needs a removal decision). |
| `custom` | With `tech: "custom"`: `{ name, docs? }`. |
| `app` | With `kind: "app"`: `{ role, eco, path? }`. Roles: `web`, `site`, `api`, `worker`, `mobile`. Languages: `ts`, `python`, `go`, `rust`, `php`, `jvm`, `dotnet`, `ruby`, `dart`, `other`. |
| `partOf` | Optional. The `platform` piece it belongs to, and leaves with: Supabase holds its Postgres, Auth and Realtime. |
| `provides` | Optional. The capabilities it provides, in place of the catalog's. |
| `label`, `notes`, `settings` | Optional. The name shown, free text, and the piece's own choices as texts (orm, logger…). |

**Capabilities** are what a piece does for the others: `persistence`, `cache.read`, `jobs.background`, `payments`. The catalog says what each technology provides and needs; [`capabilities.ts`](../src/catalog/capabilities.ts) says what a capability needs whoever provides it. A capability counts only when its piece has all it needs: a Kafka nobody consumes does not run background jobs. A `custom` piece provides nothing until `provides` says so.

## Connections

| Field | |
|---|---|
| `id`, `from`, `to` | `from` and `to` are ids of pieces. |
| `kind` | `calls`, `reads`, `writes`, `reads-writes`, `subscribes`, `publishes`, `consumes`, `authenticates`, `proxies`, `deploys`. |
| `status` | `existing`, `proposed` or `removing`. |
| `via`, `side`, `label` | Optional. How (`trpc`, `http`, `sql`…), which side of the application (`client` or `server`), and what goes through it. |

## Requirements

| Field | |
|---|---|
| `id`, `text` | |
| `source` | `catalog`, with a `catalogId` from [`requirements.ts`](../src/catalog/requirements.ts), or `free`. |
| `priority` | Not met, a `must` blocks the prompt, a `should` is a warning and a `could` is a note. |
| `acceptance` | A criterion someone can verify. It may be empty, except for a `must`. |
| `needs` | Optional. Capabilities it needs. A catalog requirement already has its own. |
| `pieces` | Optional. Pieces it depends on: without one of them it is not met. |

## Decisions

| Field | |
|---|---|
| `id`, `question` | |
| `subject` | `{ "pieces": [ids] }`: the pieces decided together, such as a queue, its worker and its Redis. |
| `outcome` | `pending`, `adopt`, `defer` or `reject`. |
| `reason` | May be empty only while `pending`. |
| `condition` | What has to be true to reopen it. Required to `defer`. |
| `requirements`, `alternatives`, `decidedBy`, `decidedOn`, `cost` | Optional, written by people. |

- A `proposed` piece needs exactly one decision. Without it, or while it is pending, there is no prompt.
- A `removing` piece needs an adopted decision with a reason whose id is `remove-` plus the piece's id: `remove-wikidata`. The id tells a removal from the record of why the piece was brought.
- An `existing` piece needs none, but can keep one as history.
- A deferred or rejected piece stays in the file as `proposed`, and the prompt says not to build it.

## Flows

Optional paths of the real system: `{ id, title, steps: [{ piece, side?, via?, checks? }] }`. `checks` lists what happens at that step.
