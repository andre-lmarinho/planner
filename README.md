# Architecture Planner

Plan a system's architecture on a map before writing the code.

Architecture Planner puts requirements, services and the connections between them in one place. Each choice shows what it depends on and what it takes to maintain, so a team can decide what to bring in now, what can wait and what to leave out. When the plan holds together, it becomes one implementation prompt, divided into pull requests.

**[Open the planner](https://planner.andremarinho.me)** or **[explore a real architecture](https://planner.andremarinho.me/#gh=andre-lmarinho/turistar)**, read from the [Turistar](https://github.com/andre-lmarinho/turistar) repository.

[![Turistar's architecture in the planner: requirements at the top, connected to the application, data, external services and tooling that meet them](docs/images/map.png)](https://planner.andremarinho.me/#gh=andre-lmarinho/turistar)

## What it does

- **Shows the whole system.** Requirements, applications, data, integrations and delivery are on the same map. Other views show the flows at run time and the order of the pull requests.
- **Shows the consequences of a choice.** Payments need a database, and a queue needs something to consume it. What is missing appears next to the choice, often with a way to fix it.
- **Keeps the reason for each decision.** Bring a piece in, defer it or turn it down. The reason stays in the document.
- **Works with existing systems.** The plan covers only what changes, including what you remove.
- **Writes one prompt.** The same configuration always produces the same prompt, with the pull requests in dependency order.

![Deciding whether to add Stripe: no requirement asks for it, it depends on the database, and it brings two secrets and a webhook to maintain](docs/images/decision.png)

There is no account, server or database. Your work stays in your browser. A shared link carries the architecture in the part of the address that browsers don't send to the server.

## Link your own project

You can put a link like Turistar's in the README of any public repository.

1. **Create `architecture.json`.** For a new project, plan it in the [planner](https://planner.andremarinho.me). For a codebase you already have, choose **Existing repository** as the starting point and mark what is **Already in the repository**. Then click **architecture.json** at the top to download the file.

   You can also ask a coding agent to write it from your code. Point it to the [file format](docs/architecture-file.md) and to [Turistar's file](https://github.com/andre-lmarinho/turistar/blob/main/architecture.json) as an example, then use **Import** in the planner to check the result. If something is wrong, the planner names the field.

2. **Commit the file** to the root of the repository, on the default branch.

3. **Add the link to your README**, with your own `owner/repo`:

   ```markdown
   [Explore the architecture](https://planner.andremarinho.me/#gh=owner/repo)
   ```

   Or as a badge:

   ```markdown
   [![Architecture: explore](https://img.shields.io/badge/architecture-explore-blue.svg)](https://planner.andremarinho.me/#gh=owner/repo)
   ```

The link opens the map read-only and always reads the current file, so update `architecture.json` in the same pull request that changes the architecture. To use another branch or path, add `&ref=` or `&path=`, as the [guide](docs/guide.md#linking-a-repositorys-architecture) explains. Private repositories can't be opened this way; use **Share** in the planner instead.

## Run it locally

Requires Node 24.

```bash
npm ci
npm run build   # writes dist/index.html
```

Open `dist/index.html` in a browser. It is a single file with no runtime dependencies.

```bash
npm run check                     # format, lint, build, type check and unit tests
npx playwright install chromium   # once, for the browser tests
npm run test:e2e
```

## Documentation

- [Guide](docs/guide.md): decisions, requirements, existing systems, flows, sharing and the interface.
- [Development](docs/development.md): how the code is organized and tested.
- [Architecture file](docs/architecture-file.md): the `architecture.json` format.

## Contributing

This is a small project that I maintain on my own. Bug reports and ideas are welcome in the [issues](https://github.com/andre-lmarinho/planner/issues). For a larger change, open an issue before the pull request so we can agree on the approach.

## License

[MIT](LICENSE) © André Marinho

Technology icons come from [Simple Icons](https://simpleicons.org). Names and logos belong to their owners, and their use here doesn't imply endorsement.
