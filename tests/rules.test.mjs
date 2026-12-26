// The rules of the tool, on the scenarios found in the analysis of the prototype.
// "Caught since stage 2" were gaps in stage 1 and now describe the expected behavior.
// "Current behavior" tests pin what the tool still does NOT catch; each names the stage expected
// to change it. When that stage lands, rewrite the test to the expected behavior instead of deleting it.
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { runScenario, run, defaults, catalog } from './helpers.mjs';
import { buildScenario } from './scenarios.mjs';
import { planFromConfig } from '../src/model/planner.ts';

const met = (r, id) => !!r.an.reqs.find((x) => x.r.id === id)?.sat;

describe('rules that already work', () => {
  test('payments without a database block the prompt', () => {
    const r = runScenario('blocked-payments-without-db');
    assert.deepEqual(r.errs.map((e) => e.msg), ['Pagamentos precisam de banco para registrar eventos de webhook.']);
    assert.equal(r.prompt, null);
  });

  test('tenant isolation requires organization-based authorization', () => {
    const r = runScenario('blocked-tenancy-without-org');
    assert.deepEqual(r.errs.map((e) => e.msg), ['Isolamento multi-tenant precisa de autorização por organização.']);
    assert.equal(r.prompt, null);
  });

  test('River requires a worker in the main server language', () => {
    const r = runScenario('blocked-river-without-worker');
    assert.deepEqual(r.errs.map((e) => e.msg), ['River precisa de uma aplicação Worker em Go para consumir a fila.']);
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
    assert.deepEqual(r.errs.map((e) => e.msg), ['Dê um nome à solução personalizada em “Cache no servidor”.']);
  });

  test('magic link needs an email provider when auth is self-hosted', () => {
    const c = defaults(); c.auth = 'better-auth'; c.authMethods = ['magic']; c.email = 'none';
    assert.ok(run(c).errs.some((e) => e.msg === 'Magic link precisa de um provedor de e-mail.'));
    c.auth = 'clerk';
    assert.ok(!run(c).errs.some((e) => e.msg === 'Magic link precisa de um provedor de e-mail.'));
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
    assert.deepEqual(p.doc.decisions.map((d) => [d.id, d.outcome]), [['keep-jobs', 'adopt']]);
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
});

describe('current behavior: still not caught (expected to change)', () => {
  test('requirements from the form start as should-have: 7 unmet ones and an undecided deploy still give a prompt [stage 5]', () => {
    const r = runScenario('all-requirements');
    assert.equal(r.an.gaps.length, 8);
    assert.ok(plan('all-requirements').blocks);
  });

  test('"existing repository" in the form produces the same plan as a new one [stage 5]', () => {
    const fresh = runScenario('default-grouped'), existing = runScenario('existing-repo');
    assert.deepEqual(existing.units.map((u) => u.id), fresh.units.map((u) => u.id));
    assert.equal(existing.plan.prs.length, fresh.plan.prs.length);
    assert.match(existing.prompt, /The repository already exists/);
  });

  test('a second API still adds 4 units to the plan [stage 5]', () => {
    const base = runScenario('default-grouped'), r = runScenario('second-python-api');
    assert.deepEqual(r.units.filter((u) => !base.units.some((b) => b.id === u.id)).map((u) => u.id).sort(),
      ['app:a4', 'lint:python', 'test:python', 'tool:python']);
  });
});
