import { byPriority } from '../../catalog/vocabulary.ts';
import { decisionOn, nameOfPiece, pieceLabel, requirementRef } from '../../model/document.ts';
import {
  addConnection,
  addRequirement,
  cancelRemoval,
  dropConnection,
  dropProposal,
  editDecision,
  editRequirement,
  markRemoval,
  openDecision,
  proposePiece,
  removeRequirement,
} from '../../model/edit.ts';
import { sortedById, unique } from '../../shared/data.ts';
import { esc } from '../../shared/text.ts';
import { toast } from '../dom.js';
import { collapseRail } from '../html.js';
import { light, showOnSystem, showPiece } from '../map/map.js';
import { SIDE_LABEL } from '../pieces.js';
import { exportDocument } from '../files.js';
import { replaceWork } from '../replace.js';
import { state } from '../state.js';
import {
  canPropose,
  decisionEditor,
  decisionToggle,
  draftConnection,
  draftProposal,
  proposalForm,
  removalForm,
} from './decisions.js';
import { newRequirement, requirementBlock } from './requirements.js';

/* An architecture document in the rail: its decisions, requirements and flows. */
const lights = (ids) => `data-focus="${esc(ids.join(' '))}"`;
const isActive = (p) => state.plan.analysis.evaluation.pieces[p.id].active;

function decisionHTML(doc, d) {
  const open = state.ui.decEdit === d.id;
  return `<div class="rq doc"><button class="ditem" ${lights(d.subject.pieces)}>
      <b>${esc(d.question)}</b><span class="dsub">${esc(d.subject.pieces.map((id) => nameOfPiece(doc, id)).join(', '))}</span>
      ${d.condition && !open ? `<span class="dtext"><i>Reopen when:</i> ${esc(d.condition)}</span>` : ''}</button>${decisionToggle(doc, d, open)}${open ? decisionEditor(doc, d, state.ui.connection) : ''}</div>`;
}
function requirementHTML(r) {
  const { met, by } = state.plan.analysis.evaluation.requirements[r.id],
    free = r.source === 'free';
  return `<div class="rq doc"><button class="ditem" ${lights([requirementRef(r.id), ...by])}><span class="dot ${met ? 'ok' : r.priority === 'must' ? 'bad' : 'warn'}"></span><b>${esc(r.text)}</b>${free ? '' : ' <i class="muted">catalog</i>'}</button>${free ? `<button class="x" data-rmdocreq="${esc(r.id)}" title="Remove requirement" aria-label="Remove requirement">✕</button>` : ''}${requirementBlock(r)}</div>`;
}
const flowHTML = (
  doc,
  f,
) => `<button class="ditem" ${lights(unique(f.steps.map((s) => s.piece)))}><b>${esc(f.title)}</b>
      <ol>${f.steps.map((s) => `<li>${esc(nameOfPiece(doc, s.piece))}${s.side ? ` <i>(${SIDE_LABEL[s.side]})</i>` : ''}</li>`).join('')}</ol></button>`;

function html() {
  const {
      doc,
      analysis: { evaluation },
    } = state.plan,
    { project } = doc,
    existing = project.mode === 'existing',
    { proposal, removal } = state.ui;
  const undecided = doc.pieces.filter((p) => p.status === 'proposed' && !decisionOn(doc, p.id));
  return `<div class="rail-head"><h2>Document</h2><span>${existing ? 'existing system' : 'new project'}</span>${collapseRail('Hide ( [ )')}</div>
    <div class="docrail">
      <div class="dcard"><h3>${esc(project.name)}</h3>${project.description ? `<p>${esc(project.description)}</p>` : ''}
        <p class="muted">${existing ? 'Existing pieces are context. The prompt covers only what changes: adopted pieces, pieces being removed and new connections.' : 'New project: everything decided goes into the prompt.'}</p>
        <div class="dact"><button class="btn" data-toform="1">Back to the form</button><button class="btn ghost" data-exportdoc="1">Download architecture.json</button></div></div>
      <h4>Decisions <span>${doc.decisions.length}</span></h4>${undecided.map((p) => `<div class="ditem warnbox"><b>${esc(pieceLabel(p))}</b> is proposed without a decision. <button class="btn sm" data-decopen="${esc(p.id)}">Open a decision</button></div>`).join('')}
      ${
        sortedById(doc.decisions)
          .map((d) => decisionHTML(doc, d))
          .join('') || '<p class="muted">No decision recorded.</p>'
      }
      ${proposal ? proposalForm(doc, isActive, proposal) : '<button class="btn ghost addbtn" data-propopen="1">+ Propose a piece</button>'}
      ${!existing ? '' : removal ? removalForm(doc, isActive, removal) : '<button class="btn ghost addbtn" data-remopen="1">− Mark a piece for removal</button>'}
      <h4>Requirements <span>${doc.requirements.filter((r) => evaluation.requirements[r.id].met).length}/${doc.requirements.length} met</span></h4>${sortedById(doc.requirements).sort(byPriority).map(requirementHTML).join('') || '<p class="muted">No requirement declared.</p>'}
      ${newRequirement('New requirement (e.g. export the itinerary as PDF)')}
      ${
        doc.flows.length
          ? `<h4>Flows <span>${doc.flows.length}</span></h4>${sortedById(doc.flows)
              .map((f) => flowHTML(doc, f))
              .join('')}`
          : ''
      }
      <p class="note">Requirements and decisions are edited here, pieces proposed or marked for removal, all saved in this browser; download architecture.json to take it to the repository. Connections between existing pieces are still edited in the file.</p>
    </div>`;
}
/** Opens the decision that was just made and shows its piece. */
function showDecided(decision, piece) {
  Object.assign(state.ui, { decEdit: decision, proposal: null, removal: null });
  return () => showPiece(piece);
}
function propose() {
  const { role, eco, ...x } = state.ui.proposal;
  const made = proposePiece(state.doc, { ...x, ...(x.kind === 'app' ? { app: { role, eco } } : {}) });
  return showDecided(made.decision, made.piece);
}
function connect(id) {
  const { from, to, kind } = draftConnection(
    state.doc.decisions.find((d) => d.id === id),
    state.ui.connection,
  );
  if (!addConnection(state.doc, from, to, kind)) return () => toast('That connection cannot be added');
  state.ui.connection = {};
}
const closeDecision = () => {
  state.ui.decEdit = null;
  return () => light(null);
};
/** The fields of a proposal that the ones after them depend on. */
const RESETS = { kind: { tech: '', connection: '' }, role: { tech: '' }, eco: { tech: '' } };
const setProposal = (field, value) => {
  state.ui.proposal = draftProposal({ ...state.ui.proposal, ...RESETS[field], [field]: value });
};

const setRemoval = (field, el) => {
  state.ui.removal[field] = el.value;
};

export const documentRail = {
  html,
  count: () => String(state.doc.decisions.length),
  whileTyping(root) {
    const button = root.querySelector('[data-propgo]');
    if (button) button.disabled = !canPropose(state.ui.proposal);
  },
  look: {
    decedit: (id) => {
      state.ui.decEdit = state.ui.decEdit === id ? null : id;
      state.ui.connection = {};
    },
  },
  go: { exportdoc: exportDocument, focus: (ids) => showOnSystem(ids.split(' ')) },
  edit: {
    toform: () => () =>
      replaceWork(
        { source: 'form', value: state.config },
        { message: 'Back to the form', asking: 'Going back to the form' },
      ),
    decout: (id, { dataset }) => editDecision(state.doc, id, 'outcome', dataset.v),
    decopen: (id) => {
      state.ui.decEdit = openDecision(state.doc, id);
    },
    decdrop: (id) => {
      dropProposal(state.doc, id);
      return closeDecision();
    },
    unremove: (id) => {
      cancelRemoval(state.doc, id);
      return closeDecision();
    },
    conngo: connect,
    conndrop: (id) => dropConnection(state.doc, id),
    propopen: () => {
      state.ui.removal = null;
      state.ui.proposal = draftProposal({
        kind: 'search',
        tech: 'meilisearch',
        from: (state.doc.pieces.find((p) => p.kind === 'app' && isActive(p)) || { id: '' }).id,
      });
    },
    propcancel: () => {
      state.ui.proposal = null;
    },
    propgo: propose,
    remopen: () => {
      state.ui.proposal = null;
      state.ui.removal = { piece: '', reason: '' };
    },
    remcancel: () => {
      state.ui.removal = null;
    },
    remgo: () => {
      const { piece, reason } = state.ui.removal;
      return showDecided(markRemoval(state.doc, piece, reason.trim()), piece);
    },
    rmdocreq: (id) => removeRequirement(state.doc, id),
  },
  type: {
    decf: (field, el) => editDecision(state.doc, el.dataset.dec, field, el.value),
    remf: setRemoval,
    prop: (field, el) => {
      state.ui.proposal[field] = el.value;
    },
  },
  pick: {
    connf: (field, el) => {
      state.ui.connection = { ...state.ui.connection, [field]: el.value };
    },
    prop: (field, el) => setProposal(field, el.value),
    remf: setRemoval,
  },
  editRequirement: (id, patch) => editRequirement(state.doc, id, patch),
  addRequirement: (text) => addRequirement(state.doc, text),
};
