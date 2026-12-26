/* =========================================================================
   share/github — an architecture.json read from a public GitHub repository
   #gh=owner/repo[&ref=branch|tag|commit][&path=dir/file.json]
   The file is fetched from raw.githubusercontent.com, the only host this
   page may connect to besides itself. Every value is checked before it goes
   into the URL, the file is capped like a link, and it is always read-only.
   ========================================================================= */
import { MAX_SHARE_BYTES } from './link.js';

const GITHUB_RAW = 'https://raw.githubusercontent.com';
const DEFAULT_PATH = 'architecture.json';
const OWNER = /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/;
const REPO = /^[A-Za-z0-9._-]{1,100}$/;
const SEGMENT = /^[A-Za-z0-9._-]{1,255}$/;

/** A path of safe segments: no empty, "." or ".." segment, nothing that could leave the repository. */
function safePath(text, max){
  if (typeof text !== 'string' || !text || text.length > max) return false;
  return text.split('/').every(s => SEGMENT.test(s) && s !== '.' && s !== '..');
}

/** What a fragment asks for: {owner, repo, ref, path}, or null when it has no gh=. Throws with the bad value. */
function readGithubFragment(fragment){
  const params = new URLSearchParams(String(fragment || '').replace(/^#/, ''));
  if (!params.has('gh')) return null;
  const [owner, repo, ...extra] = String(params.get('gh')).split('/');
  if (extra.length || !OWNER.test(owner || '')) throw new Error(`“${params.get('gh')}” is not a GitHub repository: use owner/repo`);
  if (!REPO.test(repo || '') || repo === '.' || repo === '..') throw new Error(`“${params.get('gh')}” is not a GitHub repository: use owner/repo`);
  const ref = params.has('ref') ? params.get('ref') : null;
  if (ref !== null && (!safePath(ref, 255) || /\.lock(\/|$)/.test(ref))) throw new Error(`“${ref}” is not a branch, tag or commit`);
  const path = params.has('path') ? params.get('path') : DEFAULT_PATH;
  if (!safePath(path, 1024) || !/\.json$/.test(path)) throw new Error(`“${path}” is not a path to a .json file in the repository`);
  return {owner, repo, ref, path};
}

/** The fragment (without "#") for a repository's architecture; ref and path only when they are not the defaults. */
function githubFragment({owner, repo, ref = null, path = DEFAULT_PATH}){
  return `gh=${owner}/${repo}${ref ? `&ref=${encodeURIComponent(ref)}` : ''}${path && path !== DEFAULT_PATH ? `&path=${encodeURIComponent(path)}` : ''}`;
}

const encodePath = text => text.split('/').map(encodeURIComponent).join('/');
/** The raw file URL: always on raw.githubusercontent.com, built only from checked values. */
function githubRawUrl({owner, repo, ref, path}){
  return `${GITHUB_RAW}/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/${encodePath(ref || 'HEAD')}/${encodePath(path)}`;
}
/** The page of the repository (or of the file, at a ref) on github.com, for people to follow. */
function githubPageUrl({owner, repo, ref, path}){
  const base = `https://github.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
  return ref || path !== DEFAULT_PATH ? `${base}/blob/${encodePath(ref || 'HEAD')}/${encodePath(path)}` : base;
}

/** An error with a kind the page can explain: not-found, too-large, http or network. */
function githubError(kind, message){ const e = new Error(message); e.kind = kind; return e; }

/** Fetches the file as text. Rejects with a kind; never sends cookies, never reads past the cap. */
async function fetchGithubFile(spec, fetchImpl = fetch){
  const url = githubRawUrl(spec), where = `${spec.path} in ${spec.owner}/${spec.repo}${spec.ref ? ` at ${spec.ref}` : ''}`;
  let res;
  try { res = await fetchImpl(url, {credentials:'omit', cache:'no-cache', referrerPolicy:'no-referrer'}); }
  catch (_){ throw githubError('network', `GitHub could not be reached to read ${where}`); }
  if (res.url && !res.url.startsWith(GITHUB_RAW + '/')) throw githubError('http', `GitHub answered from another address`);
  if (res.status === 404) throw githubError('not-found', `${where} was not found. The repository may be private, or the file may not exist on that branch.`);
  if (!res.ok) throw githubError('http', `GitHub answered ${res.status} for ${where}`);
  if (+res.headers.get('content-length') > MAX_SHARE_BYTES) throw githubError('too-large', `${where} is larger than 2 MB`);
  const reader = res.body.getReader(), parts = [];
  let size = 0;
  try {
    for (;;){
      const {done, value} = await reader.read();
      if (done) break;
      size += value.length;
      if (size > MAX_SHARE_BYTES){ await reader.cancel(); throw githubError('too-large', `${where} is larger than 2 MB`); }
      parts.push(value);
    }
  } catch (e){ throw e.kind ? e : githubError('network', `The download of ${where} was interrupted`); }
  try { return new TextDecoder('utf-8', {fatal:true}).decode(await new Blob(parts).arrayBuffer()); }
  catch (_){ throw githubError('invalid', `${where} is not UTF-8 text`); }
}

export { GITHUB_RAW, readGithubFragment, githubFragment, githubRawUrl, githubPageUrl, fetchGithubFile };
