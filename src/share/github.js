import { MAX_DOCUMENT_BYTES, NotTextError, readText, TooLargeError } from '../shared/stream.ts';
import { fragmentParams } from './link.js';

/*
 * An architecture.json read from a public GitHub repository: #gh=owner/repo[&ref=branch|tag|commit][&path=dir/file.json].
 * It is fetched from raw.githubusercontent.com, the only host this page may connect to besides itself. Every value is
 * checked before it goes into the URL.
 */

const GITHUB_RAW = 'https://raw.githubusercontent.com';
const DEFAULT_PATH = 'architecture.json';
const OWNER = /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/;
const REPO = /^[A-Za-z0-9._-]{1,100}$/;
const SEGMENT = /^[A-Za-z0-9._-]{1,255}$/;

/** A path of safe segments: no empty, "." or ".." segment, nothing that could leave the repository. */
function safePath(text, max) {
  if (!text || text.length > max) return false;
  return text.split('/').every((s) => SEGMENT.test(s) && s !== '.' && s !== '..');
}

export const asksForGithub = (fragment) => fragmentParams(fragment).has('gh');

/** What a fragment with gh= asks for: {owner, repo, ref, path}. Throws with the bad value. */
export function readGithubFragment(fragment) {
  const params = fragmentParams(fragment);
  const [owner, repo, ...extra] = String(params.get('gh')).split('/');
  if (extra.length || !OWNER.test(owner) || !REPO.test(repo || '') || repo === '.' || repo === '..')
    throw new Error(`“${params.get('gh')}” is not a GitHub repository: use owner/repo`);
  const ref = params.has('ref') ? params.get('ref') : null;
  if (ref !== null && (!safePath(ref, 255) || /\.lock(\/|$)/.test(ref)))
    throw new Error(`“${ref}” is not a branch, tag or commit`);
  const path = params.has('path') ? params.get('path') : DEFAULT_PATH;
  if (!safePath(path, 1024) || !path.endsWith('.json'))
    throw new Error(`“${path}” is not a path to a .json file in the repository`);
  return { owner, repo, ref, path };
}

/** The fragment (without "#") for a repository's architecture; ref and path only when they are not the defaults. */
export function githubFragment({ owner, repo, ref = null, path = DEFAULT_PATH }) {
  return `gh=${owner}/${repo}${ref ? `&ref=${encodeURIComponent(ref)}` : ''}${path && path !== DEFAULT_PATH ? `&path=${encodeURIComponent(path)}` : ''}`;
}

const encodePath = (text) => text.split('/').map(encodeURIComponent).join('/');
/** The raw file URL: always on raw.githubusercontent.com, built only from checked values. */
function githubRawUrl({ owner, repo, ref, path }) {
  return `${GITHUB_RAW}/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/${encodePath(ref || 'HEAD')}/${encodePath(path)}`;
}
/** The page of the repository (or of the file, at a ref) on github.com, for people to follow. */
export function githubPageUrl({ owner, repo, ref, path }) {
  const base = `https://github.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
  return ref || path !== DEFAULT_PATH ? `${base}/blob/${encodePath(ref || 'HEAD')}/${encodePath(path)}` : base;
}

/** An error with a kind the page can explain: link, not-found, too-large, invalid, http or network. */
export const githubError = (kind, message) => Object.assign(new Error(message), { kind });

/** Fetches the file as text. Rejects with a kind; never sends cookies, never reads past the limit. */
export async function fetchGithubFile(spec, fetchImpl = fetch) {
  const url = githubRawUrl(spec),
    where = `${spec.path} in ${spec.owner}/${spec.repo}${spec.ref ? ` at ${spec.ref}` : ''}`;
  let res;
  try {
    res = await fetchImpl(url, { credentials: 'omit', cache: 'no-cache', referrerPolicy: 'no-referrer' });
  } catch {
    throw githubError('network', `GitHub could not be reached to read ${where}`);
  }
  if (res.url && !res.url.startsWith(GITHUB_RAW + '/'))
    throw githubError('http', 'GitHub answered from another address');
  if (res.status === 404)
    throw githubError(
      'not-found',
      `${where} was not found. The repository may be private, or the file may not exist on that branch.`,
    );
  if (!res.ok) throw githubError('http', `GitHub answered ${res.status} for ${where}`);
  const tooLarge = () => githubError('too-large', `${where} is larger than ${MAX_DOCUMENT_BYTES / 2 ** 20} MB`);
  if (+res.headers.get('content-length') > MAX_DOCUMENT_BYTES) throw tooLarge();
  try {
    return await readText(res.body);
  } catch (e) {
    throw e instanceof TooLargeError
      ? tooLarge()
      : e instanceof NotTextError
        ? githubError('invalid', `${where} is not UTF-8 text`)
        : githubError('network', `The download of ${where} was interrupted`);
  }
}
