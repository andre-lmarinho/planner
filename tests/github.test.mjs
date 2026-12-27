// #gh=owner/repo: values checked, URL only on raw.githubusercontent.com, file capped, errors with a kind.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fetchGithubFile, githubFragment, githubPageUrl, readGithubFragment } from '../src/share/github.js';
import { MAX_DOCUMENT_BYTES } from '../src/shared/stream.ts';

/** The address a fragment is read from. */
async function addressOf(fragment) {
  let asked;
  await fetchGithubFile(readGithubFragment(fragment), async (url) => {
    asked = url;
    return new Response('{}');
  });
  return asked;
}

test('a repository fragment, with the defaults', async () => {
  const s = readGithubFragment('#gh=andre-lmarinho/turistar');
  assert.deepEqual(s, { owner: 'andre-lmarinho', repo: 'turistar', ref: null, path: 'architecture.json' });
  assert.equal(
    await addressOf('#gh=andre-lmarinho/turistar'),
    'https://raw.githubusercontent.com/andre-lmarinho/turistar/HEAD/architecture.json',
  );
  assert.equal(githubPageUrl(s), 'https://github.com/andre-lmarinho/turistar');
  assert.equal(githubFragment(s), 'gh=andre-lmarinho/turistar');
});

test('ref and path', async () => {
  const fragment = 'gh=acme/app.web&ref=release/v1.2&path=docs/arch/architecture.json',
    s = readGithubFragment(fragment);
  assert.equal(
    await addressOf(fragment),
    'https://raw.githubusercontent.com/acme/app.web/release/v1.2/docs/arch/architecture.json',
  );
  assert.deepEqual(readGithubFragment(`#${githubFragment(s)}`), s);
  assert.equal(
    await addressOf('gh=a/b&ref=3f2c1ab'),
    'https://raw.githubusercontent.com/a/b/3f2c1ab/architecture.json',
  );
});

test('every value is checked: nothing can leave the repository or the host', () => {
  const bad = [
    'gh=acme',
    'gh=acme/app/extra',
    'gh=-acme/app',
    'gh=ac--me/app',
    'gh=acme/..',
    'gh=acme/a%20b',
    'gh=evil.com%2F/app',
    'gh=acme/app&ref=../other',
    'gh=acme/app&ref=a//b',
    'gh=acme/app&ref=main.lock',
    'gh=acme/app&ref=',
    'gh=acme/app&ref=%3Cscript%3E',
    'gh=acme/app&path=../../etc/passwd.json',
    'gh=acme/app&path=/abs.json',
    'gh=acme/app&path=architecture.yaml',
    'gh=acme/app&path=a?b.json',
    'gh=acme/app&path=https://evil.com/x.json',
    'gh=acme/app&path=a%2F..%2Fb.json',
  ];
  for (const f of bad) assert.throws(() => readGithubFragment(f), /not a/, f);
});

const respond =
  (body, init = {}) =>
  async () =>
    new Response(body, init);

test('fetching: the text, or an error with a kind', async () => {
  const s = readGithubFragment('gh=acme/app');
  let options;
  assert.equal(
    await fetchGithubFile(s, async (_, given) => {
      options = given;
      return new Response('{"a":1}');
    }),
    '{"a":1}',
  );
  assert.equal(options.credentials, 'omit');
  await assert.rejects(
    fetchGithubFile(s, respond('404: Not Found', { status: 404 })),
    (e) => e.kind === 'not-found' && /may be private/.test(e.message),
  );
  await assert.rejects(fetchGithubFile(s, respond('', { status: 500 })), (e) => e.kind === 'http');
  await assert.rejects(
    fetchGithubFile(s, async () => {
      throw new TypeError('Failed to fetch');
    }),
    (e) => e.kind === 'network',
  );
  const elsewhere = Object.defineProperty(new Response('{}'), 'url', {
    value: 'https://evil.example/architecture.json',
  });
  await assert.rejects(
    fetchGithubFile(s, async () => elsewhere),
    (e) => e.kind === 'http',
    'an answer from another host',
  );
  await assert.rejects(fetchGithubFile(s, respond(new Uint8Array([0xff, 0xfe, 0x00]))), (e) => e.kind === 'invalid');
  await assert.rejects(fetchGithubFile(s, respond('x'.repeat(MAX_DOCUMENT_BYTES + 1))), (e) => e.kind === 'too-large');
  await assert.rejects(
    fetchGithubFile(s, respond('x', { headers: { 'content-length': String(MAX_DOCUMENT_BYTES + 1) } })),
    (e) => e.kind === 'too-large',
  );
});

test('the published security policy lets the page connect only to itself and raw.githubusercontent.com', () => {
  const vercel = JSON.parse(fs.readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));
  const csp = vercel.headers.flatMap((h) => h.headers).find((h) => h.key === 'Content-Security-Policy').value;
  const directives = Object.fromEntries(
    csp
      .split(';')
      .map((d) => d.trim().split(/\s+/))
      .map(([k, ...v]) => [k, v]),
  );
  assert.deepEqual(directives['connect-src'], ["'self'", 'https://raw.githubusercontent.com']);
  assert.deepEqual(directives['default-src'], ["'none'"]);
  for (const [k, v] of Object.entries(directives))
    if (k !== 'connect-src') assert.ok(!v.some((x) => /github/.test(x)), k);
});
