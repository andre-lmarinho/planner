// #gh=owner/repo: values checked, URL only on raw.githubusercontent.com, file capped, errors with a kind.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { readGithubFragment, githubFragment, githubRawUrl, githubPageUrl, fetchGithubFile } from '../src/share/github.js';
import { MAX_SHARE_BYTES } from '../src/share/link.js';

test('a repository fragment, with the defaults', () => {
  const s = readGithubFragment('#gh=andre-lmarinho/turistar');
  assert.deepEqual(s, { owner: 'andre-lmarinho', repo: 'turistar', ref: null, path: 'architecture.json' });
  assert.equal(githubRawUrl(s), 'https://raw.githubusercontent.com/andre-lmarinho/turistar/HEAD/architecture.json');
  assert.equal(githubPageUrl(s), 'https://github.com/andre-lmarinho/turistar');
  assert.equal(githubFragment(s), 'gh=andre-lmarinho/turistar');
  assert.equal(readGithubFragment('#doc=abc'), null);
});

test('ref and path', () => {
  const s = readGithubFragment('gh=acme/app.web&ref=release/v1.2&path=docs/arch/architecture.json');
  assert.equal(githubRawUrl(s), 'https://raw.githubusercontent.com/acme/app.web/release/v1.2/docs/arch/architecture.json');
  assert.deepEqual(readGithubFragment(`#${githubFragment(s)}`), s);
  assert.equal(githubRawUrl(readGithubFragment('gh=a/b&ref=3f2c1ab')), 'https://raw.githubusercontent.com/a/b/3f2c1ab/architecture.json');
});

test('every value is checked: nothing can leave the repository or the host', () => {
  const bad = [
    'gh=acme', 'gh=acme/app/extra', 'gh=-acme/app', 'gh=ac--me/app', 'gh=acme/..', 'gh=acme/a%20b', 'gh=evil.com%2F/app',
    'gh=acme/app&ref=../other', 'gh=acme/app&ref=a//b', 'gh=acme/app&ref=main.lock', 'gh=acme/app&ref=', 'gh=acme/app&ref=%3Cscript%3E',
    'gh=acme/app&path=../../etc/passwd.json', 'gh=acme/app&path=/abs.json', 'gh=acme/app&path=architecture.yaml', 'gh=acme/app&path=a?b.json',
    'gh=acme/app&path=https://evil.com/x.json', 'gh=acme/app&path=a%2F..%2Fb.json',
  ];
  for (const f of bad) assert.throws(() => readGithubFragment(f), /not a/, f);
});

const respond = (body, init = {}) => async () => new Response(body, init);

test('fetching: the text, or an error with a kind', async () => {
  const s = readGithubFragment('gh=acme/app');
  let asked;
  assert.equal(await fetchGithubFile(s, async (url, opts) => { asked = { url, opts }; return new Response('{"a":1}'); }), '{"a":1}');
  assert.equal(asked.url, 'https://raw.githubusercontent.com/acme/app/HEAD/architecture.json');
  assert.equal(asked.opts.credentials, 'omit');
  await assert.rejects(fetchGithubFile(s, respond('404: Not Found', { status: 404 })), (e) => e.kind === 'not-found' && /may be private/.test(e.message));
  await assert.rejects(fetchGithubFile(s, respond('', { status: 500 })), (e) => e.kind === 'http');
  await assert.rejects(fetchGithubFile(s, async () => { throw new TypeError('Failed to fetch'); }), (e) => e.kind === 'network');
  await assert.rejects(fetchGithubFile(s, respond('x'.repeat(MAX_SHARE_BYTES + 1))), (e) => e.kind === 'too-large');
  await assert.rejects(fetchGithubFile(s, respond('x', { headers: { 'content-length': String(MAX_SHARE_BYTES + 1) } })), (e) => e.kind === 'too-large');
});

test('the published security policy lets the page connect only to itself and raw.githubusercontent.com', () => {
  const vercel = JSON.parse(fs.readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));
  const csp = vercel.headers.flatMap((h) => h.headers).find((h) => h.key === 'Content-Security-Policy').value;
  const directives = Object.fromEntries(csp.split(';').map((d) => d.trim().split(/\s+/)).map(([k, ...v]) => [k, v]));
  assert.deepEqual(directives['connect-src'], ["'self'", 'https://raw.githubusercontent.com']);
  assert.deepEqual(directives['default-src'], ["'none'"]);
  for (const [k, v] of Object.entries(directives)) if (k !== 'connect-src') assert.ok(!v.some((x) => /github/.test(x)), k);
});
