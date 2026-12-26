// The rules of the tool, on the scenarios found in the analysis of the prototype.
// "Caught since stage 2" were gaps in stage 1 and now describe the expected behavior; each test
// names the stage that changed it. Stage 5 closed the last ones the stage 1 analysis listed.
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { runScenario, run, defaults, catalog } from './helpers.mjs';
import { buildScenario } from './scenarios.mjs';
import { planFromConfig } from '../src/model/planner.ts';

const met = (r, id) => !!r.an.reqs.find((x) => x.r.id === id)?.sat;

describe('rules that already work', () => {
  test('payments without a database block the prompt', () => {
    const r = runScenario('blocked-payments-without-db');
    assert.deepEqual(r.errs.map((e) => e.msg), ['Payments need a database to record webhook events.']);
    assert.equal(r.prompt, null);
  });

  test('tenant isolation requires organization-based authorization', () => {
    const r = runScenario('blocked-tenancy-without-org');
    assert.deepEqual(r.errs.map((e) => e.msg), ['Multi-tenant isolation needs authorization by organization.']);
    assert.equal(r.prompt, null);
  });

  test('River requires a worker in the main server language', () => {
    const r = runScenario('blocked-river-without-worker');
    assert.deepEqual(r.errs.map((e) => e.msg), ['River needs a Go Worker application to consume the queue.']);
    const ok = runScenario('queue-without-requirement');
    assert.deepEqual(ok.errs, []);
  });

  test('a catalog requirement without a solution becomes an unresolved decision', () => {
    const c = defaults(); c.requirements = [...c.requirements, 'uploads'];
    const r = run(c);
    assert.ok(r.an.gaps.some((g) => g.id === 'gap:uploads'));
    assert.match(r.prompt, /\*\*File storage:\*\* required by “Users upload files”, but nothing was selected/);
  });

  test('a custom solution without a name blocks the prompt', () => {
    const r = runScenario('blocked-custom-without-name');
    assert.deepEqual(r.errs.map((e) => e.msg), ['Name the custom solution in “Server cache”.']);
  });

  test('magic link needs an email provider when auth is self-hosted', () => {
    const c = defaults(); c.auth = 'better-auth'; c.authMethods = ['magic']; c.email = 'none';
    assert.ok(run(c).errs.some((e) => e.msg === 'Magic link needs an email provider.'));
    c.auth = 'clerk';
    assert.ok(!run(c).errs.some((e) => e.msg === 'Magic link needs an email provider.'));
  });
});

const plan = (name) => planFromConfig(buildScenario(name, catalog));
const issues = (p) => p.analysis.issues.map((i) => `${i.level} ${i.code} ${i.refs[0]}`);

describe('caught since stage 2 (were gaps in stage 1)', () => {
  test('"Kafka" typed as a custom queue with no consumer no longer meets background processing, and blocks', () => {
    const p = plan('kafka-custom-without-consumer');
    assert.equal(p.analysis.evaluation.requirements.background.met, false);
    assert.equal(p.blocks, null);
    assert.ok(issues(p).includes('block piece.requires-unmet jobs'));
  });

  test('a second Python API connected to nothing is pointed out', () => {
    const p = plan('second-python-api');
    assert.ok(issues(p).includes('warn piece.orphan api2'));
    assert.ok(p.blocks, 'a warning does not block');
  });

  test('a queue with a worker and no requirement asking for it needs a justification', () => {
    assert.ok(issues(plan('queue-without-requirement')).includes('warn piece.unjustified jobs'));
  });

  test('the default example includes Resend although no requirement asks for email: pointed out', () => {
    assert.ok(issues(plan('default-grouped')).includes('warn piece.unjustified email'));
  });

  test('Redis and the CDN both serve fast reads: each says the other already covers it', () => {
    const list = issues(plan('default-grouped'));
    assert.ok(list.includes('warn piece.redundant cache'));
    assert.ok(list.includes('warn piece.redundant cdn'));
  });

  test('unchecking every requirement is a warning', () => {
    assert.ok(issues(plan('no-requirements')).includes('warn project.no-requirements acme'));
  });

  test('a free-text requirement linked to nothing is pointed out', () => {
    assert.ok(issues(plan('custom-cache-and-free-requirement')).includes('warn requirement.unlinked free-r1'));
  });

  test('a free-text requirement can be linked to a piece, and is then addressed by it (stage 3)', () => {
    const c = buildScenario('custom-cache-and-free-requirement', catalog);
    c.customRequirements[0].pieces = ['cache'];
    const p = planFromConfig(c);
    assert.ok(p.analysis.evaluation.requirements['free-r1'].met);
    assert.match(p.blocks.map((b) => b.text).join('\n'), /Export heavy PDFs without freezing the screen → addressed by Valkey/);
  });

  test('a piece no requirement asks for can be kept with a recorded reason, which goes into the prompt (stage 4)', () => {
    const c = buildScenario('queue-without-requirement', catalog);
    c.decisions = { jobs: 'Nightly imports run in the background from day one.' };
    const p = planFromConfig(c);
    assert.ok(!issues(p).includes('warn piece.unjustified jobs'));
    assert.deepEqual(p.doc.decisions.map((d) => [d.id, d.outcome]), [['choose-hosting', 'defer'], ['keep-jobs', 'adopt']]);
    assert.match(p.blocks.map((b) => b.text).join('\n'), /### Recorded decisions\n\n- Keep \*\*River\*\*: Nightly imports run in the background from day one\./);
  });

  test('marking unmet requirements as must-have blocks the prompt (stage 3)', () => {
    const c = buildScenario('all-requirements', catalog);
    c.requirementDetails = Object.fromEntries(c.requirements.map((id) => [id, { priority: 'must' }]));
    const p = planFromConfig(c);
    assert.equal(p.blocks, null);
    assert.deepEqual(p.blockers.filter((i) => i.code === 'requirement.unmet').map((i) => i.refs[0]).sort(),
      ['background', 'marketing', 'mobile', 'payments', 'roles', 'teams', 'uploads']);
  });

  test('a deployment target nobody decided blocks; deferring it with a reason and a condition unblocks (stage 5)', () => {
    const c = buildScenario('all-requirements', catalog);
    delete c.deferrals;
    const p = planFromConfig(c);
    assert.equal(p.blocks, null);
    assert.deepEqual(p.blockers.map((i) => i.code), ['decision.deploy-undecided']);
    c.deferrals = { deploy: { reason: 'Hosting waits for the first version.' } };
    assert.equal(planFromConfig(c).blocks, null, 'a reason without a condition still blocks');
    c.deferrals.deploy.condition = 'The first version is ready for users.';
    const ok = planFromConfig(c);
    assert.ok(ok.blocks, 'the 7 unmet should-have requirements alone do not block');
    assert.equal(ok.legacy.an.gaps.length, 8);
    assert.match(ok.blocks.map((b) => b.text).join('\n'), /- \*\*Deployment target:\*\* deferred\. Hosting waits for the first version\. Reopen when: The first version is ready for users\./);
  });

  test('an existing repository builds only what it does not have yet (stage 5)', () => {
    const fresh = runScenario('default-grouped');
    const unmarked = runScenario('existing-repo');
    assert.deepEqual(unmarked.plan.work.map((u) => u.id), fresh.units.map((u) => u.id), 'nothing marked: everything is built');
    const c = buildScenario('existing-repo', catalog);
    c.present = fresh.units.filter((u) => u.cat !== 'qual').map((u) => u.id);
    const r = run(c);
    assert.deepEqual(r.plan.work.map((u) => u.cat).filter((x, i, a) => a.indexOf(x) === i), ['qual']);
    assert.deepEqual(r.plan.prs.map((p) => p.title), ['Quality & Testing']);
    assert.match(r.prompt, /Change the existing repository for \*\*acme\*\*: build only the scopes in the PRs below\./);
    assert.match(r.prompt, /- Already in the repository, not to rebuild: /);
    assert.match(r.prompt, /- \*\*Database:\*\* PostgreSQL via sqlc \*\(already in the repository\)\*/);
  });

  test('a second API in an existing repository brings only its own 4 units (stage 5)', () => {
    const base = runScenario('default-grouped');
    const c = buildScenario('second-python-api', catalog);
    c.repoType = 'existing'; c.present = base.units.map((u) => u.id);
    const r = run(c);
    assert.deepEqual(r.plan.work.map((u) => u.id).sort(), ['app:a4', 'lint:python', 'test:python', 'tool:python']);
    assert.ok(r.prompt);
  });

  test('an existing repository with everything marked has nothing to change, and says so (stage 5)', () => {
    const c = buildScenario('existing-repo', catalog);
    c.present = runScenario('default-grouped').units.map((u) => u.id);
    const r = run(c);
    assert.equal(r.prompt, null);
    assert.match(r.errs[0].msg, /^Nothing to change/);
  });
});
