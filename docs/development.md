# Development

How the code is organized and tested. To run it, see the [README](../README.md#run-it-locally).

## Internal structure

Everything is in English: code, interface copy, messages and the generated prompt. The source lives in `src/` as ES modules, JavaScript and TypeScript. `scripts/build.mjs` follows the imports from `src/ui/app.js`, strips the types with Node's own stripper, gives each module its own scope and writes it all into `dist/index.html`. An import cycle, or a name that isn't exported, stops the build.

Each folder imports only from the ones above it:

| Folder | What it holds |
|---|---|
| `shared/` | Text, data, streams and the checker of data that comes from outside. It knows nothing about architectures. |
| `catalog/` | What the planner knows: the words of an architecture (`vocabulary.ts`), technologies, slots, capabilities, requirements, languages and roles. |
| `model/` | The architecture document: its shape and check (`types.ts`, `schema.ts`, `serialize.ts`), what it meets (`evaluate.ts`), the rules (`rules.ts`), edits (`edit.ts`), and the plan and prompt that follow (`changes.ts`, `prompt.ts`, `plan.ts`). |
| `form/` | The form: its questions, the units of work its answers add up to, the PRs, flows and prompt. `document.ts` turns the answers into an architecture document, so the same rules judge both. |
| `share/` | Links that carry an architecture, and files read from GitHub. |
| `ui/` | The page. `state.js` holds the open work, plans it and saves it; `work.js` says what each source is; `map/`, `rail/` and the panels draw it. |

There are two ways in, one per source: `planFromConfig` (`form/plan.ts`) and `planFromDocument` (`model/plan.ts`). Both return the document, its issues, what blocks, the PRs and the prompt. Each change to the open work goes through `update()` in `ui/state.js`: it plans, draws and then saves.

### Where a change goes

- **A technology:** one entry in `catalog/tech.ts`, under its slot. The form, the map, the proposals, the costs and the prompt read it from there. A web ↔ server contract also has its steps in `form/units.js`.
- **A language:** one entry in `catalog/ecosystems.js`, its name in `catalog/vocabulary.ts` and, if it has an API framework, its row in `tests/stacks.test.ts`. Its frameworks and tools are technologies.
- **A business requirement:** one entry in `catalog/requirements.ts`.
- **A rule about an architecture:** `model/rules.ts`, with its text in `model/messages.ts`.
- **A control in the page:** its HTML with a `data-` attribute, and what it does under that name in the table of its panel (`ui/actions.js`).

`ICONS` is filled from the `simple-icons` package by `node scripts/inject-icons.mjs <path to simple-icons>` (the package is not a dependency), which collects every `icon:` slug in `src/catalog/` and embeds the matching SVG path and brand color into `src/catalog/icons.js`.

## Tests

`npm run format` formats the code with Oxfmt (`.oxfmtrc.json`). `npm run check` stops at a file that is not formatted, then runs Oxlint (`.oxlintrc.json`), the build, the types and the unit tests. The lint also catches a name used without its import. The unit tests are:

- **Stacks** (`stacks.test.ts`): what each language brings, what one choice asks of the others, and what must hold for every technology and option of the catalog. A new entry is covered by the last one without a new test.
- **Golden** (`golden.test.ts`): five whole prompts in `tests/fixtures/`, for how the parts come together. After a change meant to alter them, `npm run test:goldens` writes them again; read the diff before you commit it. What a part says is tested on that part, not with another golden.
- **Form** (`form.test.ts`) and **rules** (`rules.test.ts`): what blocks, what is questioned and what goes into the prompt, for the form's answers and for a document.
- **Changes** (`changes.test.ts`, `proposals.test.ts`, `cost.test.ts`): proposing, deciding and removing pieces.
- **Files and links** (`schema.test.ts`, `export.test.ts`, `architecture-file.test.ts`, `share.test.mjs`, `github.test.mjs`): what comes in is checked, and what goes out reads back the same.

`npm run test:e2e` runs the browser tests (`e2e/*.spec.mjs`): Playwright opens the built page in Chromium and drives it. Any script error in the page fails the test. They stay out of `npm run check`, which the Vercel build runs. Run `npx playwright install chromium` once if no browser is installed.

The document's format is described in [`architecture-file.md`](architecture-file.md), with the Turistar as the first architecture file ([`tests/fixtures/turistar.architecture.json`](../tests/fixtures/turistar.architecture.json)), the reference the tests use.

## Releases

A push to `main` runs the [release workflow](../.github/workflows/release.yml). When the version in `package.json` is new, it creates the tag and the GitHub release, with notes generated from what was merged. When the version hasn't changed, it does nothing.

To release, change the version and push it to `main`:

```bash
npm version minor --no-git-tag-version   # or patch, major
```

The workflow creates the tag, so don't create it by hand. The build writes the version into the planner's header.
