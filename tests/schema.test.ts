// One check for every way a document arrives (a file, a link, the saved copy): it names the field and where.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDocument } from '../src/model/serialize.ts';
import { DEFAULT } from '../src/form/defaults.js';
import { readConfig } from '../src/form/input.js';
import { turistarText } from './helpers.ts';

const broken = (edit: (d: any) => void) => {
  const d = JSON.parse(turistarText);
  edit(d);
  return JSON.stringify(d);
};

test('each broken document is refused, naming the field and where it is', () => {
  const cases: [string, (d: any) => void, RegExp][] = [
    [
      'unknown piece kind',
      (d) => {
        d.pieces[0].kind = 'library';
      },
      /pieces\[0\] \([\w-]+\)\.kind: "library" is not one of app, /,
    ],
    [
      'unknown app role',
      (d) => {
        d.pieces.find((p: any) => p.app).app.role = 'daemon';
      },
      /\.app\.role: "daemon" is not one of web, site, api, worker, mobile/,
    ],
    [
      'requirement without text',
      (d) => {
        delete d.requirements[0].text;
      },
      /requirements\[0\] \([\w:-]+\)\.text: is missing/,
    ],
    [
      'requirement without acceptance',
      (d) => {
        delete d.requirements[1].acceptance;
      },
      /requirements\[1\] \([\w:-]+\)\.acceptance: is missing/,
    ],
    [
      'decision without subject',
      (d) => {
        delete d.decisions[0].subject;
      },
      /decisions\[0\] \([\w-]+\)\.subject: is missing/,
    ],
    [
      'pieces that are not a list',
      (d) => {
        d.pieces = { web: {} };
      },
      /pieces: must be a list/,
    ],
    [
      'unknown status',
      (d) => {
        d.pieces[2].status = 'maybe';
      },
      /\.status: "maybe" is not one of existing, proposed, removing/,
    ],
    [
      'unknown outcome',
      (d) => {
        d.decisions[0].outcome = 'approve';
      },
      /\.outcome: "approve" is not one of pending, adopt, defer, reject/,
    ],
    [
      'unknown priority',
      (d) => {
        d.requirements[0].priority = 'high';
      },
      /\.priority: "high" is not one of must, should, could/,
    ],
    [
      'unknown connection kind',
      (d) => {
        d.connections[0].kind = 'talks';
      },
      /connections\[0\] \([\w-]+\)\.kind: "talks" is not one of calls, /,
    ],
    [
      'another version',
      (d) => {
        d.schemaVersion = 2;
      },
      /schemaVersion: 2 is not supported/,
    ],
    [
      'unknown mode',
      (d) => {
        d.project.mode = 'legacy';
      },
      /project\.mode: "legacy" is not one of new, existing/,
    ],
    [
      'decision about nothing',
      (d) => {
        delete d.decisions[0].subject.pieces;
      },
      /\.subject\.pieces: is missing/,
    ],
    [
      'requirement linked to a text',
      (d) => {
        d.requirements[0].pieces = 'web';
      },
      /requirements\[0\] \([\w:-]+\)\.pieces: must be a list/,
    ],
    [
      'flow step without piece',
      (d) => {
        delete d.flows[0].steps[0].piece;
      },
      /flows\[0\] \([\w-]+\)\.steps\[0\]\.piece/,
    ],
    [
      'strategy that is not text',
      (d) => {
        d.strategies.session = { model: 3 };
      },
      /strategies\.session\.model: must be text/,
    ],
    [
      'part of something that is no id',
      (d) => {
        d.pieces[1].partOf = 'a b';
      },
      /\.partOf: "a b" is not a valid id/,
    ],
    [
      'unknown language',
      (d) => {
        d.pieces.find((p: any) => p.app).app.eco = 'cobol';
      },
      /\.app\.eco: "cobol" is not one of ts, /,
    ],
    [
      'unknown side',
      (d) => {
        d.connections[0].side = 'middle';
      },
      /\.side: "middle" is not one of /,
    ],
    [
      'decision for a requirement that is no id',
      (d) => {
        d.decisions[0].requirements = ['a b<'];
      },
      /decisions\[0\] \([\w-]+\)\.requirements/,
    ],
    [
      'no project',
      (d) => {
        delete d.project;
      },
      /project: is missing/,
    ],
  ];
  for (const [name, edit, msg] of cases) assert.throws(() => parseDocument(broken(edit)), msg, name);
});

test('several problems are reported together', () => {
  const text = broken((d) => {
    d.pieces[0].kind = 'library';
    d.decisions[0].outcome = 'approve';
  });
  assert.throws(() => parseDocument(text), /and 1 more: decisions\[0\]/);
});

test('text that is not JSON is refused as such', () => {
  assert.throws(() => parseDocument('{ nope'), /not valid JSON/);
});

test('ids that could carry markup are refused', () => {
  assert.throws(
    () =>
      parseDocument(
        broken((d) => {
          d.pieces[0].id = 'x"><img src=x onerror=alert(1)>';
        }),
      ),
    /pieces\[0\]\.id: .* is not a valid id/,
  );
  assert.throws(
    () =>
      parseDocument(
        broken((d) => {
          d.connections[0].to = 'a b';
        }),
      ),
    /connections\[0\] \([^)]+\)\.to/,
  );
});

test('each broken configuration of the form is refused, naming the field', () => {
  const cases: [unknown, RegExp][] = [
    [[], /not a configuration/],
    [{}, /^Error: apps: is missing/],
    [{ apps: [{ name: 'web', kind: 'daemon' }] }, /apps\[0\]\.kind: "daemon" is not one of web/],
    [{ apps: [{ kind: 'web' }] }, /apps\[0\]\.name: is missing/],
    [
      { apps: [], customRequirements: [{ id: 'a b', text: 'Export' }] },
      /customRequirements\[0\]\.id: "a b" is not a valid id/,
    ],
    [{ apps: [], customRequirements: [{ id: 'r1' }] }, /customRequirements\[0\] \(r1\)\.text: is missing/],
    [{ apps: [], name: 3 }, /name: must be text/],
    [{ apps: [], decisions: 'none' }, /decisions: must be an object/],
    [{ apps: [], present: 'db' }, /present: must be a list/],
  ];
  for (const [config, message] of cases) assert.throws(() => readConfig(config), message);
});

test('what a configuration leaves out comes from the example, and so does an answer the catalog does not know', () => {
  const app = (name: string) => ({ name, kind: 'web', eco: 'ts', framework: 'nextjs' });
  const c = readConfig({ name: 'shop', deploy: 'mainframe', apps: [app('web'), app('admin')] });
  assert.deepEqual([c.name, c.deploy, c.strategy], ['shop', DEFAULT.deploy, DEFAULT.strategy]);
  assert.deepEqual(
    c.apps.map((a: { id: string }) => a.id),
    ['a1', 'a2'],
  );
});

test("the example's deferral does not come with a deployment target of one's own, nor back once undone", () => {
  const { deferrals, ...undone } = readConfig(DEFAULT);
  assert.ok(deferrals.deploy);
  assert.equal(readConfig(undone).deferrals, undefined);
});
