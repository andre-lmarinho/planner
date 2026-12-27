import { ECOSYSTEMS } from '../catalog/ecosystems.js';
import { ROLES } from '../catalog/roles.js';
import { T } from '../catalog/tech.ts';
import { requirementRef } from '../model/document.ts';
import { clone, unique } from '../shared/data.ts';
import { code as C, fingerprintOf } from '../shared/text.ts';
import { chosen, docsOf, isCustom, nameOf } from './answers.js';
import { STRATEGIES } from './strategies.js';
import { AUTHZ, BOUNDARIES, INVALIDATION, METHODS, RATE_LIMIT, RENDERING, SESSIONS, TENANCY } from './wording.js';

/** JSON with object keys sorted, so the same configuration hashes the same whatever its key order. */
function canonicalJson(v) {
  if (Array.isArray(v)) return '[' + v.map(canonicalJson).join(',') + ']';
  if (v && typeof v === 'object')
    return (
      '{' +
      Object.keys(v)
        .sort()
        .filter((k) => v[k] !== undefined)
        .map((k) => JSON.stringify(k) + ':' + canonicalJson(v[k]))
        .join(',') +
      '}'
    );
  return JSON.stringify(v);
}
/** Identifies what was decided: the ids the app gives to applications and free requirements do not count. */
function fingerprint(c) {
  const x = clone(c);
  x.apps = x.apps.map(({ id, ...r }) => r);
  x.customRequirements = x.customRequirements.map(({ id, ...r }) => (Object.keys(r).length === 1 ? r.text : r));
  return fingerprintOf(canonicalJson(x));
}

function tree(paths) {
  const root = {};
  for (const p of paths) {
    let n = root;
    for (const part of p.split('/')) n = n[part] = n[part] || {};
  }
  const lines = [];
  const walk = (n, pre) => {
    const keys = Object.keys(n).sort((a, b) => {
      const da = Object.keys(n[a]).length > 0,
        db = Object.keys(n[b]).length > 0;
      return da === db ? a.localeCompare(b) : da ? -1 : 1;
    });
    keys.forEach((k, i) => {
      const last = i === keys.length - 1,
        dir = Object.keys(n[k]).length > 0;
      lines.push(pre + (last ? '└── ' : '├── ') + k + (dir ? '/' : ''));
      walk(n[k], pre + (last ? '    ' : '│   '));
    });
  };
  walk(root, '');
  return lines.join('\n');
}
/** Commands that prove one ecosystem is healthy. */
function ecoChecks(e, eco) {
  const pm = e[`pm.${eco}`],
    out = [];
  // Nobody here knows how a toolchain that is not in the catalog runs a command: the check is named, not written.
  const runner = pm && !isCustom(pm) ? { pm, run: T(pm).run } : null;
  const command = (cmd, name) =>
    typeof cmd === 'string' ? { cmd } : cmd && runner ? { cmd: cmd(runner) } : { text: name };
  const push = (item, ref) => item && out.push(Object.assign(item, { ref }));
  if (pm)
    push(
      isCustom(pm) ? { text: `install with ${nameOf(pm)}` } : T(pm).install ? { cmd: T(pm).install } : null,
      'tool:' + eco,
    );
  const lint = e[`lint.${eco}`];
  if (lint) push(command(T(lint).cmd, `${nameOf(lint)} checks`), 'lint:' + eco);
  if (eco === 'ts' && e.tsStrict)
    push(
      command((x) => `${x.run} typecheck`, 'type checks'),
      'ts',
    );
  const test = e[`test.${eco}`];
  if (chosen(test)) push(command(T(test).cmd, `${nameOf(test)} checks`), 'test:' + eco);
  if (ECOSYSTEMS[eco].build && runner) push(command(ECOSYSTEMS[eco].build), null);
  if (eco === 'other') push({ text: 'the standard build, lint and test commands of the language' }, 'tool:other');
  return out;
}

/**
 * The prompt, as blocks of Markdown that name the scopes they come from. `requirements`, `decisions` and
 * `architecture` (the architecture.json a new project starts with, null for an existing one) are what the
 * architecture document says about this configuration.
 */
export function generatePrompt(c, { e, units, plan, an, flows, requirements, decisions, architecture }) {
  const B = [],
    P = (text, refs) => B.push({ text, refs: refs || [] }),
    gap = () => P('');
  const S = STRATEGIES[c.strategy];
  const uById = new Map(units.map((u) => [u.id, u])),
    has = (id) => uById.has(id),
    unit = (id) => uById.get(id);
  const prs = plan.prs,
    prLabel = (id) => 'PR ' + plan.pById.get(id).n;
  const present = plan.ordered.filter((u) => !plan.work.includes(u)),
    isPresent = (u) => present.includes(u);
  const deferral = e.deployDeferral;
  const repo = `${c.repoType === 'new' ? 'New' : 'Existing'} ${e.isMono ? 'monorepo' : 'single-package repository'}`;

  P(`# Bootstrap Implementation — ${c.name}`);
  gap();
  P(
    `> This is the single implementation prompt produced by Architecture Planner (configuration ${fingerprint(c)}). Every PR described below is part of this one prompt.`,
  );
  gap();
  P('## Objective');
  gap();
  if (present.length)
    P(
      `Change the existing repository for **${c.name}**: build only the scopes in the PRs below. Everything listed as already in the repository exists; build on it and do not re-create, replace or reconfigure it. Deliver infrastructure and wiring only: no product features, sample domains, or placeholder business logic.`,
      plan.work.map((u) => u.id),
    );
  else
    P(
      `Bootstrap the ${c.repoType === 'new' ? 'new' : 'existing'} repository for **${c.name}** according to the architecture decisions, the cross-cutting strategies and the ${/^[A-Z][a-z]/.test(S.en) ? S.en[0].toLowerCase() + S.en.slice(1) : S.en} strategy below. Deliver infrastructure and wiring only: no product features, sample domains, or placeholder business logic.`,
    );
  gap();

  P('## 1. Project Context');
  gap();
  P(`- **Project:** ${c.name}`);
  if (c.description.trim()) P(`- **Description:** ${c.description.trim()}`);
  P(`- **Repository:** ${repo}${has('mono') ? ` · **Task orchestrator:** ${nameOf(e.mono)}` : ''}`, ['mono']);
  P(
    `- **Ecosystems:** ${e.ecos.map((x) => e.ecoName(x)).join(', ')}`,
    e.ecos.map((x) => 'tool:' + x),
  );
  gap();
  P('### Applications');
  gap();
  P('| App | Kind | Language | Framework | Path | Dev port |\n|---|---|---|---|---|---|');
  for (const a of e.apps)
    P(
      `| ${C(a.name)} | ${ROLES[a.kind].en} | ${e.ecoName(a.eco)} | ${nameOf(a.fw)}${isCustom(a.fw) ? '*' : ''} | ${C(a.path)} | ${a.port || '—'} |`,
      ['app:' + a.id],
    );
  if (e.apps.some((a) => isCustom(a.fw))) P('\n\\* user-specified framework, not in the catalog.');
  gap();
  P('### Toolchains');
  gap();
  for (const eco of e.ecos) {
    const parts = [e[`pm.${eco}`], e[`lint.${eco}`], e[`test.${eco}`]].filter(chosen).map(nameOf);
    P(`- **${e.ecoName(eco)}:** ${parts.length ? parts.join(' · ') : 'standard toolchain of the language'}`, [
      'tool:' + eco,
      'lint:' + eco,
      'test:' + eco,
    ]);
  }
  gap();
  if (requirements.length) {
    P('### Business requirements');
    gap();
    for (const r of requirements) {
      const head = `**[${r.priority.toUpperCase()}]** ${r.text}`;
      const status = r.met
        ? `addressed by ${r.by.join(', ')}`
        : r.linked
          ? `**unresolved**${r.missingPieces.length ? `: depends on ${r.missingPieces.join(', ')}, which is not in this architecture` : ', see Architecture Decisions'}`
          : null;
      const refs = [requirementRef(r.id), ...an.gaps.filter((g) => g.id === 'gap:' + r.id).map((g) => g.id)];
      if (status) P(`- [${r.met ? 'x' : ' '}] ${head} → ${status}`, refs);
      else
        P(
          `- ${head} *(free-text requirement, not linked to any piece: keep the architecture compatible with it; do not implement it in this bootstrap)*`,
          refs,
        );
      if (r.acceptance) P(`  - Acceptance: ${r.acceptance}`, refs);
    }
    gap();
  }
  if (decisions.length) {
    P('### Recorded decisions');
    gap();
    for (const d of decisions) P(`- Keep **${d.label}**: ${d.reason}`);
    gap();
  }
  P('### Constraints');
  gap();
  if (has('ts'))
    P(
      `- TypeScript ${e.tsStrict === 'strict' ? 'with strict settings plus `noUncheckedIndexedAccess`' : 'with `strict: true`'} in every TypeScript package.`,
      ['ts'],
    );
  if (e.ecos.length > 1)
    P(
      "- Follow each ecosystem's idiomatic project layout and tooling; do not force one language's conventions onto another.",
    );
  if (c.repoType === 'existing')
    P(
      '- The repository already exists. Inspect its structure, conventions and tooling first; adapt what is there instead of re-scaffolding, and never delete existing work to make room for the bootstrap.',
    );
  if (present.length)
    P(
      `- Already in the repository, not to rebuild: ${present.map((u) => u.en).join(', ')}.`,
      present.map((u) => u.id),
    );
  P('- Only the technologies listed under Confirmed selections may be added.');
  gap();

  P('## 2. Architecture Decisions');
  gap();
  P('### Confirmed selections');
  gap();
  for (const u of plan.ordered)
    P(
      `- **${u.area}${u.cat === 'app' ? ` (${u.label})` : ''}:** ${u.name}${u.id === 'db' ? ` via ${nameOf(e.orm)}` : ''}${u.custom ? ' *(user-specified)*' : ''}${isPresent(u) ? ' *(already in the repository)*' : ''}`,
      [u.id],
    );
  gap();
  if (an.customs.length) {
    P('### User-specified solutions (not in the catalog)');
    gap();
    P(
      'These were named by the user and are not part of the Architecture Planner catalog. Confirm each one exists and fits the rest of the stack, and use its official documentation. If one cannot be found or is incompatible, stop and report it; do not substitute another technology.',
    );
    gap();
    for (const x of an.customs)
      P(`- **${x.en}:** ${nameOf(x.answer)}${docsOf(x.answer) ? ` — ${docsOf(x.answer)}` : ''}`, x.ref ? [x.ref] : []);
    gap();
  }

  P('### Cross-cutting strategies');
  gap();
  P(
    'These decisions connect the applications, data and infrastructure. Implement each one once, as a shared module, and make features use it instead of re-implementing it.',
  );
  gap();
  if (has('auth')) {
    P(
      `- **Authentication:** ${nameOf(e.auth)} with ${e.authMethods.map((m) => METHODS[m].text).join(', ')}. Sessions: ${SESSIONS[e.authSession].summary}. Enforced ${BOUNDARIES[e.authBoundary].summary(C(e.host.name))}.`,
      ['auth'],
    );
    P(
      has('authz')
        ? `- **Authorization:** ${AUTHZ[e.authz].name}; failures map to 403.`
        : '- **Authorization:** authenticated users can access everything (explicit decision).',
      has('authz') ? ['authz'] : [],
    );
  }
  if (has('tenancy')) P(`- **Tenant isolation:** ${TENANCY[e.tenancy].name}.`, ['tenancy']);
  if (has('cdn'))
    P(
      `- **Rendering & HTTP caching:** ${e.rendering ? RENDERING[e.rendering].summary + '; ' : ''}${e.cdn === 'swr' ? 'the CDN caches public responses with stale-while-revalidate; personalized responses are private, no-store.' : 'the CDN caches immutable static assets only.'}`,
      ['cdn'],
    );
  if (has('cache'))
    P(
      `- **Server cache:** ${unit('cache').backedBy}, invalidated ${INVALIDATION[e.invalidation].summary}.`,
      ['cache'].concat(has('redis') ? ['redis'] : []),
    );
  if (has('clientCache'))
    P(`- **Client cache:** ${nameOf(e.clientCache)}; mutations invalidate affected queries.`, ['clientCache']);
  if (has('redis')) P(`- **Shared Redis:** one client shared by ${unit('redis').usersEn.join(', ')}.`, ['redis']);
  if (has('errors'))
    P(
      `- **Errors & validation:** ${nameOf(e.validation)} at every boundary${e.errors === 'typed' ? '; semantic application errors converted once at the edge' : '; framework default errors'}.`,
      ['errors'],
    );
  if (has('env')) P('- **Configuration:** environment validated at startup in every app.', ['env']);
  if (has('logging') || has('observability'))
    P(
      `- **Observability:** ${[has('logging') && `structured logs (${unit('logging').sub})`, chosen(e.errorTracking) && `${nameOf(e.errorTracking)} error tracking`, chosen(e.tracing) && `${nameOf(e.tracing)} traces`].filter(Boolean).join(', ')}.`,
      ['logging', 'observability'],
    );
  if (has('ratelimit'))
    P(`- **Rate limiting:** ${RATE_LIMIT[e.rateLimit].summary} on auth and public write endpoints.`, ['ratelimit']);
  if (has('jobs'))
    P(`- **Background work:** ${nameOf(e.jobs)}; jobs are idempotent, carry ids only and are enqueued after commit.`, [
      'jobs',
    ]);
  gap();

  P('### System flows');
  gap();
  P(
    'Use these flows as the reference for where each concern lives. Steps run top to bottom; any step may answer early.',
  );
  gap();
  for (const f of flows) {
    P(`#### ${f.title}`);
    gap();
    f.stations
      .filter((s) => !s.async)
      .forEach((s, i) => {
        const lines = s.checks.length ? s.checks.map((k) => `   - ${k.detail}`).join('\n') : '   - Passes through.';
        P(
          `${i + 1}. **${s.kicker}: ${s.label}**${s.sub && s.sub !== '—' ? ` (${s.sub})` : ''}\n${lines}`,
          s.checks.flatMap((k) => k.ref.split(' ')),
        );
      });
    const asyncS = f.stations.filter((s) => s.async);
    if (asyncS.length) {
      gap();
      P('Outside the request:');
      asyncS.forEach((s) =>
        P(
          `- **${s.kicker}: ${s.label}**\n${s.checks.map((k) => `  - ${k.detail}`).join('\n')}`,
          s.checks.map((k) => k.ref),
        ),
      );
    }
    gap();
  }
  if (flows.length && flows[0].rails.length) {
    flows[0].rails.forEach((r) => P(`- **Across every flow:** ${r.detail}`, r.refs));
    gap();
  }

  P('### Explicit exclusions');
  gap();
  if (an.ex.length) for (const x of an.ex) P(`- ${x.en}`);
  else P('- None.');
  gap();
  P('### Unresolved decisions');
  gap();
  if (!an.gaps.length) P('- None.');
  for (const g of an.gaps) {
    if (g.req)
      P(
        `- **${g.en}:** required by “${g.req.text}”, but nothing was selected. Do not pick a technology on your own; document the gap and report it.`,
        [g.id, requirementRef(g.req.id)],
      );
    else if (deferral)
      P(
        `- **Deployment target:** deferred. ${deferral.reason} Reopen when: ${deferral.condition} Do not configure any hosting or deployment.`,
        [g.id],
      );
    else
      P(
        '- **Deployment target:** not decided. Do not configure any hosting or deployment. Mention it in the completion report.',
        [g.id],
      );
  }
  gap();

  P('## 3. Implementation Strategy');
  gap();
  const allIds = prs.flatMap((p) => p.units.map((u) => u.id));
  if (c.strategy === 'single') {
    P(`- **Strategy:** ${S.en}. Implement everything on one branch and open exactly one PR.`, allIds);
    P(
      `- **Sequence:** commit stage by stage in this order: ${plan.work.map((u, i) => `${i + 1}. ${u.en}`).join(' → ')}.`,
      allIds,
    );
    P('- **Dependencies:** each stage may rely only on stages committed before it.');
    P('- **Parallelization:** none; stages are sequential inside the single PR.');
  } else {
    P(`- **Strategy:** ${S.en}, ${prs.length} PRs in total.`, allIds);
    const levels = [];
    prs.forEach((p) => (levels[p.level] = levels[p.level] || []).push(p));
    P(
      `- **Sequence:** ${levels.map((l) => (l.length > 1 ? `{${l.map((p) => 'PR ' + p.n).join(', ')}}` : 'PR ' + l[0].n)).join(' → ')}`,
      allIds,
    );
    P('- **Dependencies:**', allIds);
    for (const p of prs)
      P(
        `  - PR ${p.n} — ${p.title}: ${p.direct.length ? 'depends on ' + p.direct.map(prLabel).join(', ') : 'no prerequisites'}`,
        p.units.map((u) => u.id),
      );
    const par = levels.filter((l) => l.length > 1);
    if (par.length)
      for (const l of par)
        P(
          `- **Parallelization:** ${l.map((p) => 'PR ' + p.n).join(', ')} share their prerequisites and may be developed in parallel on separate branches. Merge them in numeric order and rebase the later ones before merging.`,
          l.flatMap((p) => p.units.map((u) => u.id)),
        );
    else P('- **Parallelization:** none; every PR depends on the previous one.');
    P(
      '- **Boundaries:** each PR contains only its listed scope. Work that belongs to another PR stays out, even if it is small.',
    );
  }
  gap();

  P('## 4. Implementation Instructions');
  gap();
  P('### Before you start');
  gap();
  P(
    `- Inspect the repository before changing anything: ${C('git status')}, existing manifests, configs, CI files and README.`,
  );
  P(
    '- Consult the official documentation linked in each scope for current commands and options. Prefer official generators and CLIs over hand-written boilerplate, and use current stable versions.',
  );
  const skills = unique(units.map((u) => u.skill).filter(Boolean));
  if (skills.length)
    P(
      `- Optional skill references: ${skills.map(C).join(', ')}. Consult them if they are available in your environment; do not assume they are installed.`,
      units.filter((u) => u.skill).map((u) => u.id),
    );
  P('- Make the smallest change that satisfies each scope. Do not refactor, rename or reformat unrelated files.');
  gap();
  const unitBlock = (u, h) => {
    const L = [`${h} ${u.en}${u.cat === 'app' ? ` — ${u.name}` : ''}`, ''];
    u.act.forEach((a) => L.push(`- ${a}`));
    if (u.docs) L.push(`- Docs: ${u.docs}`);
    return L.join('\n');
  };
  for (const p of prs) {
    const ids = p.units.map((u) => u.id);
    if (c.strategy === 'single') {
      P('### Single PR — Bootstrap', ids);
      gap();
      P(`**Scope:** ${p.units.map((u) => u.en).join(', ')}.`, ids);
      gap();
      p.units.forEach((u, i) => {
        P(unitBlock(u, `#### Stage ${i + 1} —`), [u.id]);
        P('\n**Validation before the next stage:**\n' + u.val.map((v) => `- ${v}`).join('\n'), [u.id]);
        gap();
      });
      if (architecture) {
        P(`**Also in this PR:** ${architecture.firstPr}`);
        gap();
      }
    } else {
      P(`### PR ${p.n} — ${p.title}`, ids);
      gap();
      P(
        `**Depends on:** ${p.direct.length ? p.direct.map(prLabel).join(', ') + ' (must be merged first)' : 'nothing, start here'}`,
        ids,
      );
      P(`**Scope:** ${p.units.map((u) => u.en).join(', ')}`, ids);
      const others = prs.filter((o) => o !== p).map((o) => 'PR ' + o.n);
      if (others.length)
        P(`**Out of scope:** everything assigned to ${others.length > 3 ? 'other PRs' : others.join(', ')}.`, ids);
      gap();
      if (p.units.length === 1) {
        const u = p.units[0];
        u.act.forEach((a) => P(`- ${a}`, [u.id]));
        if (u.docs) P(`- Docs: ${u.docs}`, [u.id]);
      } else
        p.units.forEach((u, i) => {
          P(unitBlock(u, '####'), [u.id]);
          if (i < p.units.length - 1) gap();
        });
      gap();
      if (architecture && p === prs[0]) {
        P(`**Also in this PR:** ${architecture.firstPr}`);
        gap();
      }
      P('**Validation:**', ids);
      p.units.flatMap((u) => u.val.map((v) => ({ v, id: u.id }))).forEach((x) => P(`- ${x.v}`, [x.id]));
      gap();
    }
  }

  P('## 5. Validation');
  gap();
  P('### Required checks');
  gap();
  for (const eco of e.ecos) {
    const cmds = ecoChecks(e, eco),
      apps = e.apps
        .filter((a) => a.eco === eco)
        .map((a) => C(a.path))
        .join(', ');
    P(
      `- **${e.ecoName(eco)}** (${apps}): ${cmds.map((x) => (x.cmd ? C(x.cmd) : x.text)).join(' · ')}`,
      cmds
        .map((x) => x.ref)
        .filter(Boolean)
        .concat(e.apps.filter((a) => a.eco === eco).map((a) => 'app:' + a.id)),
    );
  }
  if (has('e2e')) P(`- **End-to-end:** ${nameOf(e.e2e)} headless run.`, ['e2e']);
  if (has('mono'))
    P(`- **Root:** ${nameOf(e.mono)} runs every app's lint, test and build tasks from the repository root.`, ['mono']);
  gap();
  P('### Testing expectations');
  gap();
  const testUnits = units.filter((u) => u.id.startsWith('test:'));
  P(
    testUnits.length
      ? `- At least one meaningful test per application (${testUnits.map((u) => u.name).join(', ')}), plus the tests listed in each scope (cache, authorization, rate limit, webhooks…).`
      : '- Unit tests are explicitly excluded; do not add a test runner.',
    testUnits.map((u) => u.id),
  );
  if (e.e2e !== null)
    P(
      has('e2e')
        ? `- One ${nameOf(e.e2e)} smoke test per UI application, passing headless.`
        : '- End-to-end tests are explicitly excluded.',
      ['e2e'],
    );
  gap();
  P('### CI requirements');
  gap();
  if (has('ci')) {
    P(
      `- ${nameOf(e.ci)} runs ${e.ciMode === 'parallel' ? 'lint, type checks, tests and build as parallel jobs per ecosystem' : 'all checks in a single sequential job'} on every PR.`,
      ['ci'],
    );
    P('- CI must be green on the PR that introduces it before the bootstrap is considered done.', ['ci']);
  } else P('- CI is explicitly excluded. Run every required check locally instead.');
  if (c.strategy !== 'single') {
    gap();
    P('### After each PR');
    gap();
    P(
      "- Run that PR's validation list plus every check introduced by earlier PRs. Do not start a dependent PR while its prerequisites are failing.",
    );
  }
  gap();

  P('## 6. Execution Rules');
  gap();
  [
    c.strategy === 'single'
      ? 'Deliver everything in exactly one PR; keep commits ordered by stage.'
      : 'Respect the PR strategy: one PR per section above, in dependency order.',
    'Complete prerequisites before dependent work.',
    c.strategy !== 'single' ? 'Do not combine independent PRs; the separation was requested.' : null,
    'Do not introduce technologies that are not in Confirmed selections.',
    an.customs.length
      ? 'Treat user-specified solutions as confirmed choices, but verify them and report instead of substituting.'
      : null,
    'Implement cross-cutting strategies once, as shared modules; features must use them instead of re-implementing auth checks, caching, errors or logging.',
    'Do not invent configuration values, credentials, tokens or URLs. Use `.env.example` with names only.',
    architecture ? architecture.rule : null,
    'Respect existing repository conventions when they conflict with defaults.',
    'Report blockers and unresolved decisions instead of guessing.',
    'Do not claim a PR was created or merged unless you actually performed that action.',
    'Do not assume repository write access or hosting permissions. If you cannot push or open PRs, prepare branches and describe them.',
  ]
    .filter(Boolean)
    .forEach((r) => P(`- ${r}`));
  gap();

  P('## 7. Definition of Done');
  gap();
  P('### Expected final infrastructure');
  gap();
  P('```text\n' + tree(unique(['README.md', '.gitignore', ...units.flatMap((u) => u.files)])) + '\n```');
  gap();
  const vars = unique(units.flatMap((u) => u.env));
  if (vars.length) {
    P('### Environment variables (names only)');
    gap();
    for (const v of vars)
      P(
        `- ${C(v)}`,
        units
          .filter((u) => u.env.includes(v))
          .slice(0, 1)
          .map((u) => u.id),
      );
    gap();
  }
  P('### Required results');
  gap();
  P('- Every required check in section 5 passes locally' + (has('ci') ? ' and in CI.' : '.'));
  for (const a of e.apps)
    P(a.port ? `- ${C(a.name)} starts on port ${a.port}.` : `- ${C(a.name)} starts and stops cleanly.`, [
      'app:' + a.id,
    ]);
  gap();
  const verifiable = requirements.filter((r) => r.met && r.priority === 'must' && r.acceptance);
  if (verifiable.length) {
    P('### Acceptance criteria (must-have requirements)');
    gap();
    for (const r of verifiable) P(`- [ ] ${r.acceptance}`, [requirementRef(r.id)]);
    gap();
  }
  P('### Documentation');
  gap();
  P(
    '- README: setup steps per ecosystem, application list with ports, available tasks, the system flows above, and every environment variable by name.',
  );
  P(`- One ${C('.env.example')} per application listing required variables without values.`);
  if (an.gaps.length)
    P(
      '- README section “Open decisions” listing every unresolved decision above.',
      an.gaps.map((g) => g.id),
    );
  gap();
  P('### Completion report');
  gap();
  P('Finish with a report that covers:');
  [
    'Implemented infrastructure, grouped by PR or stage.',
    c.strategy === 'single'
      ? 'The PR created or prepared, with its link only if it exists.'
      : 'PRs created or prepared, with links only if they exist.',
    'Validation results for every required check.',
    'Required secrets and environment variables.',
    'Unresolved decisions, blockers and any deviation from this prompt, with the reason.',
  ].forEach((x) => P(`- ${x}`));
  if (architecture) {
    gap();
    architecture.lines.forEach((t, i) => {
      P(t);
      if (i < architecture.lines.length - 1) gap();
    });
  }
  return B;
}

export { fingerprint };
