// Stage 2: the architecture document. These tests describe the expected behavior of the
// new model (docs/model-proposal.md); the legacy pipeline keeps its own tests until the UI moves over.
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import type { ArchitectureDocument, Connection, Decision, Piece, Requirement } from '../src/model/index.ts';
import { analyze, compare, evaluate, fromLegacyConfig, parseDocument, serialize, describeIssue } from '../src/model/index.ts';
// @ts-ignore JS test helpers
import { SCENARIOS, buildScenario } from './scenarios.mjs';
// @ts-ignore JS test helpers
import { catalog, run } from './helpers.mjs';

const TURISTAR = new URL('../docs/examples/turistar.architecture.json', import.meta.url);
const turistar = () => parseDocument(fs.readFileSync(TURISTAR, 'utf8'));

const piece = (id: string, kind: Piece['kind'], tech: string, extra: Partial<Piece> = {}): Piece => ({ id, kind, tech, status: 'existing', ...extra });
const app = (id: string, role: NonNullable<Piece['app']>['role'], eco: NonNullable<Piece['app']>['eco'], tech: string, extra: Partial<Piece> = {}) =>
  piece(id, 'app', tech, { app: { role, eco }, ...extra });
const conn = (from: string, to: string, kind: Connection['kind'], extra: Partial<Connection> = {}): Connection => ({ id: `${from}-${kind}-${to}`, from, to, kind, status: 'existing', ...extra });
const req = (id: string, needs: string[], extra: Partial<Requirement> = {}): Requirement => ({ id, text: id, source: 'free', priority: 'must', acceptance: `${id} works`, needs, ...extra });
const decision = (id: string, pieces: string[], outcome: Decision['outcome'], extra: Partial<Decision> = {}): Decision => ({ id, subject: { pieces }, question: `${id}?`, reason: 'because', outcome, ...extra });

/** An API with a database that keeps data: everything holds. */
function base(extra: Partial<ArchitectureDocument> = {}): ArchitectureDocument {
  return {
    schemaVersion: 1, catalogVersion: '0.4.0', project: { id: 't', name: 'T', mode: 'existing' }, strategies: {},
    pieces: [app('api', 'api', 'go', 'gin'), piece('db', 'database', 'postgres')],
    connections: [conn('api', 'db', 'reads-writes')],
    requirements: [req('persist', ['persistence'])],
    decisions: [], flows: [], ...extra,
  };
}
const withPieces = (doc: ArchitectureDocument, pieces: Piece[], connections: Connection[] = [], more: Partial<ArchitectureDocument> = {}) =>
  ({ ...doc, pieces: [...doc.pieces, ...pieces], connections: [...doc.connections, ...connections], ...more });
const issues = (doc: ArchitectureDocument) => analyze(doc).issues.map((i) => `${i.level} ${i.code} ${i.refs[0]}`);
const has = (doc: ArchitectureDocument, line: string) => assert.ok(issues(doc).includes(line), `expected “${line}” in:\n  ${issues(doc).join('\n  ')}`);
const hasNot = (doc: ArchitectureDocument, line: string) => assert.ok(!issues(doc).includes(line), `did not expect “${line}”`);

describe('Turistar, the first living architecture', () => {
  test('holds together: nothing blocks, only the deferred offline editing and a candidate to leave', () => {
    const a = analyze(turistar());
    assert.equal(a.blocked, false);
    assert.deepEqual(issues(turistar()), ['info piece.removable wikidata', 'info requirement.unmet offline']);
  });

  test('every must requirement is met, real time included', () => {
    const doc = turistar(), ev = evaluate(doc);
    for (const r of doc.requirements.filter((x) => x.priority === 'must')) assert.ok(ev.requirements[r.id]!.met, r.id);
    assert.deepEqual(ev.requirements.collaboration!.by, ['supabase-db', 'supabase-realtime']);
  });

  test('without Supabase Realtime, collaboration falls; the comparison says what came with it', () => {
    const c = compare(turistar(), ['supabase-realtime']);
    assert.deepEqual(c.requirementsGained, ['collaboration']);
    assert.deepEqual(c.connections, ['db-publishes-events', 'web-realtime']);
    assert.ok(c.bringsAlong.includes('supabase'));
  });

  test('marking Realtime for removal blocks the prompt, because collaboration is a must', () => {
    const doc = turistar();
    doc.pieces.find((p) => p.id === 'supabase-realtime')!.status = 'removing';
    has(doc, 'block requirement.unmet collaboration');
  });

  test('adopting the deferred offline store would meet offline editing and add its connection', () => {
    const c = compare(turistar(), ['offline-store']);
    assert.deepEqual(c.requirementsGained, ['offline']);
    assert.deepEqual(c.connections, ['offline-queue']);
  });

  test('the example file is already in canonical form', () => {
    assert.equal(serialize(turistar()), fs.readFileSync(TURISTAR, 'utf8'));
  });
});

describe('decisions', () => {
  const redis = (extra: Partial<Piece> = {}) => piece('redis', 'cache', 'redis', { status: 'proposed', ...extra });
  const cache = (outcome?: Decision['outcome'], extra: Partial<Decision> = {}) => withPieces(base(), [redis()], [conn('api', 'redis', 'reads-writes')], {
    requirements: [req('persist', ['persistence']), req('fast', ['cache.read'], { priority: 'should' })],
    decisions: outcome ? [decision('bring-redis', ['redis'], outcome, extra)] : [],
  });

  test('a proposed piece without a decision blocks', () => has(cache(), 'block decision.missing redis'));
  test('a pending decision blocks', () => has(cache('pending'), 'block decision.pending redis'));
  test('the reason is mandatory', () => has(cache('adopt', { reason: ' ' }), 'block decision.reason-missing bring-redis'));
  test('deferring needs the condition to reopen it', () => {
    has(cache('defer'), 'block decision.condition-missing bring-redis');
    const ok = cache('defer', { condition: 'p95 read latency above 300 ms' });
    assert.equal(analyze(ok).blocked, false);
  });
  test('adopting brings the piece into the target state', () => {
    const doc = cache('adopt');
    assert.equal(analyze(doc).blocked, false);
    assert.ok(evaluate(doc).requirements.fast!.met);
  });
  test('rejecting keeps it out; what it would serve is unmet at its own priority', () => {
    const doc = cache('reject');
    assert.equal(evaluate(doc).pieces.redis!.active, false);
    has(doc, 'warn requirement.unmet fast');
    assert.equal(analyze(doc).blocked, false);
  });
  test('a piece cannot be in two decisions', () => {
    const doc = cache('adopt');
    doc.decisions.push(decision('again', ['redis'], 'reject'));
    has(doc, 'block decision.duplicate redis');
  });
  test('an existing piece can carry a historical decision without needing one', () => {
    const doc = base({ decisions: [decision('why-postgres', ['db'], 'adopt')] });
    assert.deepEqual(issues(doc), []);
  });
});

describe('requirements', () => {
  test('only must blocks: should warns and could informs', () => {
    const doc = base({ requirements: [req('persist', ['persistence']), req('a', ['search.full-text']), req('b', ['email.transactional'], { priority: 'should' }), req('c', ['payments'], { priority: 'could' })] });
    has(doc, 'block requirement.unmet a');
    has(doc, 'warn requirement.unmet b');
    has(doc, 'info requirement.unmet c');
  });
  test('a must requirement needs a verifiable acceptance criterion', () => {
    has(base({ requirements: [req('persist', ['persistence'], { acceptance: '' })] }), 'block requirement.acceptance-missing persist');
  });
  test('a free requirement linked to a piece falls when the piece leaves', () => {
    const doc = withPieces(base(), [app('worker', 'worker', 'go', 'go-worker')], [conn('worker', 'db', 'reads-writes')], {
      requirements: [req('persist', ['persistence']), req('pdf', [], { text: 'Export heavy PDFs without freezing the screen', pieces: ['worker'] })],
    });
    assert.ok(evaluate(doc).requirements.pdf!.met);
    doc.pieces.find((p) => p.id === 'worker')!.status = 'removing';
    has(doc, 'block requirement.unmet pdf');
  });
  test('a requirement linked to nothing is pointed out', () => {
    has(base({ requirements: [req('persist', ['persistence']), req('vague', [], { priority: 'should' })] }), 'warn requirement.unlinked vague');
  });
  test('a catalog requirement uses the catalog needs', () => {
    const doc = base({ requirements: [{ id: 'persist', text: 'Data persists', source: 'catalog', catalogId: 'persist', priority: 'must', acceptance: 'x' }] });
    assert.ok(evaluate(doc).requirements.persist!.met);
  });
  test('no requirements at all is a warning', () => has(base({ requirements: [] }), 'warn project.no-requirements t'));
});

describe('what a piece brings with it', () => {
  test('payments need a database, whoever provides payments', () => {
    const stripe = piece('stripe', 'payments', 'stripe');
    const noDb = { ...base(), pieces: [app('api', 'api', 'go', 'gin'), stripe], connections: [conn('api', 'stripe', 'calls')], requirements: [req('pay', ['payments'])] };
    has(noDb, 'block piece.requires-unmet stripe');
    has(noDb, 'block requirement.unmet pay');
    const customPay = { ...noDb, pieces: [app('api', 'api', 'go', 'gin'), piece('stripe', 'payments', 'custom', { custom: { name: 'In-house billing' }, provides: ['payments'] })] };
    has(customPay, 'block piece.requires-unmet stripe');
    assert.equal(analyze(withPieces(base(), [stripe], [conn('api', 'stripe', 'calls')])).blocked, false);
  });

  test('separating customer data needs authorization by organization', () => {
    const db = piece('db', 'database', 'postgres', { provides: ['persistence', 'tenancy.isolation'] });
    const doc = base({ pieces: [app('api', 'api', 'go', 'gin'), db] });
    has(doc, 'block piece.requires-unmet db');
    const withOrgs = withPieces(doc, [piece('auth', 'auth', 'clerk', { provides: ['auth.sessions', 'authz.organizations'] })], [conn('api', 'auth', 'authenticates')]);
    assert.equal(analyze(withOrgs).blocked, false);
  });

  test('a capability only counts when its piece works: a queue nobody consumes does not run jobs', () => {
    const kafka = piece('kafka', 'queue', 'kafka');
    const doc = withPieces(base(), [kafka], [conn('api', 'kafka', 'publishes')], { requirements: [req('persist', ['persistence']), req('jobs', ['jobs.background'])] });
    has(doc, 'block piece.requires-unmet kafka');
    has(doc, 'block requirement.unmet jobs');
    hasNot(doc, 'warn piece.unjustified kafka');
    const consumed = withPieces(doc, [app('worker', 'worker', 'go', 'go-worker')], [conn('worker', 'kafka', 'consumes')]);
    assert.ok(evaluate(consumed).requirements.jobs!.met);
  });

  test('River needs a worker in Go: a Python worker does not count', () => {
    const river = piece('river', 'queue', 'river');
    const py = withPieces(base(), [river, app('worker', 'worker', 'python', 'py-worker')], [conn('api', 'river', 'publishes'), conn('worker', 'river', 'consumes')]);
    has(py, 'block piece.requires-unmet river');
    py.pieces.find((p) => p.id === 'worker')!.app!.eco = 'go';
    assert.equal(analyze(py).blocked, false);
  });

  test('magic link needs something to send the email, unless the auth provider sends it itself', () => {
    const selfHosted = withPieces(base(), [piece('auth', 'auth', 'better-auth', { provides: ['auth.sessions', 'auth.magic-link'] })], [conn('api', 'auth', 'authenticates')]);
    has(selfHosted, 'block piece.requires-unmet auth');
    const supabaseAuth = withPieces(base(), [piece('auth', 'auth', 'supabase-auth')], [conn('api', 'auth', 'authenticates')]);
    assert.equal(analyze(supabaseAuth).blocked, false);
  });

  test('a custom piece provides nothing until someone says what it provides', () => {
    const doc = withPieces(base(), [piece('cache', 'cache', 'custom', { custom: { name: 'Varnish' } })], [conn('api', 'cache', 'reads-writes')], { requirements: [req('persist', ['persistence']), req('fast', ['cache.read'])] });
    has(doc, 'block requirement.unmet fast');
    doc.pieces.find((p) => p.id === 'cache')!.provides = ['cache.read'];
    assert.ok(evaluate(doc).requirements.fast!.met);
  });

  test('a piece inside a platform leaves with the platform', () => {
    const doc = base({
      pieces: [app('web', 'web', 'ts', 'nextjs'), piece('supabase', 'platform', 'supabase', { status: 'removing' }), piece('db', 'database', 'postgres', { partOf: 'supabase' })],
      connections: [conn('web', 'db', 'reads-writes')],
    });
    has(doc, 'block piece.platform-inactive db');
    has(doc, 'block requirement.unmet persist');
  });
});

describe('the map: several pieces of one kind, connections and justification', () => {
  test('two APIs and two databases; the one connected to nothing is an orphan', () => {
    const doc = withPieces(base(), [app('reports', 'api', 'python', 'fastapi'), piece('warehouse', 'database', 'postgres'), app('extra', 'api', 'python', 'fastapi')], [conn('reports', 'warehouse', 'reads')]);
    hasNot(doc, 'warn piece.orphan reports');
    has(doc, 'warn piece.orphan extra');
  });

  test('in a new project, a piece no requirement asks for needs a justification', () => {
    const doc = withPieces(base(), [piece('email', 'email', 'resend')], [conn('api', 'email', 'calls')]);
    doc.project.mode = 'new';
    has(doc, 'warn piece.unjustified email');
  });

  test('a proposed piece whose job another piece already does is flagged with who does it', () => {
    const doc = withPieces(base(), [piece('cdn', 'cache', 'http-cache'), piece('redis', 'cache', 'redis', { status: 'proposed' })],
      [conn('cdn', 'api', 'proxies'), conn('api', 'redis', 'reads-writes')],
      { requirements: [req('persist', ['persistence']), req('fast', ['cache.read'])], decisions: [decision('bring-redis', ['redis'], 'adopt')] });
    const a = analyze(doc).issues.find((i) => i.code === 'piece.redundant');
    assert.deepEqual(a?.refs, ['redis', 'cdn']);
    assert.equal(describeIssue(a!, doc), 'Redis: CDN / HTTP cache já resolve o que ela atende.');
    assert.equal(describeIssue(a!, doc, 'en'), 'Redis: CDN / HTTP cache already covers what it serves.');
  });

  test('in an existing system, a piece no requirement depends on is a candidate to leave', () => {
    const doc = withPieces(base(), [piece('wikidata', 'external', 'custom', { custom: { name: 'Wikidata' }, provides: ['images.lookup'] })], [conn('api', 'wikidata', 'calls')]);
    has(doc, 'info piece.removable wikidata');
  });

  test('infrastructure is never "unjustified" on its own', () => {
    const doc = withPieces(base(), [piece('pnpm', 'tooling', 'pnpm'), piece('ci', 'ci', 'github-actions')]);
    doc.project.mode = 'new';
    assert.deepEqual(issues(doc), []);
  });
});

describe('structure', () => {
  test('references, ids, technologies and names are checked', () => {
    const doc = withPieces(base(), [
      piece('x', 'external', 'nope'), piece('y', 'external', 'custom', { custom: { name: '' } }), piece('z', 'app', 'gin'), piece('db', 'database', 'mysql'),
    ], [conn('api', 'ghost', 'calls'), conn('api', 'api', 'calls')]);
    for (const line of ['block piece.unknown-tech x', 'block piece.custom-unnamed y', 'block piece.app-missing z', 'block doc.duplicate-id db', 'block doc.unknown-ref api-calls-ghost', 'block connection.self api-calls-api']) has(doc, line);
  });
});

describe('the current form converted to the model (fromLegacyConfig)', () => {
  const metCatalog = (doc: ArchitectureDocument) => { const ev = evaluate(doc); return doc.requirements.filter((r) => r.source === 'catalog' && ev.requirements[r.id]!.met).map((r) => r.id).sort(); };
  const legacyMet = (cfg: unknown) => run(structuredClone(cfg)).an.reqs.filter((x: { sat: unknown }) => x.sat).map((x: { r: { id: string } }) => x.r.id).sort();

  for (const name of Object.keys(SCENARIOS)) {
    test(`same requirements met and same blocking as today: ${name}`, () => {
      const cfg = buildScenario(name, catalog);
      const doc = fromLegacyConfig(cfg);
      const legacy = run(structuredClone(cfg));
      if (name === 'kafka-custom-without-consumer') {
        // The one intended change: a queue nobody consumes no longer meets "Background processing".
        assert.deepEqual(legacyMet(cfg).filter((id: string) => id !== 'background'), metCatalog(doc));
        assert.equal(analyze(doc).blocked, true);
        return;
      }
      assert.deepEqual(metCatalog(doc), legacyMet(cfg));
      assert.equal(analyze(doc).blocked, legacy.errs.length > 0, JSON.stringify(analyze(doc).issues.filter((i) => i.level === 'block')));
    });
  }

  test('the stage 1 findings are now caught', () => {
    const conv = (n: string) => fromLegacyConfig(buildScenario(n, catalog));
    has(conv('queue-without-requirement'), 'warn piece.unjustified jobs');
    has(conv('default-grouped'), 'warn piece.unjustified email');
    has(conv('default-grouped'), 'warn piece.redundant cache');
    has(conv('second-python-api'), 'warn piece.orphan api2');
    has(conv('no-requirements'), 'warn project.no-requirements acme');
    has(conv('custom-cache-and-free-requirement'), 'warn requirement.unlinked free-r1');
  });

  test('a converted document survives serialization unchanged', () => {
    const doc = fromLegacyConfig(buildScenario('python-celery-stripe', catalog));
    const text = serialize(doc);
    assert.equal(serialize(parseDocument(text)), text);
  });
});

describe('determinism', () => {
  const reverseKeys = (v: unknown): unknown => Array.isArray(v) ? v.map(reverseKeys)
    : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).reverse().map(([k, x]) => [k, reverseKeys(x)])) : v;

  test('list and key order change neither the file nor the analysis', () => {
    const doc = turistar();
    const shuffled = reverseKeys({ ...doc, pieces: [...doc.pieces].reverse(), connections: [...doc.connections].reverse(), requirements: [...doc.requirements].reverse() }) as ArchitectureDocument;
    assert.equal(serialize(shuffled), serialize(doc));
    assert.deepEqual(analyze(shuffled).issues, analyze(doc).issues);
  });

  test('analysis never changes the document', () => {
    const doc = turistar(), before = serialize(doc);
    analyze(doc); compare(doc, ['supabase-realtime']);
    assert.equal(serialize(doc), before);
  });
});
