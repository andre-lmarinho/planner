// Behavior of the current rules, as found in the analysis of the prototype.
// "Current behavior" tests pin what the tool does today, including what it does NOT catch yet.
// Each one names the stage expected to change it; when that stage lands, rewrite the test to the
// expected behavior instead of deleting it. The new model already catches most of them: see tests/model.test.ts.
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { runScenario, run, defaults } from './helpers.mjs';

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

describe('current behavior: gaps the analysis found (expected to change)', () => {
  test('a queue with a worker and no requirement asking for it is accepted without warning [stage 4]', () => {
    const r = runScenario('queue-without-requirement');
    assert.ok(r.units.some((u) => u.id === 'jobs'));
    assert.ok(!r.an.reqs.some((x) => x.r.id === 'background'));
    assert.deepEqual(r.errs, []);
    assert.ok(r.prompt);
  });

  test('a second Python API with no reason adds 4 units and no link to the data [stages 2 and 4]', () => {
    const base = runScenario('default-grouped'), r = runScenario('second-python-api');
    assert.equal(r.units.length - base.units.length, 4);
    assert.deepEqual(r.units.filter((u) => !base.units.some((b) => b.id === u.id)).map((u) => u.id).sort(),
      ['app:a4', 'lint:python', 'test:python', 'tool:python']);
    assert.ok(!(r.units.find((u) => u.id === 'db').uses || []).includes('app:a4'));
    assert.deepEqual(r.errs, []);
  });

  test('removing Redis keeps every met requirement met, and the redundancy is not pointed out [stage 4]', () => {
    const base = runScenario('default-grouped'), r = runScenario('no-redis');
    assert.ok(!r.units.some((u) => u.id === 'redis'));
    assert.deepEqual(r.an.reqs.filter((x) => x.sat).map((x) => x.r.id), base.an.reqs.filter((x) => x.sat).map((x) => x.r.id));
    assert.deepEqual(r.an.reqs.find((x) => x.r.id === 'performance').sat, ['cdn']);
  });

  test('"Kafka" typed as a custom queue with no consumer counts as meeting background processing [stages 2 and 4]', () => {
    const r = runScenario('kafka-custom-without-consumer');
    assert.ok(met(r, 'background'));
    assert.deepEqual(r.errs, []);
  });

  test('a free-text requirement is only prompt text, linked to nothing on the map [stage 3]', () => {
    const r = runScenario('custom-cache-and-free-requirement');
    assert.match(r.prompt, /Export heavy PDFs without freezing the screen \*\(free-text requirement/);
    assert.ok(!r.units.some((u) => JSON.stringify(u).includes('Export heavy PDFs')));
  });

  test('unchecking every requirement keeps the same 27 units with no warning [stage 4]', () => {
    const r = runScenario('no-requirements');
    assert.equal(r.units.length, 27);
    assert.deepEqual(r.errs, []);
  });

  test('the default example includes Resend although no requirement asks for email [stage 4]', () => {
    const r = runScenario('default-grouped');
    assert.ok(r.units.some((u) => u.id === 'email'));
    assert.ok(!r.an.reqs.some((x) => x.r.id === 'email'));
  });

  test('the prompt is generated with 8 unresolved decisions [stage 5]', () => {
    const r = runScenario('all-requirements');
    assert.equal(r.an.gaps.length, 8);
    assert.ok(r.prompt);
  });

  test('"existing repository" produces the same plan as a new one [stages 2 and 5]', () => {
    const fresh = runScenario('default-grouped'), existing = runScenario('existing-repo');
    assert.deepEqual(existing.units.map((u) => u.id), fresh.units.map((u) => u.id));
    assert.equal(existing.plan.prs.length, fresh.plan.prs.length);
    assert.match(existing.prompt, /The repository already exists/);
  });
});
