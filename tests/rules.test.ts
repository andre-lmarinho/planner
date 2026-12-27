// The rules an architecture document is held to: what is met, what blocks, what is questioned.
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { compare, evaluate } from '../src/model/evaluate.ts';
import { describeIssue } from '../src/model/messages.ts';
import { analyze, type Analysis } from '../src/model/rules.ts';
import { serialize } from '../src/model/serialize.ts';
import type { ArchitectureDocument, Connection, Decision, Piece, Requirement } from '../src/model/types.ts';
import { issueLines, reverseKeys, turistar, turistarText } from './helpers.ts';

const piece = (id: string, kind: Piece['kind'], tech: string, extra: Partial<Piece> = {}): Piece => ({
  id,
  kind,
  tech,
  status: 'existing',
  ...extra,
});
const app = (
  id: string,
  role: NonNullable<Piece['app']>['role'],
  eco: NonNullable<Piece['app']>['eco'],
  tech: string,
  extra: Partial<Piece> = {},
) => piece(id, 'app', tech, { app: { role, eco }, ...extra });
const conn = (from: string, to: string, kind: Connection['kind'], extra: Partial<Connection> = {}): Connection => ({
  id: `${from}-${kind}-${to}`,
  from,
  to,
  kind,
  status: 'existing',
  ...extra,
});
const req = (id: string, needs: string[], extra: Partial<Requirement> = {}): Requirement => ({
  id,
  text: id,
  source: 'free',
  priority: 'must',
  acceptance: `${id} works`,
  needs,
  ...extra,
});
const decision = (
  id: string,
  pieces: string[],
  outcome: Decision['outcome'],
  extra: Partial<Decision> = {},
): Decision => ({ id, subject: { pieces }, question: `${id}?`, reason: 'because', outcome, ...extra });

/** An API with a database that keeps data: everything holds. */
function base(extra: Partial<ArchitectureDocument> = {}): ArchitectureDocument {
  return {
    schemaVersion: 1,
    project: { id: 't', name: 'T', mode: 'existing' },
    strategies: {},
    pieces: [app('api', 'api', 'go', 'gin'), piece('db', 'database', 'postgres')],
    connections: [conn('api', 'db', 'reads-writes')],
    requirements: [req('persist', ['persistence'])],
    decisions: [],
    flows: [],
    ...extra,
  };
}
const withPieces = (
  doc: ArchitectureDocument,
  pieces: Piece[],
  connections: Connection[] = [],
  more: Partial<ArchitectureDocument> = {},
) => ({ ...doc, pieces: [...doc.pieces, ...pieces], connections: [...doc.connections, ...connections], ...more });
const blocks = (a: Analysis) => issueLines(a).filter((line) => line.startsWith('block'));
const issues = (doc: ArchitectureDocument) => issueLines(analyze(doc));
const has = (doc: ArchitectureDocument, line: string) =>
  assert.ok(issues(doc).includes(line), `expected “${line}” in:\n  ${issues(doc).join('\n  ')}`);
const hasNot = (doc: ArchitectureDocument, line: string) =>
  assert.ok(!issues(doc).includes(line), `did not expect “${line}”`);

describe('the Turistar', () => {
  test('holds together: nothing blocks, only the deferred offline editing and a candidate to leave', () => {
    const a = analyze(turistar());
    assert.deepEqual(blocks(a), []);
    assert.deepEqual(issues(turistar()), ['info piece.removable wikidata', 'info requirement.unmet req:offline']);
  });

  test('every must requirement is met, real time included', () => {
    const doc = turistar(),
      ev = evaluate(doc);
    for (const r of doc.requirements.filter((x) => x.priority === 'must')) assert.ok(ev.requirements[r.id]!.met, r.id);
    assert.deepEqual(ev.requirements.collaboration!.by, ['supabase-db', 'supabase-realtime']);
  });

  test('without Supabase Realtime, collaboration falls; the comparison says what came with it', () => {
    const c = compare(turistar(), ['supabase-realtime']);
    assert.deepEqual(c.requirementsGained, ['collaboration']);
    assert.deepEqual(c.connections, ['db-publishes-events', 'web-realtime']);
    assert.ok(c.bringsAlong.includes('supabase'));
  });

  test('adopting the deferred offline store would meet offline editing and add its connection', () => {
    const c = compare(turistar(), ['offline-store']);
    assert.deepEqual(c.requirementsGained, ['offline']);
    assert.deepEqual(c.connections, ['offline-queue']);
  });

  test('the example file is already in canonical form', () => {
    assert.equal(serialize(turistar()), turistarText);
  });
});

describe('decisions', () => {
  const redis = (extra: Partial<Piece> = {}) => piece('redis', 'cache', 'redis', { status: 'proposed', ...extra });
  const cache = (outcome?: Decision['outcome'], extra: Partial<Decision> = {}) =>
    withPieces(base(), [redis()], [conn('api', 'redis', 'reads-writes')], {
      requirements: [req('persist', ['persistence']), req('fast', ['cache.read'], { priority: 'should' })],
      decisions: outcome ? [decision('bring-redis', ['redis'], outcome, extra)] : [],
    });

  test('a proposed piece without a decision blocks', () => has(cache(), 'block decision.missing redis'));
  test('a pending decision blocks', () => has(cache('pending'), 'block decision.pending redis'));
  test('the reason is mandatory', () =>
    has(cache('adopt', { reason: ' ' }), 'block decision.reason-missing bring-redis'));
  test('deferring needs the condition to reopen it', () => {
    has(cache('defer'), 'block decision.condition-missing bring-redis');
    const ok = cache('defer', { condition: 'p95 read latency above 300 ms' });
    assert.deepEqual(blocks(analyze(ok)), []);
  });
  test('adopting brings the piece into the target state', () => {
    const doc = cache('adopt');
    assert.deepEqual(blocks(analyze(doc)), []);
    assert.ok(evaluate(doc).requirements.fast!.met);
  });
  test('rejecting keeps it out; what it would serve is unmet at its own priority', () => {
    const doc = cache('reject');
    assert.equal(evaluate(doc).pieces.redis!.active, false);
    has(doc, 'warn requirement.unmet req:fast');
    assert.deepEqual(blocks(analyze(doc)), []);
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
    const doc = base({
      requirements: [
        req('persist', ['persistence']),
        req('a', ['search.full-text']),
        req('b', ['email.transactional'], { priority: 'should' }),
        req('c', ['payments'], { priority: 'could' }),
      ],
    });
    has(doc, 'block requirement.unmet req:a');
    has(doc, 'warn requirement.unmet req:b');
    has(doc, 'info requirement.unmet req:c');
  });
  test('a must requirement needs a verifiable acceptance criterion', () => {
    has(
      base({ requirements: [req('persist', ['persistence'], { acceptance: '' })] }),
      'block requirement.acceptance-missing req:persist',
    );
  });
  test('a free requirement linked to a piece falls when the piece leaves', () => {
    const doc = withPieces(
      base(),
      [app('worker', 'worker', 'go', 'go-worker')],
      [conn('worker', 'db', 'reads-writes')],
      {
        requirements: [
          req('persist', ['persistence']),
          req('pdf', [], { text: 'Export heavy PDFs without freezing the screen', pieces: ['worker'] }),
        ],
      },
    );
    assert.ok(evaluate(doc).requirements.pdf!.met);
    doc.pieces.find((p) => p.id === 'worker')!.status = 'removing';
    has(doc, 'block requirement.unmet req:pdf');
  });
  test('a requirement linked to nothing is pointed out', () => {
    has(
      base({ requirements: [req('persist', ['persistence']), req('vague', [], { priority: 'should' })] }),
      'warn requirement.unlinked req:vague',
    );
  });
  test('a catalog requirement uses the catalog needs', () => {
    const doc = base({
      requirements: [
        {
          id: 'persist',
          text: 'Data persists',
          source: 'catalog',
          catalogId: 'persist',
          priority: 'must',
          acceptance: 'x',
        },
      ],
    });
    assert.ok(evaluate(doc).requirements.persist!.met);
  });
  test('no requirements at all is a warning', () => has(base({ requirements: [] }), 'warn project.no-requirements t'));
});

describe('what a piece brings with it', () => {
  test('payments need a database, whoever provides payments', () => {
    const stripe = piece('stripe', 'payments', 'stripe');
    const noDb = {
      ...base(),
      pieces: [app('api', 'api', 'go', 'gin'), stripe],
      connections: [conn('api', 'stripe', 'calls')],
      requirements: [req('pay', ['payments'])],
    };
    has(noDb, 'block piece.requires-unmet stripe');
    has(noDb, 'block requirement.unmet req:pay');
    const customPay = {
      ...noDb,
      pieces: [
        app('api', 'api', 'go', 'gin'),
        piece('stripe', 'payments', 'custom', { custom: { name: 'In-house billing' }, provides: ['payments'] }),
      ],
    };
    has(customPay, 'block piece.requires-unmet stripe');
    assert.deepEqual(blocks(analyze(withPieces(base(), [stripe], [conn('api', 'stripe', 'calls')]))), []);
  });

  test('separating customer data needs authorization by organization', () => {
    const db = piece('db', 'database', 'postgres', { provides: ['persistence', 'tenancy.isolation'] });
    const doc = base({ pieces: [app('api', 'api', 'go', 'gin'), db] });
    has(doc, 'block piece.requires-unmet db');
    const withOrgs = withPieces(
      doc,
      [piece('auth', 'auth', 'clerk', { provides: ['auth.sessions', 'authz.organizations'] })],
      [conn('api', 'auth', 'authenticates')],
    );
    assert.deepEqual(blocks(analyze(withOrgs)), []);
  });

  test('a capability only counts when its piece works: a queue nobody consumes does not run jobs', () => {
    const kafka = piece('kafka', 'queue', 'kafka');
    const doc = withPieces(base(), [kafka], [conn('api', 'kafka', 'publishes')], {
      requirements: [req('persist', ['persistence']), req('jobs', ['jobs.background'])],
    });
    has(doc, 'block piece.requires-unmet kafka');
    has(doc, 'block requirement.unmet req:jobs');
    hasNot(doc, 'warn piece.unjustified kafka');
    const consumed = withPieces(
      doc,
      [app('worker', 'worker', 'go', 'go-worker')],
      [conn('worker', 'kafka', 'consumes')],
    );
    assert.ok(evaluate(consumed).requirements.jobs!.met);
  });

  test('River needs a worker in Go: a Python worker does not count', () => {
    const river = piece('river', 'queue', 'river');
    const py = withPieces(
      base(),
      [river, app('worker', 'worker', 'python', 'py-worker')],
      [conn('api', 'river', 'publishes'), conn('worker', 'river', 'consumes')],
    );
    has(py, 'block piece.requires-unmet river');
    py.pieces.find((p) => p.id === 'worker')!.app!.eco = 'go';
    assert.deepEqual(blocks(analyze(py)), []);
  });

  test('a queue loses its worker when the worker leaves, and an API is no worker', () => {
    const river = piece('river', 'queue', 'river');
    const leaving = withPieces(
      base(),
      [river, app('worker', 'worker', 'go', 'go-worker', { status: 'removing' })],
      [conn('api', 'river', 'publishes'), conn('worker', 'river', 'consumes')],
    );
    has(leaving, 'block piece.requires-unmet river');
    has(withPieces(base(), [river], [conn('api', 'river', 'consumes')]), 'block piece.requires-unmet river');
    assert.deepEqual(
      compare(
        withPieces(base(), [river, app('worker', 'worker', 'go', 'go-worker')], [conn('worker', 'river', 'consumes')]),
        ['worker'],
      ).piecesBroken,
      ['river'],
    );
  });

  test('magic link needs something to send the email, unless the auth provider sends it itself', () => {
    const selfHosted = withPieces(
      base(),
      [piece('auth', 'auth', 'better-auth', { provides: ['auth.sessions', 'auth.magic-link'] })],
      [conn('api', 'auth', 'authenticates')],
    );
    has(selfHosted, 'block piece.requires-unmet auth');
    const supabaseAuth = withPieces(
      base(),
      [piece('auth', 'auth', 'supabase-auth')],
      [conn('api', 'auth', 'authenticates')],
    );
    assert.deepEqual(blocks(analyze(supabaseAuth)), []);
  });

  test('a custom piece provides nothing until someone says what it provides', () => {
    const doc = withPieces(
      base(),
      [piece('cache', 'cache', 'custom', { custom: { name: 'Varnish' } })],
      [conn('api', 'cache', 'reads-writes')],
      { requirements: [req('persist', ['persistence']), req('fast', ['cache.read'])] },
    );
    has(doc, 'block requirement.unmet req:fast');
    doc.pieces.find((p) => p.id === 'cache')!.provides = ['cache.read'];
    assert.ok(evaluate(doc).requirements.fast!.met);
  });

  test('a piece inside a platform leaves with the platform', () => {
    const doc = base({
      pieces: [
        app('web', 'web', 'ts', 'nextjs'),
        piece('supabase', 'platform', 'supabase', { status: 'removing' }),
        piece('db', 'database', 'postgres', { partOf: 'supabase' }),
      ],
      connections: [conn('web', 'db', 'reads-writes')],
    });
    has(doc, 'block piece.platform-inactive db');
    has(doc, 'block requirement.unmet req:persist');
  });
});

describe('the map: several pieces of one kind, connections and justification', () => {
  test('two APIs and two databases; the one connected to nothing is an orphan', () => {
    const doc = withPieces(
      base(),
      [
        app('reports', 'api', 'python', 'fastapi'),
        piece('warehouse', 'database', 'postgres'),
        app('extra', 'api', 'python', 'fastapi'),
      ],
      [conn('reports', 'warehouse', 'reads')],
    );
    hasNot(doc, 'warn piece.orphan reports');
    has(doc, 'warn piece.orphan extra');
  });

  test('in a new project, a piece no requirement asks for needs a justification', () => {
    const doc = withPieces(base(), [piece('email', 'email', 'resend')], [conn('api', 'email', 'calls')]);
    doc.project.mode = 'new';
    has(doc, 'warn piece.unjustified email');
  });

  test('a proposed piece whose job another piece already does is flagged with who does it', () => {
    const doc = withPieces(
      base(),
      [piece('cdn', 'cache', 'http-cache'), piece('redis', 'cache', 'redis', { status: 'proposed' })],
      [conn('cdn', 'api', 'proxies'), conn('api', 'redis', 'reads-writes')],
      {
        requirements: [req('persist', ['persistence']), req('fast', ['cache.read'])],
        decisions: [decision('bring-redis', ['redis'], 'adopt')],
      },
    );
    const a = analyze(doc).issues.find((i) => i.code === 'piece.redundant');
    assert.deepEqual(a?.refs, ['redis', 'cdn']);
    assert.equal(describeIssue(a!, doc), 'Redis: CDN / HTTP cache already covers what it serves.');
  });

  test('in an existing system, a piece no requirement depends on is a candidate to leave', () => {
    const doc = withPieces(
      base(),
      [piece('wikidata', 'external', 'custom', { custom: { name: 'Wikidata' }, provides: ['images.lookup'] })],
      [conn('api', 'wikidata', 'calls')],
    );
    has(doc, 'info piece.removable wikidata');
  });

  test('infrastructure is never "unjustified" on its own', () => {
    const doc = withPieces(base(), [piece('pnpm', 'tooling', 'pnpm'), piece('ci', 'ci', 'github-actions')]);
    doc.project.mode = 'new';
    assert.deepEqual(issues(doc), []);
  });
});

describe('what the technologies need', () => {
  test('each unmet need of a technology blocks, and goes when something meets it', () => {
    const worker = app('worker', 'worker', 'ts', 'node-worker'),
      consumes = (queue: string) => conn('worker', queue, 'consumes');
    const mysql = () => base({ pieces: [app('api', 'api', 'ts', 'hono'), piece('db', 'database', 'mysql')] });
    const noDb = () => base({ pieces: [app('api', 'api', 'ts', 'hono')], connections: [], requirements: [] });
    const cases: [string, ArchitectureDocument, ArchitectureDocument][] = [
      [
        'auth',
        withPieces(noDb(), [piece('auth', 'auth', 'better-auth')]),
        withPieces(base(), [piece('auth', 'auth', 'better-auth')]),
      ],
      [
        'queue',
        withPieces(mysql(), [piece('queue', 'queue', 'pg-boss'), worker], [consumes('queue')]),
        withPieces(base(), [piece('queue', 'queue', 'pg-boss'), worker], [consumes('queue')]),
      ],
      [
        'jobrunr',
        withPieces(noDb(), [piece('jobrunr', 'queue', 'jobrunr')], [conn('api', 'jobrunr', 'consumes')]),
        withPieces(base(), [piece('jobrunr', 'queue', 'jobrunr')], [conn('api', 'jobrunr', 'consumes')]),
      ],
      [
        'events',
        withPieces(base(), [piece('events', 'realtime', 'pusher')]),
        withPieces(base(), [piece('events', 'realtime', 'pusher')], [conn('api', 'events', 'subscribes')]),
      ],
    ];
    for (const [id, unmet, met] of cases) {
      has(unmet, `block piece.requires-unmet ${id}`);
      hasNot(met, `block piece.requires-unmet ${id}`);
    }
  });
  test('a connection being removed no longer counts', () => {
    const queue = (status: Connection['status']) =>
      withPieces(
        base(),
        [piece('jobs', 'queue', 'river'), app('worker', 'worker', 'go', 'go-worker')],
        [conn('worker', 'jobs', 'consumes', { status })],
      );
    hasNot(queue('existing'), 'block piece.requires-unmet jobs');
    has(queue('removing'), 'block piece.requires-unmet jobs');
  });
  test('a piece another one needs is not asked to justify itself', () => {
    const doc = withPieces(
      base(),
      [
        piece('redis', 'cache', 'redis', { status: 'proposed' }),
        piece('jobs', 'queue', 'asynq'),
        app('worker', 'worker', 'go', 'go-worker'),
      ],
      [conn('api', 'redis', 'reads-writes'), conn('worker', 'jobs', 'consumes')],
      { decisions: [decision('bring-redis', ['redis'], 'adopt', { reason: '' })] },
    );
    hasNot(doc, 'warn piece.unjustified redis');
  });
});

describe('structure', () => {
  test('a repeated requirement is not taken for the piece with the same id', () => {
    const doc = base({ requirements: [req('db', ['persistence']), req('db', ['persistence'])] });
    const issue = analyze(doc).issues.find((i) => i.code === 'doc.duplicate-id')!;
    assert.deepEqual(issue.refs, ['req:db']);
    assert.equal(describeIssue(issue, doc), 'Duplicate id “db” in requirements.');
  });

  test('references, ids, technologies and names are checked', () => {
    const doc = withPieces(
      base(),
      [
        piece('x', 'external', 'nope'),
        piece('y', 'external', 'custom', { custom: { name: '' } }),
        piece('z', 'app', 'gin'),
        piece('db', 'database', 'mysql'),
      ],
      [conn('api', 'ghost', 'calls'), conn('api', 'api', 'calls')],
    );
    doc.decisions.push(
      decision('nobody', ['ghost'], 'adopt'),
      decision('nothing', ['api'], 'adopt', { requirements: ['ghost'] }),
    );
    doc.flows.push({ id: 'path', title: 'Path', steps: [{ piece: 'ghost' }] });
    for (const line of [
      'block doc.unknown-ref nobody',
      'block doc.unknown-ref nothing',
      'block doc.unknown-ref path',
      'block piece.unknown-tech x',
      'block piece.custom-unnamed y',
      'block piece.app-missing z',
      'block doc.duplicate-id db',
      'block doc.unknown-ref api-calls-ghost',
      'block connection.self api-calls-api',
    ])
      has(doc, line);
  });
});

describe('order and purity', () => {
  test('list and key order change neither the file nor the analysis', () => {
    const doc = turistar();
    const shuffled = reverseKeys({
      ...doc,
      pieces: [...doc.pieces].reverse(),
      connections: [...doc.connections].reverse(),
      requirements: [...doc.requirements].reverse(),
    });
    assert.equal(serialize(shuffled), serialize(doc));
    assert.deepEqual(analyze(shuffled).issues, analyze(doc).issues);
  });

  test('analysis never changes the document', () => {
    const doc = turistar(),
      before = serialize(doc);
    analyze(doc);
    compare(doc, ['supabase-realtime']);
    assert.equal(serialize(doc), before);
  });
});
