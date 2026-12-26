import { CATALOG_VERSION } from '../catalog/version.js';
import { cap, ECOSYSTEMS } from '../catalog/ecosystems.js';
import { T, isCustom, tl, docsOf } from '../catalog/tech.js';
import { APP_KINDS } from '../catalog/taxonomy.js';
import { STRATEGIES } from '../catalog/strategies.js';
import { REQUIREMENTS } from '../catalog/requirements.js';
import { clone } from '../shared/util.js';
import { ecoName } from '../configuration/normalize.js';
import { C, AUTHZ, TENANCY, METHODS, prefix, modulePath } from '../planner/units.js';
/* =========================================================================
   generator/ — ONE deterministic Markdown prompt, made of traceable blocks
   ========================================================================= */
function fnv(s){ let h = 0x811c9dc5; for (let i = 0; i < s.length; i++){ h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return h.toString(16).padStart(8,'0'); }
/** JSON with object keys sorted, so the same configuration hashes the same whatever its key order. */
function canonicalJson(v){
  if (Array.isArray(v)) return '[' + v.map(canonicalJson).join(',') + ']';
  if (v && typeof v === 'object') return '{' + Object.keys(v).sort().filter(k => v[k] !== undefined).map(k => JSON.stringify(k) + ':' + canonicalJson(v[k])).join(',') + '}';
  return JSON.stringify(v);
}
function fingerprint(c){ const x = clone(c); x.apps = x.apps.map(({id, ...r}) => r); x.customRequirements = x.customRequirements.map(({id, ...r}) => Object.keys(r).length === 1 ? r.text : r); return fnv(CATALOG_VERSION + canonicalJson(x)); }

function tree(paths){
  const root = {};
  for (const p of paths){ let n = root; for (const part of p.split('/')) n = n[part] = n[part] || {}; }
  const lines = [];
  const walk = (n, pre) => {
    const keys = Object.keys(n).sort((a,b) => { const da = Object.keys(n[a]).length > 0, db = Object.keys(n[b]).length > 0; return da === db ? a.localeCompare(b) : (da ? -1 : 1); });
    keys.forEach((k, i) => { const last = i === keys.length-1, dir = Object.keys(n[k]).length > 0;
      lines.push(pre + (last ? '└── ' : '├── ') + k + (dir ? '/' : '')); walk(n[k], pre + (last ? '    ' : '│   ')); });
  };
  walk(root, ''); return lines.join('\n');
}
function expectedPaths(e, units){
  const has = id => units.some(u => u.id === id), P = ['README.md', '.gitignore'];
  const byEco = eco => e.apps.filter(a => a.eco === eco);
  if (e.ecos.includes('ts')){
    P.push('.nvmrc');
    if (e.isMono || e.apps[0].eco === 'ts') P.push('package.json');
    if (e.isMono && e['pm.ts'] === 'pnpm') P.push('pnpm-workspace.yaml');
    P.push(e.isMono ? 'packages/tsconfig/base.json' : 'tsconfig.json');
  }
  if (has('mono')) P.push({turborepo:'turbo.json', nx:'nx.json', moon:'.moon/workspace.yml', task:'Taskfile.yml'}[e.mono]);
  if (e.isMono && byEco('go').length > 1) P.push('go.work');
  if (e.isMono && byEco('rust').length > 1) P.push('Cargo.toml');
  if (byEco('dotnet').length) P.push(`${cap(e.name || 'app')}.sln`, 'global.json');
  for (const a of e.apps){
    const b = prefix(a), m = ECOSYSTEMS[a.eco].manifest(e[`pm.${a.eco}`], a);
    if (m) P.push(b + m);
    if (a.eco === 'ts' && e.isMono) P.push(b + 'tsconfig.json');
    P.push(b + '.env.example');
  }
  if (has('env')) P.push(modulePath(e, 'env'));
  if (has('db') && !isCustom(e.orm) && e.host) P.push(e.host.eco === 'ts' && e.isMono ? `packages/database/${T(e.orm).file.split('/').pop()}` : prefix(e.host) + T(e.orm).file);
  for (const m of ['redis','logger','storage','email']) if (has(m === 'logger' ? 'logging' : m)) P.push(modulePath(e, m));
  if (has('cache') && e.serverCache !== 'framework') P.push(modulePath(e, 'cache'));
  if (has('jobs') && T(e.jobs).worker) P.push(modulePath(e, 'jobs'));
  if (has('apiLayer')){ if (e.apiLayer === 'trpc') P.push(modulePath(e, 'trpc')); else if (e.apiLayer === 'connect') P.push('proto/health/v1/health.proto', 'buf.yaml'); }
  for (const eco of e.ecos){
    for (const k of ['lint','test']){
      const t = e[`${k}.${eco}`]; if (!t || isCustom(t) || !T(t).file) continue;
      const apps = byEco(eco);
      P.push(eco === 'ts' || apps.length !== 1 ? T(t).file : prefix(apps[0]) + T(t).file);
    }
  }
  for (const id of ['hooks','e2e','ci']) if (has(id) && T(e[id]).file) P.push(T(e[id]).file);
  if (has('deploy') && (e.deploy === 'docker' || e.deploy === 'kubernetes')){ for (const a of e.apps) P.push(prefix(a) + 'Dockerfile'); P.push(e.deploy === 'docker' ? 'docker-compose.yml' : 'deploy/kustomization.yaml'); }
  return [...new Set(P.filter(Boolean))];
}
function envVars(e, units){
  const has = id => units.some(u => u.id === id), v = [];
  if (has('db')) v.push(['DATABASE_URL','db']);
  if (has('redis')) v.push(['REDIS_URL','redis']);
  if (has('auth')){ (T(e.auth).env || []).forEach(x => v.push([x,'auth'])); if (e.authMethods.includes('oauth') && !T(e.auth).managed) ['GOOGLE_CLIENT_ID','GOOGLE_CLIENT_SECRET','GITHUB_CLIENT_ID','GITHUB_CLIENT_SECRET'].forEach(x => v.push([x,'auth'])); }
  for (const id of ['jobs','storage','email','payments']) if (has(id)) (T(e[id]).env || []).forEach(x => v.push([x,id]));
  if (e.errorTracking === 'sentry') v.push(['SENTRY_DSN','observability']);
  if (e.tracing === 'opentelemetry') v.push(['OTEL_EXPORTER_OTLP_ENDPOINT','observability']);
  const seen = new Set(); return v.filter(([k]) => !seen.has(k) && seen.add(k));
}
/** Commands that prove one ecosystem is healthy. */
function ecoChecks(e, eco){
  const pm = e[`pm.${eco}`], out = [];
  const x = {pm, run: T(pm).run || 'npm run', r: pm === 'poetry' ? 'poetry run ' : 'uv run ', w: pm === 'maven' ? './mvnw' : './gradlew'};
  const push = (item, ref) => item && out.push(Object.assign(item, {ref}));
  const cmdOf = id => isCustom(id) ? {text:`${tl(id)} checks`} : T(id).cmd ? {cmd:T(id).cmd(x)} : null;
  if (pm) push(isCustom(pm) ? {text:`install with ${tl(pm)}`} : T(pm).install ? {cmd:T(pm).install} : null, 'tool:'+eco);
  const lint = e[`lint.${eco}`]; if (lint) push(cmdOf(lint), 'lint:'+eco);
  if (eco === 'ts' && e.tsStrict) push({cmd:`${x.run} typecheck`}, 'ts');
  const test = e[`test.${eco}`]; if (test && test !== 'none') push(cmdOf(test), 'test:'+eco);
  const b = ECOSYSTEMS[eco].build; if (b && !isCustom(pm)) push({cmd:b(x)}, null);
  if (eco === 'other') push({text:'the standard build, lint and test commands of the language'}, 'tool:other');
  return out;
}

/**
 * `view`, when given, comes from the architecture model: `requirements` (stage 3), each with its
 * priority, acceptance criterion and the pieces that meet it, and `decisions` (stage 4), the reasons
 * recorded for keeping a piece. Without it the prompt is the legacy one.
 */
function generatePrompt(c, e, units, plan, an, flows, view = null){
  const requirements = view && view.requirements, decisions = (view && view.decisions) || [];
  // A new project's architecture.json (lines of its appendix) and the words around it, from the model.
  const architecture = (view && view.architecture) || null, archFile = view && view.architectureFile;
  const B = [], P = (text, refs) => B.push({text, refs: refs || []}), gap = () => P('');
  const S = STRATEGIES[c.strategy];
  const uById = new Map(units.map(u => [u.id, u])), has = id => uById.has(id);
  const prs = plan.prs, prLabel = id => 'PR ' + plan.pById.get(id).n;
  const present = plan.ordered.filter(u => !plan.work.includes(u)), isPresent = u => present.includes(u);
  const repo = `${c.repoType === 'new' ? 'New' : 'Existing'} ${e.isMono ? 'monorepo' : 'single-package repository'}`;

  P(`# Bootstrap Implementation — ${c.name}`); gap();
  P(`> This is the single implementation prompt produced by Bootstrap Planner (catalog v${CATALOG_VERSION}, configuration ${fingerprint(c)}). Every PR described below is part of this one prompt.`); gap();
  P('## Objective'); gap();
  if (present.length) P(`Change the existing repository for **${c.name}**: build only the scopes in the PRs below. Everything listed as already in the repository exists; build on it and do not re-create, replace or reconfigure it. Deliver infrastructure and wiring only: no product features, sample domains, or placeholder business logic.`, plan.work.map(u => u.id));
  else P(`Bootstrap the ${c.repoType === 'new' ? 'new' : 'existing'} repository for **${c.name}** according to the architecture decisions, the cross-cutting strategies and the ${/^[A-Z][a-z]/.test(S.en) ? S.en[0].toLowerCase() + S.en.slice(1) : S.en} strategy below. Deliver infrastructure and wiring only: no product features, sample domains, or placeholder business logic.`); gap();

  P('## 1. Project Context'); gap();
  P(`- **Project:** ${c.name}`);
  if (c.description.trim()) P(`- **Description:** ${c.description.trim()}`);
  P(`- **Repository:** ${repo}${has('mono') ? ` · **Task orchestrator:** ${tl(e.mono)}` : ''}`, ['mono']);
  P(`- **Ecosystems:** ${e.ecos.map(x => ecoName(e, x)).join(', ')}`, e.ecos.map(x => 'tool:'+x));
  gap();
  P('### Applications'); gap();
  P('| App | Kind | Language | Framework | Path | Dev port |\n|---|---|---|---|---|---|');
  for (const a of e.apps) P(`| ${C(a.name)} | ${APP_KINDS[a.kind].en} | ${a.eco === 'other' ? ecoName(e, 'other') : ECOSYSTEMS[a.eco].label} | ${tl(a.fw)}${a.framework === 'custom' ? '*' : ''} | ${C(a.path)} | ${a.port || '—'} |`, ['app:'+a.id]);
  if (e.apps.some(a => a.framework === 'custom')) P('\n\\* user-specified framework, not in the catalog.');
  gap();
  P('### Toolchains'); gap();
  for (const eco of e.ecos){
    const parts = [e[`pm.${eco}`], e[`lint.${eco}`], e[`test.${eco}`]].filter(x => x && x !== 'none').map(tl);
    P(`- **${ecoName(e, eco)}:** ${parts.length ? parts.join(' · ') : 'standard toolchain of the language'}`, ['tool:'+eco, 'lint:'+eco, 'test:'+eco]);
  }
  gap();
  if (requirements && requirements.length){
    P('### Business requirements'); gap();
    for (const r of requirements){
      const head = `**[${r.priority.toUpperCase()}]** ${r.text}`;
      const status = r.met ? `addressed by ${r.by.join(', ')}`
        : r.linked ? `**unresolved**${r.missingPieces.length ? `: depends on ${r.missingPieces.join(', ')}, which is not in this architecture` : ', see Architecture Decisions'}`
        : null;
      const refs = ['req:' + (r.catalogId || 'free:' + r.formId), ...(r.met ? [] : r.catalogId ? ['gap:' + r.catalogId] : [])];
      if (status) P(`- [${r.met ? 'x' : ' '}] ${head} → ${status}`, refs);
      else P(`- ${head} *(free-text requirement, not linked to any piece: keep the architecture compatible with it; do not implement it in this bootstrap)*`, refs);
      if (r.acceptance) P(`  - Acceptance: ${r.acceptance}`, refs);
    }
    gap();
  } else if (an.reqs.length || an.free.length){
    P('### Business requirements'); gap();
    for (const {r, sat} of an.reqs){
      if (sat) P(`- [x] ${r.en} → addressed by ${sat.map(id => C(uById.get(id).en)).join(', ')}`, ['req:'+r.id].concat(sat));
      else P(`- [ ] ${r.en} → **unresolved**, see Architecture Decisions`, ['req:'+r.id, 'gap:'+r.id]);
    }
    for (const f of an.free) P(`- ${f.text} *(free-text requirement: keep the architecture compatible with it; do not implement it in this bootstrap)*`, ['req:free:'+f.id]);
    gap();
  }
  if (decisions.length){
    P('### Recorded decisions'); gap();
    for (const d of decisions) P(`- Keep **${d.label}**: ${d.reason}`, d.refs || []);
    gap();
  }
  P('### Constraints'); gap();
  if (has('ts')) P(`- TypeScript ${e.tsStrict === 'strict' ? 'with strict settings plus `noUncheckedIndexedAccess`' : 'with `strict: true`'} in every TypeScript package.`, ['ts']);
  if (e.ecos.length > 1) P('- Follow each ecosystem\'s idiomatic project layout and tooling; do not force one language\'s conventions onto another.');
  if (c.repoType === 'existing') P('- The repository already exists. Inspect its structure, conventions and tooling first; adapt what is there instead of re-scaffolding, and never delete existing work to make room for the bootstrap.');
  if (present.length) P(`- Already in the repository, not to rebuild: ${present.map(u => u.en).join(', ')}.`, present.map(u => u.id));
  P('- Only the technologies listed under Confirmed selections may be added.');
  gap();

  P('## 2. Architecture Decisions'); gap();
  P('### Confirmed selections'); gap();
  for (const u of plan.ordered) P(`- **${u.area}${u.cat === 'app' ? ` (${u.label})` : ''}:** ${tl(u.tech)}${u.id === 'db' ? ` via ${tl(e.orm)}` : ''}${u.custom ? ' *(user-specified)*' : ''}${isPresent(u) ? ' *(already in the repository)*' : ''}`, [u.id]);
  gap();
  if (an.customs.length){
    P('### User-specified solutions (not in the catalog)'); gap();
    P('These were named by the user and are not part of the Bootstrap Planner catalog. Confirm each one exists and fits the rest of the stack, and use its official documentation. If one cannot be found or is incompatible, stop and report it; do not substitute another technology.'); gap();
    for (const x of an.customs){
      const name = x.id ? tl(x.id) : (x.name || '').trim(), docs = x.id ? docsOf(x.id) : null;
      const ref = x.id && units.find(u => u.tech === x.id);
      P(`- **${x.en}:** ${name}${docs ? ` — ${docs}` : ''}`, ref ? [ref.id] : []);
    }
    gap();
  }

  P('### Cross-cutting strategies'); gap();
  P('These decisions connect the applications, data and infrastructure. Implement each one once, as a shared module, and make features use it instead of re-implementing it.'); gap();
  if (has('auth')){
    P(`- **Authentication:** ${tl(e.auth)} with ${e.authMethods.map(m => METHODS[m]).join(', ')}. Sessions: ${({'db-session':'database-backed, revocable, httpOnly cookie', jwt:'short-lived JWT access tokens with rotating refresh tokens', managed:'managed by the provider'})[e.authSession]}. Enforced ${({server:'on the server in every protected page/route', middleware:'by middleware as a fast path and re-checked on the server', 'api-guard':`by an API guard in ${C(e.host.name)}`})[e.authBoundary]}.`, ['auth']);
    P(has('authz') ? `- **Authorization:** ${AUTHZ[e.authz][1]}; failures map to 403.` : '- **Authorization:** authenticated users can access everything (explicit decision).', has('authz') ? ['authz'] : []);
  }
  if (has('tenancy')) P(`- **Tenant isolation:** ${TENANCY[e.tenancy][1]}.`, ['tenancy']);
  if (has('cdn')) P(`- **Rendering & HTTP caching:** ${e.rendering ? ({hybrid:'hybrid static + revalidation', ssr:'server-rendered per request', spa:'client-rendered SPA'})[e.rendering] + '; ' : ''}${e.cdn === 'swr' ? 'the CDN caches public responses with stale-while-revalidate; personalized responses are private, no-store.' : 'the CDN caches immutable static assets only.'}`, ['cdn']);
  if (has('cache')) P(`- **Server cache:** ${uById.get('cache').sub.split(' · ')[0]}, invalidated ${({ttl:'by TTL', tags:'by tags in the mutating module', events:'by invalidation events after writes'})[e.invalidation]}.`, ['cache'].concat(has('redis') ? ['redis'] : []));
  if (has('clientCache')) P(`- **Client cache:** ${tl(e.clientCache)}; mutations invalidate affected queries.`, ['clientCache']);
  if (has('redis')) P(`- **Shared Redis:** one client shared by ${uById.get('redis').usersEn.join(', ')}.`, ['redis']);
  if (has('errors')) P(`- **Errors & validation:** ${tl(e.validation)} at every boundary${e.errors === 'typed' ? '; semantic application errors converted once at the edge' : '; framework default errors'}.`, ['errors']);
  if (has('env')) P('- **Configuration:** environment validated at startup in every app.', ['env']);
  if (has('logging') || has('observability')) P(`- **Observability:** ${[has('logging') && `structured logs (${uById.get('logging').sub})`, e.errorTracking && e.errorTracking !== 'none' && `${tl(e.errorTracking)} error tracking`, e.tracing && e.tracing !== 'none' && `${tl(e.tracing)} traces`].filter(Boolean).join(', ')}.`, ['logging','observability']);
  if (has('ratelimit')) P(`- **Rate limiting:** ${e.rateLimit === 'redis' ? 'Redis sliding window shared by all instances' : 'in-memory per instance'} on auth and public write endpoints.`, ['ratelimit']);
  if (has('jobs')) P(`- **Background work:** ${tl(e.jobs)}; jobs are idempotent, carry ids only and are enqueued after commit.`, ['jobs']);
  gap();

  P('### System flows'); gap();
  P('Use these flows as the reference for where each concern lives. Steps run top to bottom; any step may answer early.'); gap();
  for (const f of flows){
    P(`#### ${f.title}`); gap();
    f.stations.filter(s => !s.async).forEach((s, i) => {
      const lines = s.checks.length ? s.checks.map(k => `   - ${k.detail}`).join('\n') : '   - Passes through.';
      P(`${i+1}. **${s.kicker}: ${s.label}**${s.sub && s.sub !== '—' ? ` (${s.sub})` : ''}\n${lines}`, s.checks.flatMap(k => k.ref.split(' ')));
    });
    const asyncS = f.stations.filter(s => s.async);
    if (asyncS.length){ gap(); P('Outside the request:'); asyncS.forEach(s => P(`- **${s.kicker}: ${s.label}**\n${s.checks.map(k => `  - ${k.detail}`).join('\n')}`, s.checks.map(k => k.ref))); }
    gap();
  }
  if (flows.length && flows[0].rails.length){ flows[0].rails.forEach(r => P(`- **Across every flow:** ${r.detail}`, r.refs)); gap(); }

  P('### Explicit exclusions'); gap();
  if (an.ex.length) for (const x of an.ex) P(`- ${x.en}`); else P('- None.');
  gap();
  P('### Unresolved decisions'); gap();
  if (!an.gaps.length) P('- None.');
  for (const g of an.gaps){
    const r = g.req && REQUIREMENTS.find(x => x.id === g.req);
    const deferred = g.id === 'gap:deploy' && c.deferrals && c.deferrals.deploy;
    if (deferred) P(`- **Deployment target:** deferred. ${deferred.reason} Reopen when: ${deferred.condition} Do not configure any hosting or deployment.`, [g.id]);
    else if (g.id === 'gap:deploy') P('- **Deployment target:** not decided. Do not configure any hosting or deployment. Mention it in the completion report.', [g.id]);
    else P(`- **${g.en}:** required by “${r.en}”, but nothing was selected. Do not pick a technology on your own; document the gap and report it.`, [g.id, 'req:'+g.req]);
  }
  gap();

  P('## 3. Implementation Strategy'); gap();
  const allIds = prs.flatMap(p => p.units.map(u => u.id));
  if (c.strategy === 'single'){
    P(`- **Strategy:** ${S.en}. Implement everything on one branch and open exactly one PR.`, allIds);
    P(`- **Sequence:** commit stage by stage in this order: ${plan.work.map((u, i) => `${i+1}. ${u.en}`).join(' → ')}.`, allIds);
    P('- **Dependencies:** each stage may rely only on stages committed before it.');
    P('- **Parallelization:** none; stages are sequential inside the single PR.');
  } else {
    P(`- **Strategy:** ${S.en}, ${prs.length} PRs in total.`, allIds);
    const levels = []; prs.forEach(p => (levels[p.level] = levels[p.level] || []).push(p));
    P(`- **Sequence:** ${levels.map(l => l.length > 1 ? `{${l.map(p => 'PR '+p.n).join(', ')}}` : 'PR '+l[0].n).join(' → ')}`, allIds);
    P('- **Dependencies:**', allIds);
    for (const p of prs) P(`  - PR ${p.n} — ${p.title}: ${p.direct.length ? 'depends on ' + p.direct.map(prLabel).join(', ') : 'no prerequisites'}`, p.units.map(u => u.id));
    const par = levels.filter(l => l.length > 1);
    if (par.length) for (const l of par) P(`- **Parallelization:** ${l.map(p => 'PR '+p.n).join(', ')} share their prerequisites and may be developed in parallel on separate branches. Merge them in numeric order and rebase the later ones before merging.`, l.flatMap(p => p.units.map(u => u.id)));
    else P('- **Parallelization:** none; every PR depends on the previous one.');
    P('- **Boundaries:** each PR contains only its listed scope. Work that belongs to another PR stays out, even if it is small.');
  }
  gap();

  P('## 4. Implementation Instructions'); gap();
  P('### Before you start'); gap();
  P(`- Inspect the repository before changing anything: ${C('git status')}, existing manifests, configs, CI files and README.`);
  P('- Consult the official documentation linked in each scope for current commands and options. Prefer official generators and CLIs over hand-written boilerplate, and use current stable versions.');
  const skills = [...new Set(units.map(u => u.skill).filter(Boolean))];
  if (skills.length) P(`- Optional skill references: ${skills.map(C).join(', ')}. Consult them if they are available in your environment; do not assume they are installed.`, units.filter(u => u.skill).map(u => u.id));
  P('- Make the smallest change that satisfies each scope. Do not refactor, rename or reformat unrelated files.');
  gap();
  const unitBlock = (u, h) => { const L = [`${h} ${u.en}${u.cat === 'app' ? ` — ${tl(u.tech)}` : ''}`, '']; u.act.forEach(a => L.push(`- ${a}`)); if (u.docs) L.push(`- Docs: ${u.docs}`); return L.join('\n'); };
  for (const p of prs){
    const ids = p.units.map(u => u.id);
    if (c.strategy === 'single'){
      P('### Single PR — Bootstrap', ids); gap();
      P(`**Scope:** ${p.units.map(u => u.en).join(', ')}.`, ids); gap();
      p.units.forEach((u, i) => { P(unitBlock(u, `#### Stage ${i+1} —`), [u.id]); P('\n**Validation before the next stage:**\n' + u.val.map(v => `- ${v}`).join('\n'), [u.id]); gap(); });
      if (architecture){ P(`**Also in this PR:** ${archFile.firstPr}`); gap(); }
    } else {
      P(`### PR ${p.n} — ${p.title}`, ids); gap();
      P(`**Depends on:** ${p.direct.length ? p.direct.map(prLabel).join(', ') + ' (must be merged first)' : 'nothing, start here'}`, ids);
      P(`**Scope:** ${p.units.map(u => u.en).join(', ')}`, ids);
      const others = prs.filter(o => o !== p).map(o => 'PR '+o.n);
      if (others.length) P(`**Out of scope:** everything assigned to ${others.length > 3 ? 'other PRs' : others.join(', ')}.`, ids);
      gap();
      if (p.units.length === 1){ const u = p.units[0]; u.act.forEach(a => P(`- ${a}`, [u.id])); if (u.docs) P(`- Docs: ${u.docs}`, [u.id]); }
      else p.units.forEach((u, i) => { P(unitBlock(u, '####'), [u.id]); if (i < p.units.length-1) gap(); });
      gap();
      if (architecture && p === prs[0]){ P(`**Also in this PR:** ${archFile.firstPr}`); gap(); }
      P('**Validation:**', ids);
      p.units.flatMap(u => u.val.map(v => ({v, id:u.id}))).forEach(x => P(`- ${x.v}`, [x.id]));
      gap();
    }
  }

  P('## 5. Validation'); gap();
  P('### Required checks'); gap();
  for (const eco of e.ecos){
    const cmds = ecoChecks(e, eco), apps = e.apps.filter(a => a.eco === eco).map(a => C(a.path)).join(', ');
    P(`- **${ecoName(e, eco)}** (${apps}): ${cmds.map(x => x.cmd ? C(x.cmd) : x.text).join(' · ')}`, cmds.map(x => x.ref).filter(Boolean).concat(e.apps.filter(a => a.eco === eco).map(a => 'app:'+a.id)));
  }
  if (has('e2e')) P(`- **End-to-end:** ${tl(e.e2e)} headless run.`, ['e2e']);
  if (has('mono')) P(`- **Root:** ${tl(e.mono)} runs every app's lint, test and build tasks from the repository root.`, ['mono']);
  gap();
  P('### Testing expectations'); gap();
  const testUnits = units.filter(u => u.id.startsWith('test:'));
  P(testUnits.length ? `- At least one meaningful test per application (${testUnits.map(u => tl(u.tech)).join(', ')}), plus the tests listed in each scope (cache, authorization, rate limit, webhooks…).` : '- Unit tests are explicitly excluded; do not add a test runner.', testUnits.map(u => u.id));
  if (e.e2e !== null) P(has('e2e') ? `- One ${tl(e.e2e)} smoke test per UI application, passing headless.` : '- End-to-end tests are explicitly excluded.', ['e2e']);
  gap();
  P('### CI requirements'); gap();
  if (has('ci')){ P(`- ${tl(e.ci)} runs ${e.ciMode === 'parallel' ? 'lint, type checks, tests and build as parallel jobs per ecosystem' : 'all checks in a single sequential job'} on every PR.`, ['ci']); P('- CI must be green on the PR that introduces it before the bootstrap is considered done.', ['ci']); }
  else P('- CI is explicitly excluded. Run every required check locally instead.');
  if (c.strategy !== 'single'){ gap(); P('### After each PR'); gap(); P('- Run that PR\'s validation list plus every check introduced by earlier PRs. Do not start a dependent PR while its prerequisites are failing.'); }
  gap();

  P('## 6. Execution Rules'); gap();
  [ c.strategy === 'single' ? 'Deliver everything in exactly one PR; keep commits ordered by stage.' : 'Respect the PR strategy: one PR per section above, in dependency order.',
    'Complete prerequisites before dependent work.',
    c.strategy !== 'single' ? 'Do not combine independent PRs; the separation was requested.' : null,
    'Do not introduce technologies that are not in Confirmed selections.',
    an.customs.length ? 'Treat user-specified solutions as confirmed choices, but verify them and report instead of substituting.' : null,
    'Implement cross-cutting strategies once, as shared modules; features must use them instead of re-implementing auth checks, caching, errors or logging.',
    'Do not invent configuration values, credentials, tokens or URLs. Use `.env.example` with names only.',
    architecture ? archFile.rule : null,
    'Respect existing repository conventions when they conflict with defaults.',
    'Report blockers and unresolved decisions instead of guessing.',
    'Do not claim a PR was created or merged unless you actually performed that action.',
    'Do not assume repository write access or hosting permissions. If you cannot push or open PRs, prepare branches and describe them.',
  ].filter(Boolean).forEach(r => P(`- ${r}`));
  gap();

  P('## 7. Definition of Done'); gap();
  P('### Expected final infrastructure'); gap();
  P('```text\n' + tree(expectedPaths(e, units)) + '\n```'); gap();
  const vars = envVars(e, units);
  if (vars.length){ P('### Environment variables (names only)'); gap(); vars.forEach(([k, ref]) => P(`- ${C(k)}`, [ref])); gap(); }
  P('### Required results'); gap();
  P('- Every required check in section 5 passes locally' + (has('ci') ? ' and in CI.' : '.'));
  for (const a of e.apps) P(a.port ? `- ${C(a.name)} starts on port ${a.port}.` : `- ${C(a.name)} starts and stops cleanly.`, ['app:'+a.id]);
  gap();
  const verifiable = (requirements || []).filter(r => r.met && r.priority === 'must' && r.acceptance);
  if (verifiable.length){
    P('### Acceptance criteria (must-have requirements)'); gap();
    for (const r of verifiable) P(`- [ ] ${r.acceptance}`, ['req:' + (r.catalogId || 'free:' + r.formId)]);
    gap();
  }
  P('### Documentation'); gap();
  P('- README: setup steps per ecosystem, application list with ports, available tasks, the system flows above, and every environment variable by name.');
  P(`- One ${C('.env.example')} per application listing required variables without values.`);
  if (an.gaps.length) P('- README section “Open decisions” listing every unresolved decision above.', an.gaps.map(g => g.id));
  gap();
  P('### Completion report'); gap();
  P('Finish with a report that covers:');
  ['Implemented infrastructure, grouped by PR or stage.', c.strategy === 'single' ? 'The PR created or prepared, with its link only if it exists.' : 'PRs created or prepared, with links only if they exist.', 'Validation results for every required check.', 'Required secrets and environment variables.', 'Unresolved decisions, blockers and any deviation from this prompt, with the reason.'].forEach(x => P(`- ${x}`));
  if (architecture){ gap(); architecture.forEach((t, i) => { P(t); if (i < architecture.length - 1) gap(); }); }
  return B;
}

export { fnv, canonicalJson, fingerprint, tree, expectedPaths, envVars, ecoChecks, generatePrompt };
