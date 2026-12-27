// The form as a source: what its answers block, warn about and write into the prompt.
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { normalize } from '../src/form/configuration.js';
import { planFromConfig } from '../src/form/plan.ts';
import { fingerprint } from '../src/form/prompt.js';
import { requirementRef } from '../src/model/document.ts';
import { describeIssue } from '../src/model/messages.ts';
import { defaults, issueLines, planScenario, reverseKeys } from './helpers.ts';
import { scenario } from './scenarios.mjs';

type Plan = ReturnType<typeof planFromConfig>;
const errors = (p: Plan) => p.errs.map((e) => e.msg);
const blocking = (p: Plan) => p.blockers.map((i) => `${i.code} ${i.refs.join(',')}`);
const plan = (edit: (c: any) => void) => planScenario('default-grouped', edit);
const unitIds = (p: Plan) => p.prs!.flatMap((pr: any) => pr.units.map((u: any) => u.id));

test('each answer that cannot stand is refused with one message', () => {
  const web = { id: 'a1', name: 'web', kind: 'web', eco: 'ts', framework: 'nextjs' };
  const cases: [Record<string, unknown>, string][] = [
    [{ apps: [] }, 'Add at least one application.'],
    [{ layout: 'single' }, '“Single package” supports only one application. Switch to a monorepo or remove apps.'],
    [{ apps: [{ ...web, name: 'My web' }] }, 'Invalid name “My web”: use lowercase letters, digits and hyphens.'],
    [{ apps: [web, { ...web, id: 'a2' }] }, 'Duplicate name “web”.'],
    [{ apps: [web, { id: 'a2', name: 'jobs', kind: 'worker', eco: 'other', framework: 'custom', custom: { name: 'Oban' } }] }, 'Name the language of “jobs”.'],
    [{ apps: [{ ...web, framework: 'custom' }] }, 'Name the framework of “web”.'],
    [{ serverCache: 'custom' }, 'Name the custom solution in “Server cache”.'],
    [{ apps: [web], auth: 'better-auth', authMethods: ['password'], db: 'none' }, 'Better Auth needs a database.'],
    [{ authMethods: [] }, 'Choose at least one sign-in method.'],
    [{ apps: [web], auth: 'better-auth', authMethods: ['magic'], email: 'none' }, 'Magic link needs an email provider.'],
    [{ tenancy: 'tenant-column', authz: 'ownership' }, 'Multi-tenant isolation needs authorization by organization.'],
    [{ jobs: 'river' }, 'River needs a Go Worker application to consume the queue.'],
    [{ apps: [{ id: 'a1', name: 'api', kind: 'api', eco: 'jvm', framework: 'spring-boot' }], jobs: 'jobrunr', db: 'none' }, 'JobRunr stores jobs in the database.'],
    [{ payments: 'stripe', db: 'none' }, 'Payments need a database to record webhook events.'],
    [{ name: ' ' }, 'Name the project.'],
  ];
  for (const [answers, message] of cases) {
    const p = planFromConfig(defaults(answers));
    assert.deepEqual(errors(p), [message]);
    assert.equal(p.prompt, null, message);
  }
  assert.deepEqual(errors(planFromConfig(defaults({ authMethods: ['magic'], email: 'none' }))), [], 'a managed provider sends its own links');
});

describe('what the architecture rules say about the answers', () => {
  test('a queue nobody consumes blocks, and does not meet background processing', () => {
    const p = planScenario('kafka-custom-without-consumer');
    assert.equal(p.analysis.evaluation.requirements.background!.met, false);
    assert.deepEqual(p.blockers.map((i) => `${i.code} ${i.refs[0]}`), ['piece.requires-unmet jobs']);
    assert.equal(p.prompt, null);
  });
  test('what is questioned without blocking', () => {
    const questioned: [string, string][] = [
      ['second-python-api', 'warn piece.orphan api2'],
      ['queue-without-requirement', 'warn piece.unjustified jobs'],
      ['default-grouped', 'warn piece.unjustified email'],
      ['default-grouped', 'warn piece.redundant cache'],
      ['default-grouped', 'warn piece.redundant cdn'],
      ['no-requirements', 'warn project.no-requirements acme'],
      ['custom-cache-and-free-requirement', 'warn requirement.unlinked req:free-r1'],
    ];
    for (const [name, line] of questioned) {
      const p = planScenario(name);
      assert.ok(issueLines(p.analysis).includes(line), `${name}: ${line}`);
      assert.ok(p.prompt, name);
    }
  });
  test('a piece no requirement asks for can be kept with a reason, which goes into the prompt', () => {
    const p = planScenario('queue-without-requirement', (c) => { c.decisions = { jobs: 'Nightly imports run in the background from day one.' }; });
    assert.ok(!issueLines(p.analysis).includes('warn piece.unjustified jobs'));
    assert.match(p.prompt!.text, /### Recorded decisions\n\n- Keep \*\*River\*\*: Nightly imports run in the background from day one\./);
  });
  test('a deployment target nobody decided blocks until it is deferred with a reason and a condition', () => {
    const deferring = (deploy?: object) => planScenario('all-requirements', (c) => { c.deferrals = deploy && { deploy }; });
    const reason = 'Hosting waits for the first version.', condition = 'The first version is ready for users.';
    assert.deepEqual(blocking(deferring()), ['decision.deploy-undecided gap:deploy']);
    assert.equal(deferring({ reason }).prompt, null);
    assert.match(deferring({ reason, condition }).prompt!.text, /- \*\*Deployment target:\*\* deferred\. Hosting waits for the first version\. Reopen when: The first version is ready for users\./);
  });
});

describe('requirements', () => {
  const pdf = (extra: object = {}) => ({ id: 'r1', text: 'Export a project as PDF', ...extra });

  test('a catalog requirement nothing meets becomes a decision to make', () => {
    assert.match(plan((c) => { c.requirements.push('uploads'); }).prompt!.text, /\*\*File storage:\*\* required by “Users upload files”, but nothing was selected/);
  });
  test('a must-have goes first and its criterion joins the definition of done', () => {
    const { text } = plan((c) => { c.requirementDetails = { persist: { priority: 'must', acceptance: 'A project survives a deploy.' } }; }).prompt!;
    assert.match(text, /### Business requirements\n\n- \[x\] \*\*\[MUST\]\*\* Data persists between sessions → addressed by PostgreSQL\n {2}- Acceptance: A project survives a deploy\./);
    assert.match(text, /### Acceptance criteria \(must-have requirements\)\n\n- \[ \] A project survives a deploy\./);
  });
  test('a must-have blocks when nothing meets it or it has no criterion', () => {
    const p = planScenario('all-requirements', (c) => { c.requirementDetails = Object.fromEntries(c.requirements.map((id: string) => [id, { priority: 'must' }])); });
    assert.deepEqual(p.blockers.filter((i) => i.code === 'requirement.unmet').map((i) => i.refs[0]).sort(), ['background', 'marketing', 'mobile', 'payments', 'roles', 'teams', 'uploads'].map(requirementRef));
    assert.deepEqual(blocking(plan((c) => { c.customRequirements = [pdf({ priority: 'must' })]; })), ['requirement.acceptance-missing req:free-r1']);
  });
  test('a free requirement is met by the piece it is linked to', () => {
    const p = plan((c) => { c.customRequirements = [pdf({ pieces: ['database'] })]; });
    assert.match(p.prompt!.text, /- \[x\] \*\*\[SHOULD\]\*\* Export a project as PDF → addressed by PostgreSQL/);
    assert.ok(!issueLines(p.analysis).includes('warn requirement.unlinked req:free-r1'));
  });
  test('without the piece it is linked to, it blocks or is reported by its priority', () => {
    const without = (extra: object) => plan((c) => { c.db = 'none'; c.customRequirements = [pdf({ pieces: ['database'], ...extra })]; });
    const must = without({ priority: 'must', acceptance: 'A PDF downloads.' });
    assert.match(describeIssue(must.blockers.find((i) => i.code === 'requirement.unmet')!, must.doc), /It depends on database, which is not in the system\./);
    assert.match(without({}).prompt!.text, /- \[ \] \*\*\[SHOULD\]\*\* Export a project as PDF → \*\*unresolved\*\*: depends on database, which is not in this architecture/);
  });
  test('a renamed application keeps the requirement linked to it and the reason recorded for it', () => {
    const p = plan((c) => {
      c.apps[1].name = 'backend'; c.customRequirements = [pdf({ pieces: ['app:a2'] })]; c.decisions = { 'app:a2': 'It serves the mobile clients too.' };
    });
    assert.deepEqual(p.doc.requirements.find((r) => r.id === 'free-r1')!.pieces, ['backend']);
    assert.match(p.prompt!.text, /- Keep \*\*Gin\*\*: It serves the mobile clients too\./);
  });
  test('a catalog criterion can be rewritten; cleared, it goes back to the catalog one', () => {
    const auth = (acceptance: string) => plan((c) => { c.requirementDetails = { auth: { acceptance } }; }).prompt!.text;
    assert.match(auth('Sign-in works with a magic link.'), /Acceptance: Sign-in works with a magic link\./);
    assert.match(auth('  '), /Acceptance: Sign-up, sign-in and sign-out work/);
  });
});

describe('an existing repository', () => {
  const everything = planScenario('default-grouped').units;
  const having = (name: string, present: string[]) => planScenario(name, (c) => { c.repoType = 'existing'; c.present = present; });

  test('builds only what is not marked as already there', () => {
    assert.deepEqual(unitIds(having('existing-repo', [])).sort(), everything.map((u) => u.id).sort());
    const p = having('existing-repo', everything.filter((u) => u.cat !== 'qual').map((u) => u.id));
    assert.deepEqual(p.prs!.map((pr) => pr.title), ['Quality & Testing']);
    assert.match(p.prompt!.text, /Change the existing repository for \*\*acme\*\*: build only the scopes in the PRs below\./);
    assert.match(p.prompt!.text, /- \*\*Database:\*\* PostgreSQL via sqlc \*\(already in the repository\)\*/);
  });
  test('a second API brings only what it adds', () => {
    assert.deepEqual(unitIds(having('second-python-api', everything.map((u) => u.id))).sort(), ['app:a4', 'lint:python', 'test:python', 'tool:python']);
  });
  test('one PR per technology builds only what is missing too', () => {
    const missing = having('existing-repo', everything.filter((u) => u.id !== 'email').map((u) => u.id));
    const perTech = planScenario('existing-repo', (c) => { c.strategy = 'per-tech'; c.present = everything.filter((u) => u.id !== 'email').map((u) => u.id); });
    assert.deepEqual(unitIds(perTech), ['email']);
    assert.deepEqual(unitIds(missing), ['email']);
  });
  test('with everything marked there is nothing to change, and it says so', () => {
    const p = having('existing-repo', everything.map((u) => u.id));
    assert.equal(p.prompt, null);
    assert.match(errors(p)[0]!, /^Nothing to change/);
  });
});

describe('applications of every shape', () => {
  test('a Flutter application alone needs no validation library', () => {
    const p = plan((c) => { Object.assign(c, { layout: 'single', apps: [{ id: 'a1', name: 'app', kind: 'mobile', eco: 'dart', framework: 'flutter' }], serverCache: 'none', db: 'none', auth: 'none', rateLimit: 'none' }); });
    assert.deepEqual(errors(p), []);
    assert.ok(p.prompt);
  });
  test('a toolchain outside the catalog gets no command of another one', () => {
    const { text } = plan((c) => { c['pm.ts'] = 'custom'; c.custom = { 'pm.ts': { name: 'Yarn' } }; }).prompt!;
    assert.match(text, /Yarn/);
    assert.doesNotMatch(text, /`(pnpm|npm|bun) /);
  });
  test('an application named like a piece of the form is still its own piece', () => {
    const p = plan((c) => { c.apps[1].name = 'database'; });
    assert.equal(new Set(p.doc.pieces.map((x) => x.id)).size, p.doc.pieces.length);
    assert.ok(!p.blockers.some((i) => i.code === 'doc.duplicate-id'));
  });
});

describe('the same decisions always give the same prompt', () => {
  test('key order, the order of the marks and a second reading change nothing', () => {
    for (const name of ['default-grouped', 'python-celery-stripe', 'custom-cache-and-free-requirement']) {
      const p = planScenario(name);
      assert.equal(planFromConfig(reverseKeys(scenario(name))).prompt!.text, p.prompt!.text, name);
      assert.equal(planFromConfig(p.config).prompt!.text, p.prompt!.text, name);
    }
    const marked = (order: (ids: string[]) => string[]) => planScenario('existing-repo', (c) => { c.present = order(['db', 'env', 'app:a1', 'auth']); }).prompt!.text;
    assert.equal(marked((ids) => ids), marked((ids) => ids.reverse()));
  });
  test('the fingerprint follows the content, not the ids the app gives', () => {
    const apps = defaults().apps.map((a: object, i: number) => ({ ...a, id: `z${i}` }));
    assert.equal(fingerprint(defaults({ apps })), fingerprint(defaults()));
    assert.notEqual(fingerprint(defaults({ name: 'other' })), fingerprint(defaults()));
  });
  test('what only repeats a default is not stored', () => {
    const name = 'custom-cache-and-free-requirement', explicit = scenario(name);
    explicit.requirementDetails = { auth: { priority: 'should' }, roles: { priority: 'must' } };
    Object.assign(explicit.customRequirements[0], { priority: 'should', acceptance: '', pieces: [] });
    assert.deepEqual(normalize(explicit), normalize(scenario(name)));
  });
  test('marks and deferrals are kept only where they apply', () => {
    const c = normalize({ ...scenario('existing-repo'), present: ['db', 'app:a1', 'db'] });
    assert.deepEqual(c.present, ['app:a1', 'db']);
    assert.ok(c.deferrals.deploy.reason);
    const decided = normalize({ ...c, repoType: 'new', deploy: 'vercel' });
    assert.ok(!('present' in decided) && !('deferrals' in decided));
  });
});
