# Development

How the code is organized and tested. To run it, see the [README](../README.md#run-it-locally).

## Internal structure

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

The data model is described in [`model-proposal.md`](model-proposal.md), with the Turistar as the first architecture file ([`tests/fixtures/turistar.architecture.json`](../tests/fixtures/turistar.architecture.json)), the reference the tests use.

## Releases

A push to `main` runs the [release workflow](../.github/workflows/release.yml). When the version in `package.json` is new, it creates the tag and the GitHub release, with notes generated from what was merged. When the version hasn't changed, it does nothing.

To release, change the version and push it to `main`:

```bash
npm version minor --no-git-tag-version   # or patch, major
```

The workflow creates the tag, so don't create it by hand. The build writes the version into the planner's header. The catalog has its own version, kept inside the exported files.
