import {
  asksForGithub,
  fetchGithubFile,
  githubError,
  githubFragment,
  githubPageUrl,
  readGithubFragment,
} from '../share/github.js';
import { readShareFragment, shareFragment, sharedKind } from '../share/link.js';
import { esc } from '../shared/text.ts';
import { byId, toast } from './dom.js';
import { replaceWork } from './replace.js';
import { currentWork, state, update } from './state.js';
import { readWork, SOURCES, textOf } from './work.js';

/* An architecture that travels in the address: the links this page makes, and the ones it opens. */
const shareBox = byId('share'),
  loading = byId('ghload'),
  readBar = byId('readbar');
const pageUrl = () => location.href.split('#')[0];
const outside = 'target="_blank" rel="noopener noreferrer"';
const atRef = ({ ref }) => (ref ? ` at <code>${esc(ref)}</code>` : '');

/** Says that the page is read-only and where its architecture came from. A share box made before no longer says what is open, so it closes. */
export function drawLink() {
  const { readOnly, origin } = state;
  document.body.classList.toggle('readonly', readOnly);
  if (!readOnly) document.documentElement.classList.remove('fits-phone');
  readBar.hidden = !readOnly;
  byId('readwhat').innerHTML = origin
    ? `Read-only view of <code>${esc(origin.path)}</code> from <a href="${esc(githubPageUrl(origin))}" ${outside}>${esc(origin.owner)}/${esc(origin.repo)}</a>${atRef(origin)}. Nothing is saved in this browser.`
    : 'Read-only view of a shared architecture: nothing here can be changed or is saved in this browser.';
  closeShare();
}
const leaveLink = () => history.replaceState(null, '', pageUrl());
readBar.addEventListener('click', (ev) => {
  if (
    ev.target.closest('[data-editcopy]') &&
    replaceWork(currentWork(), { asking: 'Making an editable copy', message: 'Editable copy saved in this browser' })
  )
    leaveLink();
});

function rowHTML([id, title, hint, link]) {
  return `<div class="shrow"><div class="shh"><b>${title}</b><span>${hint}</span></div><div class="shl"><input class="field sm" readonly value="${esc(link)}" data-shurl="${id}" aria-label="${title}"><button class="btn sm" data-shcopy="${id}">Copy</button></div></div>`;
}
async function openShare() {
  const { origin, readOnly, source } = state,
    linkTo = async (read) =>
      `${pageUrl()}#${await shareFragment(SOURCES[source].linkKind, textOf(currentWork()), read)}`;
  const view = await linkTo(true),
    repository = origin && `${pageUrl()}#${githubFragment(origin)}`;
  const rows = [
    ...(origin
      ? [
          [
            'gh',
            'From the repository',
            'Always opens the architecture.json in the repository as it is now, read-only. Put this link in the README.',
            repository,
          ],
          [
            'md',
            'For the README',
            'A Markdown link to paste in the repository README.',
            `[Open the architecture in Architecture Planner](${repository})`,
          ],
        ]
      : []),
    ...(readOnly
      ? []
      : [
          [
            'edit',
            'Editable copy',
            'Opens as their own copy, saved in their browser; they are asked before it replaces work they have.',
            await linkTo(false),
          ],
        ]),
    ['read', 'Read-only', 'Opens the map, the rules and the prompt; nothing can be changed or saved.', view],
  ];
  shareBox.innerHTML = `<div class="shhead"><b>Share this ${SOURCES[source].noun}</b><button class="x" data-shclose="1" aria-label="Close">✕</button></div>
    ${rows.map(rowHTML).join('')}
    <p class="muted">The architecture travels inside the link: nothing is uploaded, and anyone with the link can open it.${view.length > 8000 ? ` This link is long (${view.length.toLocaleString('en-US')} characters); some chat apps cut long links, so the architecture.json file may travel better.` : ''}</p>`;
  shareBox.classList.add('on');
}
const closeShare = () => shareBox.classList.remove('on');
shareBox.addEventListener('click', async (ev) => {
  const b = ev.target.closest('button');
  if (!b) return;
  if (b.dataset.shclose) return closeShare();
  const input = shareBox.querySelector(`[data-shurl="${b.dataset.shcopy}"]`);
  try {
    await navigator.clipboard.writeText(input.value);
    toast('Link copied');
  } catch {
    input.focus();
    input.select();
    toast('Select the link and copy it');
  }
});
byId('btnShare').addEventListener('click', () => (shareBox.classList.contains('on') ? closeShare() : openShare()));

/** The page opened read-only for a link, and none has opened yet. */
let expected = false;
/** Counts the links opened: only the last one may still change the page. */
let latest = 0;
/** Opens the architecture that travels inside a link. An editable one becomes this browser's own work, so its address goes back to the plain page. */
async function openShared() {
  const run = ++latest;
  showCard('');
  let opened = false,
    shared;
  try {
    shared = await readShareFragment(location.hash);
    if (run !== latest) return;
    const next = readWork({
      source: Object.keys(SOURCES).find((s) => SOURCES[s].linkKind === shared.kind),
      text: shared.text,
    });
    opened = replaceWork(next, {
      readOnly: shared.read,
      asking: 'Opening this link',
      message: shared.read ? 'Read-only view of a shared architecture' : 'Shared architecture opened as your copy',
    });
  } catch (e) {
    if (run === latest) toast(`Could not open the link: ${e.message}`);
  }
  // The page opened read-only for this link: it goes back to the work saved in this browser.
  const back = !opened && expected && run === latest;
  if (opened || back) expected = false;
  if (back) {
    state.readOnly = false;
    update();
  }
  if (back || (shared && !shared.read)) leaveLink();
}

const PROBLEM = {
  'not-found': 'File not found',
  invalid: 'This architecture.json cannot be opened',
  'too-large': 'The file is too large',
  network: 'GitHub could not be reached',
  http: 'GitHub did not send the file',
  link: 'This link is not valid',
};
/** The same file would be just as wrong on a second try. */
const FINAL = ['invalid', 'too-large'];
function showCard(html) {
  loading.innerHTML = html;
  loading.hidden = !html;
  document.documentElement.classList.toggle('gh-wait', !!html);
}
const loadingCard = (spec) =>
  `<div class="ghcard"><span class="spin" aria-hidden="true"></span><b>Loading the architecture</b><p>Reading <code>${esc(spec.path)}</code> from <b>${esc(spec.owner)}/${esc(spec.repo)}</b>${atRef(spec)} on GitHub…</p></div>`;
function problemCard({ kind, message }, spec) {
  return `<div class="ghcard bad" role="alert"><b>${PROBLEM[kind]}</b><p>${esc(message)}</p>
      ${spec ? `<p class="muted">Repository: <a href="https://github.com/${esc(spec.owner)}/${esc(spec.repo)}" ${outside}>github.com/${esc(spec.owner)}/${esc(spec.repo)}</a></p>` : ''}
      <div class="ghact">${spec && !FINAL.includes(kind) ? '<button class="btn primary" data-ghretry="1">Try again</button>' : ''}<a class="btn" href="${esc(pageUrl())}">Open the planner</a></div></div>`;
}
/** Opens the architecture.json of a public repository, read-only, without touching the work saved in this browser. */
async function openGithub() {
  const run = ++latest;
  let spec = null;
  try {
    try {
      spec = readGithubFragment(location.hash);
    } catch (e) {
      throw githubError('link', e.message);
    }
    showCard(loadingCard(spec));
    const text = await fetchGithubFile(spec);
    if (run !== latest) return;
    let next;
    try {
      next = readWork({ source: 'document', text });
    } catch (e) {
      throw githubError(
        'invalid',
        `${spec.path} in ${spec.owner}/${spec.repo} is not a valid architecture document: ${e.message}`,
      );
    }
    showCard('');
    if (!replaceWork(next, { readOnly: true, origin: spec })) throw githubError('invalid', 'It could not be drawn.');
    expected = false;
  } catch (e) {
    if (run === latest) showCard(problemCard(e, spec));
  }
}
loading.addEventListener('click', (ev) => {
  if (ev.target.closest('[data-ghretry]')) openGithub();
});

export async function openLink() {
  if (asksForGithub(location.hash)) await openGithub();
  else if (sharedKind(location.hash)) await openShared();
}
/** Before the first drawing: a page that is about to show a read-only link is read-only from the start. */
export function expectLink() {
  const github = asksForGithub(location.hash),
    shared = sharedKind(location.hash);
  if (!github && !(shared && shared.read)) return;
  state.readOnly = expected = true;
  // A phone lays the presentation out at its own width from the start, not at the editor's.
  if (github || shared.kind === SOURCES.document.linkKind) document.documentElement.classList.add('fits-phone');
}
addEventListener('hashchange', openLink);
