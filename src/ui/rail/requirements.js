import { PRIORITIES } from '../../catalog/vocabulary.ts';
import { nameOfPiece, pieceLabel, requirementNeeds } from '../../model/document.ts';
import { esc } from '../../shared/text.ts';
import { editorToggle, options } from '../html.js';
import { state } from '../state.js';

/* A requirement in the rail: how it stands, and the editor of its priority, criterion and links. The form and a document share it. */
const PRIORITY_HINT = {
  must: 'Without it there is no prompt. Needs a verifiable criterion.',
  should: 'If it is not met, it is a warning.',
  could: 'If it is not met, it is only a note.',
};
export const byLabel = (a, b) => pieceLabel(a).localeCompare(pieceLabel(b));

export function requirementTag(r) {
  const [cls, text] =
    !requirementNeeds(r).length && !(r.pieces || []).length
      ? ['gap', 'unlinked']
      : state.plan.analysis.evaluation.requirements[r.id].met
        ? ['ok', 'met']
        : ['gap', 'gap'];
  return `<small class="${cls}">${text}</small>`;
}

function freeLinks(r, { missingPieces }) {
  const {
      doc,
      analysis: { evaluation },
    } = state.plan,
    linked = r.pieces || [];
  const chips = linked
    .map((id) => {
      const gone = missingPieces.includes(id),
        name = esc(nameOfPiece(doc, id));
      return `<span class="lk ${gone ? 'gone' : ''}" title="${gone ? 'This piece is not in the system' : ''}">${name}<button class="x" data-rqunlink="${esc(r.id)}" data-v="${esc(id)}" title="Unlink" aria-label="Unlink ${name}">✕</button></span>`;
    })
    .join('');
  const others = doc.pieces
    .filter(
      (p) =>
        (evaluation.pieces[p.id].active || p.status === 'proposed') && p.kind !== 'platform' && !linked.includes(p.id),
    )
    .sort(byLabel);
  return `<div class="rqrow"><span class="rql">Met by</span><div class="lks">${chips || '<span class="muted">no piece: the prompt only asks not to rule it out</span>'}</div>
      <select class="field sm" data-rqlink="${esc(r.id)}" aria-label="Link to a piece"><option value="">+ link to a piece</option>${options(others.map((p) => [p.id, pieceLabel(p) + (p.status === 'proposed' ? ' (proposed)' : '')]))}</select></div>`;
}
const catalogLinks = (r, { by }) =>
  `<div class="rqrow"><span class="rql">Met by</span><div class="lks">${by.map((id) => `<span class="lk ro">${esc(nameOfPiece(state.plan.doc, id))}</span>`).join('') || `<span class="muted">nothing yet: needs ${esc(requirementNeeds(r).join(', '))}</span>`}</div></div>`;

function editor(r) {
  const at = state.plan.analysis.evaluation.requirements[r.id];
  return `<div class="rqed">
    <div class="rqrow"><span class="rql">Priority</span><div class="seg rqpri">${PRIORITIES.map((p) => `<button class="${r.priority === p ? 'on' : ''}" data-rqpri="${esc(r.id)}" data-v="${p}" title="${PRIORITY_HINT[p]}">${p}</button>`).join('')}</div><span class="rqhint">${PRIORITY_HINT[r.priority]}</span></div>
    <label class="rqrow"><span class="rql">Acceptance criterion</span><textarea class="field sm" rows="3" data-rqacc="${esc(r.id)}" placeholder="How to tell it is done: what someone does or sees to check it.">${esc(r.acceptance)}</textarea></label>
    ${r.source === 'free' ? freeLinks(r, at) : catalogLinks(r, at)}
  </div>`;
}
/** Under a requirement: its priority and criterion, and the editor when it is open. */
export function requirementBlock(r) {
  const open = state.ui.reqEdit === r.id;
  return (
    editorToggle('data-rqedit', r.id, {
      open,
      title: 'Priority and acceptance criterion',
      chip: `p-${r.priority}`,
      chipLabel: r.priority,
      text: r.acceptance,
      missing: r.priority === 'must' && 'verifiable criterion missing',
      empty: 'no criterion',
    }) + (open ? editor(r) : '')
  );
}
export const newRequirement = (placeholder) =>
  `<div class="addreq"><input class="field sm" data-newreq placeholder="${placeholder}"><button class="btn" data-addreq="1">Add</button></div>`;
