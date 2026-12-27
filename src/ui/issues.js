import { PIECE_ID } from '../form/document.ts';
import { nameOfPiece } from '../model/document.ts';
import { describeIssue } from '../model/messages.ts';
import { esc } from '../shared/text.ts';
import { bindActions, lockEdits } from './actions.js';
import { byId, toast } from './dom.js';
import { plural } from './html.js';
import { showPiece } from './map/map.js';
import { state } from './state.js';

/* What the architecture rules say, above the prompt. In the form, a piece they question can be kept with a recorded reason. */
const root = byId('issues');

function issueHTML(issue) {
  const { doc } = state.plan,
    id = issue.refs[0],
    canKeep = state.source === 'form' && issue.code === 'piece.unjustified',
    open = canKeep && state.ui.justify === id;
  return `<li class="${issue.level}" data-ref="${esc(id)}">${esc(describeIssue(issue, doc))}${canKeep && !open ? ` <button class="linkbtn" data-justify="${esc(id)}">record a reason</button>` : ''}
      ${open ? `<div class="just"><input class="field sm" data-justtext="${esc(id)}" placeholder="Why keep ${esc(nameOfPiece(doc, id))}?"><button class="btn sm" data-justsave="${esc(id)}">Save</button></div>` : ''}</li>`;
}
const recorded = (title, rows) =>
  rows.length
    ? `<div class="kept"><span class="rql">${title}</span>${rows.map((r) => `<div class="keptrow" data-ref="${esc(r.ref)}"><b>${esc(r.name)}</b> <span>${esc(r.why)}</span><button class="x" ${r.undo} title="${r.title}" aria-label="${esc(r.label)}">✕</button></div>`).join('')}</div>`
    : '';

export function drawIssues() {
  const { analysis, prompt, doc } = state.plan,
    form = state.source === 'form',
    { decisions = {}, deferrals } = state.config;
  const list = analysis.issues.filter((i) => i.level !== 'block'); // what blocks is shown in place of the prompt
  const kept = !form
    ? []
    : Object.entries(decisions).map(([ref, why]) => {
        const id = state.plan.pieceOf(ref),
          name = nameOfPiece(doc, id);
        return {
          ref: id,
          name,
          why,
          undo: `data-unjustify="${esc(ref)}"`,
          title: 'Delete the reason',
          label: `Delete the reason for ${name}`,
        };
      });
  const deferred =
    !form || !deferrals || !prompt
      ? []
      : [
          {
            ref: PIECE_ID.deploy,
            name: 'Deployment target',
            why: `${deferrals.deploy.reason} Reopen when: ${deferrals.deploy.condition}`,
            undo: 'data-undefer="1"',
            title: 'Undo the deferral',
            label: 'Undo the deferral of the deployment target',
          },
        ];
  if (!list.length && !kept.length && !deferred.length) {
    root.innerHTML = '';
    return;
  }
  const counts = [
    ['warn', 'warning'],
    ['info', 'note'],
  ]
    .map(([level, word]) => [level, word, list.filter((i) => i.level === level).length])
    .filter(([, , n]) => n);
  root.innerHTML = `<details ${state.ui.issuesOpen ? 'open' : ''}><summary>Architecture rules: ${counts.map(([level, word, n]) => `<span class="${level}">${plural(n, word)}</span>`).join(' · ') || 'nothing pending'}</summary><ul>${list.map(issueHTML).join('')}</ul>${recorded('Kept by decision', kept)}${recorded('Deferred', deferred)}</details>`;
  lockEdits(root);
}

function saveReason(id) {
  const why = root.querySelector('[data-justtext]').value.trim();
  if (!why) return;
  state.config.decisions = { ...state.config.decisions, [state.plan.refOf(id)]: why };
  state.ui.justify = null;
  return () => toast('Reason recorded');
}
bindActions(root, () => ({
  edit: {
    justify: (id) => {
      state.ui.justify = id;
      return () => root.querySelector('[data-justtext]').focus();
    },
    justsave: saveReason,
    undefer: () => {
      delete state.config.deferrals;
    },
    unjustify: (id) => {
      delete state.config.decisions[id];
    },
  },
  enter: { justtext: saveReason },
}));
root.addEventListener(
  'toggle',
  (ev) => {
    state.ui.issuesOpen = ev.target.open;
  },
  true,
);
root.addEventListener('click', (ev) => {
  const row = !ev.target.closest('button,.just') && ev.target.closest('[data-ref]');
  if (row) showPiece(row.dataset.ref);
});
